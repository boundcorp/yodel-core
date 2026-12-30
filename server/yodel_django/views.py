import datetime
import json
import re
import secrets
from pathlib import Path
from urllib.parse import urlencode

from django.conf import settings as django_settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.db.models import Q
from django.http import FileResponse, HttpRequest, HttpResponse, JsonResponse
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from .background_stt import BACKGROUND_STT
from .rf_gateway import RF_GATEWAY, SWARM_NACK_CACHE
from .identity_v3 import (
    DeviceCert,
    ServerBotIdentity,
    is_bot_invited_in_roster,
    issue_session_token,
    short_fingerprint,
    verify_ed25519,
    verify_session_token,
    verify_signed_roster,
)
from .models import (
    AuthChallenge,
    Crew,
    CrewRosterEpoch,
    EnrollmentToken,
    IdentityHandle,
    PairingSession,
    ServerConfig,
)

STATIC_INDEX = Path(__file__).resolve().parent.parent / "static" / "index.html"
_BOT_IDENTITY: ServerBotIdentity | None = None
_HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
_HANDLE_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,30}$")


def _get_bot_identity() -> ServerBotIdentity:
    global _BOT_IDENTITY
    if _BOT_IDENTITY is None:
        _BOT_IDENTITY = ServerBotIdentity(django_settings.DATA_DIR)
    return _BOT_IDENTITY


def _extract_bearer_identity(request: HttpRequest) -> dict | None:
    auth = request.META.get("HTTP_AUTHORIZATION", "")
    if not auth.startswith("Bearer "):
        return None
    token = auth[7:].strip()
    return verify_session_token(django_settings.SECRET_KEY, token)


def _get_server_cfg() -> ServerConfig:
    cfg = ServerConfig.objects.select_related("owner").first()
    if cfg is None:
        cfg = ServerConfig.objects.create(name="Yodel Base")
    return cfg


def _get_runtime_stats() -> dict:
    try:
        import yodel_base
        return {
            "opus": yodel_base.OPUS.available,
            "stt": yodel_base.STT.status,
            "topics": len(set(yodel_base.BROKER.raw_clients.keys()) | set(yodel_base.BROKER.console_clients.keys())),
            "rawClients": sum(len(v) for v in yodel_base.BROKER.raw_clients.values()),
            "consoleClients": sum(len(v) for v in yodel_base.BROKER.console_clients.values()),
            "packetsRelayed": yodel_base.BROKER.total_relayed,
        }
    except Exception:
        return {"opus": False, "stt": "loading", "topics": 0, "rawClients": 0, "consoleClients": 0, "packetsRelayed": 0}


def console_view(request: HttpRequest) -> HttpResponse:
    cfg = _get_server_cfg()
    if cfg.require_browser_auth and not request.user.is_authenticated:
        return redirect(f"/login/?next={request.path}")
    return FileResponse(STATIC_INDEX.open("rb"), content_type="text/html; charset=utf-8")


def _build_ws_url(request: HttpRequest) -> str:
    scheme = "wss" if request.is_secure() else "ws"
    host = request.get_host()
    return f"{scheme}://{host}/ws"


def _login_context(request: HttpRequest, cfg: ServerConfig, **extra) -> dict:
    stats = _get_runtime_stats()
    rf = RF_GATEWAY.status_dict()
    ctx = {
        "server_name": cfg.name,
        "server_owner": cfg.owner.username if cfg.owner else "admin",
        "auth_mode": cfg.auth_mode,
        "allow_registration": cfg.allow_registration,
        "ws_url": _build_ws_url(request),
        "opus_ready": bool(stats.get("opus")),
        "stt_status": str(stats.get("stt", "loading")),
        "rf_connected": bool(rf.get("connected")),
        "rf_enabled": bool(rf.get("enabled")),
    }
    ctx.update(extra)
    return ctx


@require_http_methods(["GET", "POST"])
def login_view(request: HttpRequest) -> HttpResponse:
    cfg = _get_server_cfg()
    if request.user.is_authenticated:
        return redirect("/")
    error = None
    raw_next = (request.GET.get("next") or request.POST.get("next") or "/").strip()
    if (
        raw_next.startswith("/")
        and not raw_next.startswith("//")
        and not raw_next.startswith("/\\")
        and url_has_allowed_host_and_scheme(
            raw_next,
            allowed_hosts={request.get_host()},
            require_https=request.is_secure(),
        )
    ):
        next_url = raw_next
    else:
        next_url = "/"

    if request.method == "POST":
        username = request.POST.get("username", "").strip()
        password = request.POST.get("password", "")
        user = authenticate(request, username=username, password=password)
        if user is not None:
            login(request, user)
            return redirect(next_url)
        error = "Invalid username or password."

    return render(
        request,
        "login.html",
        _login_context(request, cfg, error=error, next=next_url),
    )


@require_http_methods(["GET", "POST"])
def register_view(request: HttpRequest) -> HttpResponse:
    cfg = _get_server_cfg()
    if not cfg.allow_registration:
        return redirect("/login/")
    error = None
    if request.method == "POST":
        User = get_user_model()
        username = request.POST.get("username", "").strip()[:64]
        password = request.POST.get("password", "")
        if len(username) < 2 or len(password) < 8:
            error = "Username (min 2 chars) and password (min 8 chars) required."
        elif User.objects.filter(username=username).exists():
            error = "Username already exists."
        else:
            user = User.objects.create_user(username=username, password=password)
            login(request, user)
            return redirect("/")
    return render(
        request,
        "login.html",
        _login_context(request, cfg, register_mode=True, allow_registration=True, error=error, next="/"),
    )


@require_http_methods(["GET", "POST"])
def logout_view(request: HttpRequest) -> HttpResponse:
    logout(request)
    return redirect("/login/")


def healthz_view(_request: HttpRequest) -> JsonResponse:
    cfg = _get_server_cfg()
    stats = _get_runtime_stats()
    pub_crews = list(
        Crew.objects.filter(is_public=True).select_related("owner").values("slug", "name", "owner__username")
    )
    return JsonResponse(
        {
            "ok": True,
            "service": "yodel-base",
            "serverName": cfg.name,
            "serverOwner": cfg.owner.username if cfg.owner else None,
            "authMode": cfg.auth_mode,
            "requireBrowserAuth": cfg.require_browser_auth,
            "publicCrews": [
                {"slug": c["slug"], "name": c["name"], "owner": c["owner__username"]} for c in pub_crews
            ],
            "backgroundSttTopics": BACKGROUND_STT.active_topic_count,
            "backgroundSttTranscribed": BACKGROUND_STT.clips_transcribed,
            "swarmCache": {
                "cachedClips": SWARM_NACK_CACHE.cached_clip_count,
                "nacksRepaired": SWARM_NACK_CACHE.nacks_repaired,
                "framesReplayed": SWARM_NACK_CACHE.frames_replayed,
            },
            "rfGateway": RF_GATEWAY.status_dict(),
            **stats,
        }
    )


def onboarding_status_view(request: HttpRequest) -> JsonResponse:
    """Zero-secret server readiness & onboarding checklist for login, console, and self-host admins."""
    cfg = _get_server_cfg()
    stats = _get_runtime_stats()
    rf = RF_GATEWAY.status_dict()
    stt_status = str(stats.get("stt", "loading"))
    return JsonResponse(
        {
            "ok": True,
            "serverName": cfg.name,
            "serverOwner": cfg.owner.username if cfg.owner else None,
            "authMode": cfg.auth_mode,
            "requireBrowserAuth": cfg.require_browser_auth,
            "allowRegistration": cfg.allow_registration,
            "allowPublicCrews": cfg.allow_public_crews,
            "wsUrl": _build_ws_url(request),
            "pairSupported": True,
            "checklist": {
                "ownerConfigured": cfg.owner is not None,
                "opusReady": bool(stats.get("opus")),
                "sttReady": stt_status.startswith("ready"),
                "sttStatus": stt_status,
                "rfGatewayEnabled": bool(rf.get("enabled")),
                "rfGatewayConnected": bool(rf.get("connected")),
                "backgroundSttInvitedCrews": BACKGROUND_STT.active_topic_count,
                "publicCrewsCount": Crew.objects.filter(is_public=True).count(),
            },
        }
    )


def server_info_view(_request: HttpRequest) -> JsonResponse:
    cfg = _get_server_cfg()
    stats = _get_runtime_stats()
    pub_crews = []
    if cfg.allow_public_crews:
        for c in Crew.objects.filter(is_public=True).select_related("owner"):
            pub_crews.append(
                {
                    "slug": c.slug,
                    "name": c.name,
                    "owner": c.owner.username if c.owner else None,
                    "roomCount": len(c.rooms_list()),
                }
            )
    bot_id = _get_bot_identity()
    return JsonResponse(
        {
            "serverName": cfg.name,
            "serverOwner": cfg.owner.username if cfg.owner else None,
            "authMode": cfg.auth_mode,
            "requireBrowserAuth": cfg.require_browser_auth,
            "allowPublicCrews": cfg.allow_public_crews,
            "publicCrews": pub_crews,
            "botIdentity": bot_id.public_dict(cfg.name),
            "backgroundSttTopics": BACKGROUND_STT.active_topic_count,
            "rfGateway": RF_GATEWAY.status_dict(),
            "stt": stats["stt"],
            "opus": stats["opus"],
        }
    )


def me_view(request: HttpRequest) -> JsonResponse:
    cfg = _get_server_cfg()
    if cfg.require_browser_auth and not request.user.is_authenticated:
        return JsonResponse({"authenticated": False}, status=401)

    user = request.user if request.user.is_authenticated else None
    is_server_owner = bool(
        user and (user.is_superuser or (cfg.owner_id is not None and cfg.owner_id == user.id))
    )

    if is_server_owner:
        qs = Crew.objects.select_related("owner").all()
    elif user:
        qs = Crew.objects.select_related("owner").filter(
            Q(owner=user) | Q(members=user) | Q(is_public=True)
        ).distinct()
    else:
        qs = Crew.objects.select_related("owner").filter(is_public=True)

    crews_data = []
    for c in qs:
        is_crew_owner = bool(user and c.owner_id == user.id)
        crews_data.append(
            {
                "slug": c.slug,
                "name": c.name,
                "owner": c.owner.username if c.owner else None,
                "isCrewOwner": is_crew_owner,
                "canManage": is_server_owner or is_crew_owner,
                "isPublic": c.is_public,
                "passphrase": c.passphrase,
                "rooms": c.rooms_list(),
            }
        )

    return JsonResponse(
        {
            "authenticated": bool(user),
            "username": user.username if user else "guest",
            "isServerOwner": is_server_owner,
            "isStaff": bool(user and user.is_staff),
            "server": {
                "name": cfg.name,
                "owner": cfg.owner.username if cfg.owner else None,
                "requireBrowserAuth": cfg.require_browser_auth,
                "allowPublicCrews": cfg.allow_public_crews,
            },
            "crews": crews_data,
        }
    )


@require_http_methods(["POST"])
def update_crew_visibility_view(request: HttpRequest, slug: str) -> JsonResponse:
    cfg = _get_server_cfg()
    if cfg.require_browser_auth and not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required"}, status=401)
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)

    user = request.user
    is_server_owner = bool(user.is_authenticated and (user.is_superuser or cfg.owner_id == user.id))
    is_crew_owner = bool(user.is_authenticated and crew.owner_id == user.id)
    if not (is_server_owner or is_crew_owner):
        return JsonResponse({"error": "Only the Crew Owner or Server Owner can change crew visibility."}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)
    crew.is_public = bool(body.get("isPublic", False))
    crew.save(update_fields=["is_public", "updated_at"])
    return JsonResponse({"ok": True, "slug": crew.slug, "isPublic": crew.is_public})


@require_http_methods(["POST"])
def create_crew_view(request: HttpRequest) -> JsonResponse:
    cfg = _get_server_cfg()
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required"}, status=401)
    is_server_owner = bool(request.user.is_superuser or cfg.owner_id == request.user.id)
    if not is_server_owner:
        return JsonResponse({"error": "Only the Server Owner can create new crews."}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)
    name = str(body.get("name", "")).strip()[:64]
    if not name:
        return JsonResponse({"error": "Crew name is required."}, status=400)
    raw_slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower()).strip("-")[:40] or "crew"
    slug = raw_slug
    idx = 2
    while Crew.objects.filter(slug=slug).exists():
        slug = f"{raw_slug}-{idx}"
        idx += 1

    passphrase = str(body.get("passphrase", "open-mesh")).strip()[:128] or "open-mesh"
    is_public = bool(body.get("isPublic", False))
    crew = Crew.objects.create(
        slug=slug,
        name=name,
        owner=request.user,
        passphrase=passphrase,
        is_public=is_public,
        rooms_json=[
            {"id": 101, "name": "#MAIN"},
            {"id": 102, "name": "#SQUAD"},
            {"id": 103, "name": "#CAMP"},
            {"id": 104, "name": "#LONG-RANGE"},
        ],
    )
    crew.members.add(request.user)
    return JsonResponse(
        {
            "ok": True,
            "crew": {
                "slug": crew.slug,
                "name": crew.name,
                "owner": request.user.username,
                "isCrewOwner": True,
                "canManage": True,
                "isPublic": crew.is_public,
                "passphrase": crew.passphrase,
                "rooms": crew.rooms_list(),
            },
        }
    )


# ---------------------------------------------------------------------------
# Auth & Identity v3 API (Ed25519 Challenge-Response, Browser QR Pairing,
# MLS-Lite Epoch Roster & Explicit Server/Bot Crew Membership)
# ---------------------------------------------------------------------------


@csrf_exempt
@require_http_methods(["POST"])
def auth_challenge_view(request: HttpRequest) -> JsonResponse:
    """Issue a single-use 32-byte Ed25519 auth challenge nonce (`docs/auth-and-identity.md` Q6)."""
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    user_pub_hex = str(body.get("userPubHex", "")).strip().lower()
    device_cert_hex = str(body.get("deviceCertHex", "")).strip().lower()

    if device_cert_hex:
        try:
            cert = DeviceCert.from_bytes(bytes.fromhex(device_cert_hex))
        except ValueError:
            cert = None
        if cert is None or not cert.verify():
            return JsonResponse({"error": "Invalid or tampered DeviceCert"}, status=400)
        if user_pub_hex and user_pub_hex != cert.user_pub_hex:
            return JsonResponse({"error": "userPubHex does not match DeviceCert"}, status=400)
        user_pub_hex = cert.user_pub_hex
        device_pub_hex = cert.device_pub_hex
        device_id = cert.device_id
    else:
        if not _HEX64_RE.match(user_pub_hex):
            return JsonResponse({"error": "Valid 64-hex userPubHex or deviceCertHex required"}, status=400)
        device_pub_hex = user_pub_hex
        try:
            device_id = int(body.get("deviceId", 0)) & 0xFFFF
        except (TypeError, ValueError):
            return JsonResponse({"error": "deviceId must be an integer"}, status=400)

    challenge_id = secrets.token_hex(16)
    nonce_hex = secrets.token_hex(32)
    expires_at = timezone.now() + datetime.timedelta(seconds=120)
    AuthChallenge.objects.create(
        challenge_id=challenge_id,
        nonce_hex=nonce_hex,
        user_pub_hex=user_pub_hex,
        device_pub_hex=device_pub_hex,
        device_id=device_id,
        expires_at=expires_at,
    )
    return JsonResponse(
        {
            "challengeId": challenge_id,
            "nonceHex": nonce_hex,
            "expiresInSec": 120,
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def auth_verify_view(request: HttpRequest) -> JsonResponse:
    """Verify Ed25519 signature over the challenge nonce and mint a short-lived Bearer token."""
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    challenge_id = str(body.get("challengeId", "")).strip()
    sig_hex = str(body.get("signatureHex", "")).strip().lower()
    req_handle = str(body.get("handle", "")).strip().lower().lstrip("@")

    ch = AuthChallenge.objects.filter(challenge_id=challenge_id).first()
    if ch is None or ch.used or ch.expires_at < timezone.now():
        return JsonResponse({"error": "Challenge missing, expired, or already used"}, status=401)

    try:
        sig_bytes = bytes.fromhex(sig_hex)
        nonce_bytes = bytes.fromhex(ch.nonce_hex)
        dev_pub = bytes.fromhex(ch.device_pub_hex)
        user_pub = bytes.fromhex(ch.user_pub_hex)
    except ValueError:
        return JsonResponse({"error": "Invalid hex signature"}, status=400)

    if not verify_ed25519(dev_pub, nonce_bytes, sig_bytes):
        return JsonResponse({"error": "Ed25519 signature verification failed"}, status=401)

    ch.used = True
    ch.save(update_fields=["used"])

    bound_handle = None
    if req_handle:
        if not _HANDLE_RE.match(req_handle):
            return JsonResponse({"error": "Handle must be 2-31 lowercase alphanumeric/._- chars"}, status=400)
        existing = IdentityHandle.objects.filter(handle=req_handle).first()
        if existing is not None and existing.user_pub_hex != ch.user_pub_hex:
            return JsonResponse(
                {
                    "error": "KEY_COLLISION: handle is already bound to a different userEd25519 key",
                    "code": "HANDLE_KEY_COLLISION",
                },
                status=409,
            )
        if existing is None:
            IdentityHandle.objects.create(handle=req_handle, user_pub_hex=ch.user_pub_hex)
        bound_handle = req_handle
    else:
        existing_for_key = IdentityHandle.objects.filter(user_pub_hex=ch.user_pub_hex).first()
        if existing_for_key:
            bound_handle = existing_for_key.handle

    token = issue_session_token(
        secret_key=django_settings.SECRET_KEY,
        user_pub_hex=ch.user_pub_hex,
        device_pub_hex=ch.device_pub_hex,
        device_id=ch.device_id,
        handle=bound_handle,
    )
    return JsonResponse(
        {
            "ok": True,
            "token": token,
            "userPubHex": ch.user_pub_hex,
            "devicePubHex": ch.device_pub_hex,
            "deviceId": ch.device_id,
            "handle": bound_handle,
            "fingerprint": short_fingerprint(user_pub),
        }
    )


@require_http_methods(["POST"])
def enroll_create_view(request: HttpRequest) -> JsonResponse:
    """
    Auth v2: Authenticated server admin/owner mints a 1-time Enrollment QR token for a local Django User.
    Enables air-gapped LOCAL_ACCOUNTS servers (Taxi Dispatch / BLM County Radio) to bind phone Ed25519 keys
    with zero Yodel Cloud dependency.
    """
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required"}, status=401)
    cfg = _get_server_cfg()
    is_admin = request.user.is_superuser or request.user.is_staff or (cfg.owner_id == request.user.id)
    if not is_admin:
        return JsonResponse({"error": "Server owner or staff permission required"}, status=403)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    username = str(body.get("username", "")).strip()
    label = str(body.get("label", "")).strip()[:64]
    try:
        ttl_min = max(1, min(1440, int(body.get("expiresInMinutes", 30))))
    except (TypeError, ValueError):
        return JsonResponse({"error": "expiresInMinutes must be an integer"}, status=400)
    User = get_user_model()
    target_user = User.objects.filter(username=username, is_active=True).first() if username else request.user
    if target_user is None:
        return JsonResponse({"error": "Active local user not found"}, status=404)

    tok = secrets.token_urlsafe(24)
    expires_at = timezone.now() + datetime.timedelta(minutes=ttl_min)
    EnrollmentToken.objects.create(
        token=tok,
        django_user=target_user,
        created_by=request.user,
        label=label or f"{target_user.username} Phone",
        expires_at=expires_at,
    )
    ws_url = _build_ws_url(request)
    enroll_qs = urlencode({"srv": ws_url, "tok": tok, "user": target_user.username})
    enroll_uri = f"yodel://enroll/v2?{enroll_qs}"
    return JsonResponse(
        {
            "ok": True,
            "token": tok,
            "username": target_user.username,
            "serverName": cfg.name,
            "authMode": cfg.auth_mode,
            "enrollUri": enroll_uri,
            "expiresInMinutes": ttl_min,
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def enroll_redeem_view(request: HttpRequest) -> JsonResponse:
    """
    Auth v2: Mobile phone redeems a 1-time EnrollmentToken with its userEd25519 key + signed DeviceCert,
    binding the device cryptographically to the local Django User and receiving a live server Bearer token.
    """
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    tok = str(body.get("token", "")).strip()
    cert_hex = str(body.get("deviceCertHex", "")).strip().lower()
    if not tok or not cert_hex:
        return JsonResponse({"error": "token and deviceCertHex required"}, status=400)

    enroll = EnrollmentToken.objects.select_related("django_user").filter(token=tok).first()
    if enroll is None or enroll.used or enroll.expires_at < timezone.now():
        return JsonResponse({"error": "Enrollment token invalid, expired, or already used"}, status=404)
    if not enroll.django_user.is_active:
        return JsonResponse({"error": "Target user account is disabled"}, status=403)

    try:
        cert = DeviceCert.from_bytes(bytes.fromhex(cert_hex))
    except ValueError:
        cert = None
    if cert is None or not cert.verify():
        return JsonResponse({"error": "Invalid DeviceCert signature"}, status=400)

    # Bind local handle & Django User to this phone's userEd25519 root key
    handle = re.sub(r"[^a-z0-9._-]", "", enroll.django_user.username.lower())[:30] or f"user-{enroll.django_user.id}"
    IdentityHandle.objects.update_or_create(
        handle=handle,
        defaults={
            "user_pub_hex": cert.user_pub_hex,
            "django_user": enroll.django_user,
        },
    )
    enroll.used = True
    enroll.bound_user_pub_hex = cert.user_pub_hex
    enroll.save(update_fields=["used", "bound_user_pub_hex"])

    session_token = issue_session_token(
        secret_key=django_settings.SECRET_KEY,
        user_pub_hex=cert.user_pub_hex,
        device_pub_hex=cert.device_pub_hex,
        device_id=cert.device_id,
        handle=handle,
    )
    return JsonResponse(
        {
            "ok": True,
            "username": enroll.django_user.username,
            "handle": handle,
            "userPubHex": cert.user_pub_hex,
            "fingerprint": short_fingerprint(cert.user_pub),
            "token": session_token,
        }
    )


@require_http_methods(["GET"])
def handle_lookup_view(_request: HttpRequest, handle: str) -> JsonResponse:
    """Resolve a server-unique @handle to its bound userEd25519 public key (Q5 Tier 2)."""
    clean = handle.strip().lower().lstrip("@")
    rec = IdentityHandle.objects.filter(handle=clean).first()
    if rec is None:
        return JsonResponse({"error": "Handle not found"}, status=404)
    return JsonResponse(
        {
            "handle": rec.handle,
            "userPubHex": rec.user_pub_hex,
            "fingerprint": short_fingerprint(bytes.fromhex(rec.user_pub_hex)),
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def pair_start_view(request: HttpRequest) -> JsonResponse:
    """Desktop browser starts an ephemeral WhatsApp Web–style QR pairing session (Q2)."""
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    ed_pub = str(body.get("browserEd25519PubHex", "")).strip().lower()
    x_pub = str(body.get("browserX25519PubHex", "")).strip().lower()
    label = str(body.get("label", "Desktop Browser")).strip()[:64] or "Desktop Browser"
    if not _HEX64_RE.match(ed_pub) or not _HEX64_RE.match(x_pub):
        return JsonResponse({"error": "Valid 64-hex Ed25519 and X25519 public keys required"}, status=400)

    session_id = secrets.token_hex(16)
    expires_at = timezone.now() + datetime.timedelta(seconds=120)
    PairingSession.objects.create(
        session_id=session_id,
        browser_ed25519_pub_hex=ed_pub,
        browser_x25519_pub_hex=x_pub,
        browser_label=label,
        expires_at=expires_at,
    )
    qr_uri = f"yodel://pair/v3?sid={session_id}&ed={ed_pub}&x={x_pub}"
    return JsonResponse(
        {
            "sessionId": session_id,
            "qrUri": qr_uri,
            "expiresInSec": 120,
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def pair_approve_view(request: HttpRequest) -> JsonResponse:
    """Authenticated mobile phone approves a browser QR pairing session with DeviceCert + X25519-sealed bundle."""
    ident = _extract_bearer_identity(request)
    if ident is None:
        return JsonResponse({"error": "Ed25519 Bearer token required"}, status=401)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    session_id = str(body.get("sessionId", "")).strip()
    cert_hex = str(body.get("deviceCertHex", "")).strip().lower()
    sealed_b64 = str(body.get("sealedCrewBundleB64", "")).strip()

    sess = PairingSession.objects.filter(session_id=session_id).first()
    if sess is None or sess.status != "PENDING" or sess.expires_at < timezone.now():
        return JsonResponse({"error": "Pairing session missing, expired, or already completed"}, status=404)

    try:
        cert = DeviceCert.from_bytes(bytes.fromhex(cert_hex))
    except ValueError:
        cert = None
    if cert is None or not cert.verify():
        return JsonResponse({"error": "Invalid DeviceCert signature"}, status=400)
    if cert.user_pub_hex != ident["sub"]:
        return JsonResponse({"error": "DeviceCert root key does not match authenticated user"}, status=403)
    if cert.device_pub_hex != sess.browser_ed25519_pub_hex:
        return JsonResponse({"error": "DeviceCert device key does not match browser pairing key"}, status=400)
    if not sealed_b64 or len(sealed_b64) > 32768:
        return JsonResponse({"error": "Valid sealedCrewBundleB64 required"}, status=400)

    sess.status = "APPROVED"
    sess.user_pub_hex = cert.user_pub_hex
    sess.device_id = cert.device_id
    sess.device_cert_hex = cert_hex
    sess.sealed_crew_bundle_b64 = sealed_b64
    sess.save(
        update_fields=[
            "status",
            "user_pub_hex",
            "device_id",
            "device_cert_hex",
            "sealed_crew_bundle_b64",
        ]
    )
    return JsonResponse({"ok": True, "sessionId": session_id, "deviceId": cert.device_id})


@require_http_methods(["GET"])
def pair_status_view(_request: HttpRequest, session_id: str) -> JsonResponse:
    """Browser polls for approval; once APPROVED, returns DeviceCert + sealed bundle + Bearer token once."""
    sess = PairingSession.objects.filter(session_id=session_id).first()
    if sess is None:
        return JsonResponse({"error": "Pairing session not found"}, status=404)
    if sess.expires_at < timezone.now() and sess.status == "PENDING":
        return JsonResponse({"status": "EXPIRED"})
    if sess.status == "PENDING":
        return JsonResponse({"status": "PENDING"})
    if sess.status == "CONSUMED":
        return JsonResponse({"status": "CONSUMED"}, status=410)

    existing_handle = IdentityHandle.objects.filter(user_pub_hex=sess.user_pub_hex).first()
    token = issue_session_token(
        secret_key=django_settings.SECRET_KEY,
        user_pub_hex=sess.user_pub_hex,
        device_pub_hex=sess.browser_ed25519_pub_hex,
        device_id=sess.device_id,
        handle=existing_handle.handle if existing_handle else None,
    )
    resp = {
        "status": "APPROVED",
        "userPubHex": sess.user_pub_hex,
        "deviceId": sess.device_id,
        "deviceCertHex": sess.device_cert_hex,
        "sealedCrewBundleB64": sess.sealed_crew_bundle_b64,
        "token": token,
    }
    sess.status = "CONSUMED"
    sess.sealed_crew_bundle_b64 = ""
    sess.save(update_fields=["status", "sealed_crew_bundle_b64"])
    return JsonResponse(resp)


@csrf_exempt
@require_http_methods(["GET", "POST"])
def crew_roster_view(request: HttpRequest, slug: str) -> JsonResponse:
    """
    MLS-lite Owner-signed Crew Roster + Epoch Key distribution + Explicit Server/Bot STT membership (Q3/Q4).
    """
    crew = Crew.objects.filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)

    bot_id = _get_bot_identity()
    cfg = _get_server_cfg()

    if request.method == "GET":
        state = CrewRosterEpoch.objects.filter(crew=crew).first()
        if state is None:
            return JsonResponse(
                {
                    "crewSlug": crew.slug,
                    "keyEpoch": 0,
                    "roster": None,
                    "ownerSignatureHex": None,
                    "botSttInvited": False,
                    "botIdentity": bot_id.public_dict(cfg.name),
                    "sealedEpochKeyB64": None,
                }
            )
        req_xpub = request.GET.get("x25519Pub", "").strip().lower()
        sealed_for_me = state.sealed_epoch_keys_json.get(req_xpub) if req_xpub else None
        return JsonResponse(
            {
                "crewSlug": crew.slug,
                "keyEpoch": state.key_epoch,
                "ownerPubHex": state.owner_pub_hex,
                "roster": state.roster_json,
                "ownerSignatureHex": state.owner_sig_hex,
                "botSttInvited": state.bot_stt_invited,
                "botIdentity": bot_id.public_dict(cfg.name),
                "sealedEpochKeyB64": sealed_for_me,
            }
        )

    # POST: publish or rotate signed crew roster
    ident = _extract_bearer_identity(request)
    if ident is None:
        return JsonResponse({"error": "Ed25519 Bearer token required"}, status=401)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    roster = body.get("roster")
    owner_sig_hex = str(body.get("ownerSignatureHex", "")).strip().lower()
    sealed_keys = body.get("sealedEpochKeys") or {}

    if not isinstance(roster, dict) or not isinstance(sealed_keys, dict):
        return JsonResponse({"error": "roster object and optional sealedEpochKeys map required"}, status=400)
    if str(roster.get("crewSlug", "")).strip().lower() != crew.slug:
        return JsonResponse({"error": "roster.crewSlug does not match URL slug"}, status=400)

    owner_pub_hex = str(roster.get("ownerPubHex", "")).strip().lower()
    if owner_pub_hex != ident["sub"]:
        return JsonResponse({"error": "Authenticated user does not match roster.ownerPubHex"}, status=403)
    if not verify_signed_roster(roster, owner_sig_hex):
        return JsonResponse({"error": "Invalid Crew Owner Ed25519 signature over roster"}, status=403)

    try:
        new_epoch = int(roster.get("keyEpoch", 1))
    except (TypeError, ValueError):
        return JsonResponse({"error": "keyEpoch must be uint16 (1..65535)"}, status=400)
    if new_epoch < 1 or new_epoch > 65535:
        return JsonResponse({"error": "keyEpoch must be uint16 (1..65535)"}, status=400)

    existing = CrewRosterEpoch.objects.filter(crew=crew).first()
    if existing is not None:
        if existing.owner_pub_hex != owner_pub_hex:
            return JsonResponse({"error": "Only the pinned Crew Owner key may update this roster"}, status=403)
        if new_epoch < existing.key_epoch:
            return JsonResponse({"error": "keyEpoch rollback rejected (must be monotonic)"}, status=409)

    bot_invited = is_bot_invited_in_roster(roster, bot_id.ed25519_pub_hex)
    clean_sealed = {
        str(k).strip().lower(): str(v).strip()
        for k, v in sealed_keys.items()
        if _HEX64_RE.match(str(k).strip().lower()) and isinstance(v, str)
    }

    # Verify bot can unwrap its sealed epoch key ONLY if explicitly invited as BOT_STT
    bot_key_ready = False
    unwrapped_bot_key = None
    if bot_invited and bot_id.x25519_pub_hex in clean_sealed:
        unwrapped = bot_id.open_sealed_crew_key(clean_sealed[bot_id.x25519_pub_hex])
        if unwrapped is None or len(unwrapped) != 32:
            return JsonResponse({"error": "Bot was invited as BOT_STT but sealed epoch key could not be decrypted"}, status=400)
        bot_key_ready = True
        unwrapped_bot_key = unwrapped

    if existing is None:
        state = CrewRosterEpoch.objects.create(
            crew=crew,
            owner_pub_hex=owner_pub_hex,
            key_epoch=new_epoch,
            roster_json=roster,
            owner_sig_hex=owner_sig_hex,
            sealed_epoch_keys_json=clean_sealed,
            bot_stt_invited=bot_invited,
        )
    else:
        existing.key_epoch = new_epoch
        existing.roster_json = roster
        existing.owner_sig_hex = owner_sig_hex
        existing.sealed_epoch_keys_json = clean_sealed
        existing.bot_stt_invited = bot_invited
        existing.save()
        state = existing

    bot_stt_active = BACKGROUND_STT.sync_crew_subscription(
        crew.slug,
        bot_invited=bot_invited,
        key_epoch=state.key_epoch,
        passphrase=crew.passphrase,
        epoch_key=unwrapped_bot_key,
    )
    if not bot_stt_active:
        from .background_stt import compute_crew_topic_hex
        SWARM_NACK_CACHE.purge_topic(compute_crew_topic_hex(crew.passphrase))

    return JsonResponse(
        {
            "ok": True,
            "crewSlug": crew.slug,
            "keyEpoch": state.key_epoch,
            "botSttInvited": state.bot_stt_invited,
            "botKeyReady": bot_key_ready,
            "botSttActive": bot_stt_active,
            "sealedRecipients": len(clean_sealed),
        }
    )
