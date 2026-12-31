import datetime
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.request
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
from .bots_runtime import bots_feature_enabled, discover_bots, maybe_reply_to_bot_dm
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
    ChannelBotBinding,
    Crew,
    CrewInvite,
    CrewMembership,
    CrewMessageRecord,
    CrewRosterEpoch,
    DirectMessage,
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
            "fastStt": yodel_base.STT.provider_info(),
            "topics": len(set(yodel_base.BROKER.raw_clients.keys()) | set(yodel_base.BROKER.console_clients.keys())),
            "rawClients": sum(len(v) for v in yodel_base.BROKER.raw_clients.values()),
            "consoleClients": sum(len(v) for v in yodel_base.BROKER.console_clients.values()),
            "packetsRelayed": yodel_base.BROKER.total_relayed,
        }
    except Exception:
        return {
            "opus": False,
            "stt": "loading",
            "fastStt": {"fast": False, "mode": "local", "model": "small.en", "status": "loading"},
            "topics": 0,
            "rawClients": 0,
            "consoleClients": 0,
            "packetsRelayed": 0,
        }


def _default_console_url() -> str:
    raw = os.environ.get("YODEL_CONSOLE_URL", "/").strip() or "/"
    return raw if raw.startswith("/") and not raw.startswith("//") else "/"


def console_view(request: HttpRequest) -> HttpResponse:
    cfg = _get_server_cfg()
    if cfg.require_browser_auth and not request.user.is_authenticated:
        return redirect(f"/login/?next={request.path}")
    resp = FileResponse(STATIC_INDEX.open("rb"), content_type="text/html; charset=utf-8")
    resp["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return resp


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
    default_next = _default_console_url()
    if request.user.is_authenticated:
        return redirect(default_next)
    error = None
    raw_next = (request.GET.get("next") or request.POST.get("next") or default_next).strip()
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
        next_url = default_next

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
            return redirect(_default_console_url())
    return render(
        request,
        "login.html",
        _login_context(request, cfg, register_mode=True, allow_registration=True, error=error, next=_default_console_url()),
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
            "cloudIssuerUrl": cfg.cloud_issuer_url,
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
            "botsEnabled": bots_feature_enabled(),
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
            "cloudIssuerUrl": cfg.cloud_issuer_url,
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
                "fastStt": stats.get("fastStt"),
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
            "cloudIssuerUrl": cfg.cloud_issuer_url,
            "requireBrowserAuth": cfg.require_browser_auth,
            "allowPublicCrews": cfg.allow_public_crews,
            "publicCrews": pub_crews,
            "botIdentity": bot_id.public_dict(cfg.name),
            "backgroundSttTopics": BACKGROUND_STT.active_topic_count,
            "rfGateway": RF_GATEWAY.status_dict(),
            "stt": stats["stt"],
            "fastStt": stats.get("fastStt"),
            "opus": stats["opus"],
        }
    )


def _serialize_crews_for_actor(
    cfg: ServerConfig,
    user,
    handle: str = "",
) -> tuple[bool, list[dict]]:
    is_server_owner = bool(
        user and (user.is_superuser or (cfg.owner_id is not None and cfg.owner_id == user.id))
    )
    if is_server_owner:
        qs = Crew.objects.select_related("owner").prefetch_related("bot_bindings").all()
    elif user:
        cond = Q(owner=user) | Q(members=user) | Q(memberships__user=user) | Q(is_public=True)
        if handle:
            cond = cond | Q(memberships__handle=handle)
        qs = Crew.objects.select_related("owner").prefetch_related("bot_bindings").filter(cond).distinct()
    else:
        qs = Crew.objects.select_related("owner").prefetch_related("bot_bindings").filter(is_public=True)

    crews_data = []
    for c in qs:
        is_crew_owner = bool(user and c.owner_id == user.id)
        bots = [b.bot_name for b in c.bot_bindings.all() if b.enabled]
        crews_data.append(
            {
                "slug": c.slug,
                "name": c.name,
                "crewType": c.crew_type,
                "owner": c.owner.username if c.owner else None,
                "isCrewOwner": is_crew_owner,
                "canManage": is_server_owner or is_crew_owner,
                "isPublic": c.is_public,
                "passphrase": c.passphrase,
                "rooms": c.rooms_list(),
                "memberCount": c.memberships.count() or c.members.count(),
                "bots": bots,
            }
        )
    return is_server_owner, crews_data


def me_view(request: HttpRequest) -> JsonResponse:
    cfg = _get_server_cfg()
    user, _ident, handle = _resolve_actor(request)
    if cfg.require_browser_auth and user is None:
        return JsonResponse({"authenticated": False}, status=401)

    is_server_owner, crews_data = _serialize_crews_for_actor(cfg, user, handle)

    return JsonResponse(
        {
            "authenticated": bool(user),
            "username": user.username if user else "guest",
            "handle": handle or (user.username if user else ""),
            "isServerOwner": is_server_owner,
            "isStaff": bool(user and user.is_staff),
            "server": {
                "name": cfg.name,
                "owner": cfg.owner.username if cfg.owner else None,
                "authMode": cfg.auth_mode,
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

    cfg = _get_server_cfg()
    bound_handle = None
    existing_for_key = IdentityHandle.objects.select_related("django_user").filter(user_pub_hex=ch.user_pub_hex).first()

    # In LOCAL_ACCOUNTS / CLOUD_FEDERATED, forbid self-asserted unbound IdentityHandle creation.
    if cfg.auth_mode != ServerConfig.AUTH_MODE_OPEN_KEYPAIR:
        if existing_for_key is None or existing_for_key.django_user is None:
            return JsonResponse(
                {"error": f"Account enrollment or federation required in {cfg.auth_mode} mode"},
                status=403,
            )
        if not existing_for_key.django_user.is_active:
            return JsonResponse({"error": "Account is disabled on this server"}, status=403)
        bound_handle = existing_for_key.handle
    elif req_handle:
        if not _HANDLE_RE.match(req_handle):
            return JsonResponse({"error": "Handle must be 2-31 lowercase alphanumeric/._- chars"}, status=400)
        existing = IdentityHandle.objects.select_related("django_user").filter(handle=req_handle).first()
        if existing is not None and existing.user_pub_hex != ch.user_pub_hex:
            return JsonResponse(
                {
                    "error": "KEY_COLLISION: handle is already bound to a different userEd25519 key",
                    "code": "HANDLE_KEY_COLLISION",
                },
                status=409,
            )
        if existing is not None and existing.django_user is not None and not existing.django_user.is_active:
            return JsonResponse({"error": "Account is disabled on this server"}, status=403)
        if existing is None:
            IdentityHandle.objects.create(handle=req_handle, user_pub_hex=ch.user_pub_hex)
        bound_handle = req_handle
    elif existing_for_key:
        if existing_for_key.django_user is not None and not existing_for_key.django_user.is_active:
            return JsonResponse({"error": "Account is disabled on this server"}, status=403)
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


# ---------------------------------------------------------------------------
# Online Crew RBAC, Server-Managed Invites, Cloud Federation & First-Class
# Detached Netsplit Reconciliation
# ---------------------------------------------------------------------------


def _resolve_actor(request: HttpRequest):
    """Returns (django_user | None, bearer_identity | None, handle_str).
    Enforces active bound Django users identically to ws_security.authorize_raw_ws so
    disabled users or self-asserted handles in LOCAL_ACCOUNTS / CLOUD_FEDERATED are rejected.
    """
    cfg = _get_server_cfg()
    user = request.user if (request.user.is_authenticated and request.user.is_active) else None
    ident = _extract_bearer_identity(request)
    handle = ""

    if ident is not None:
        ih = IdentityHandle.objects.select_related("django_user").filter(user_pub_hex=ident["sub"]).first()
        if ih is not None and ih.django_user is not None:
            if not ih.django_user.is_active:
                # Immediately revoke Bearer tokens for disabled accounts
                return (user, None, user.username.strip().lower() if user else "")
            if user is None:
                user = ih.django_user
            handle = ih.handle
        else:
            # Unbound Bearer token: only permitted in OPEN_KEYPAIR mode
            if cfg.auth_mode != ServerConfig.AUTH_MODE_OPEN_KEYPAIR:
                return (user, None, user.username.strip().lower() if user else "")
            if ih is not None:
                handle = ih.handle
            elif ident.get("hdl") or ident.get("handle"):
                handle = str(ident.get("hdl") or ident.get("handle")).strip().lower()
    elif user is not None:
        handle = user.username.strip().lower()

    if not handle and user is not None:
        handle = user.username.strip().lower()
    return user, ident, handle


def _actor_crew_role(cfg: ServerConfig, crew: Crew, user, ident, handle: str) -> str | None:
    if user is not None and (user.is_superuser or cfg.owner_id == user.id or crew.owner_id == user.id):
        return CrewMembership.ROLE_OWNER
    q = Q()
    if user is not None:
        q |= Q(user=user)
    if ident and ident.get("sub"):
        q |= Q(user_pub_hex=ident["sub"])
    # Only match pre-provisioned handle rows when backed by an authenticated active Django user
    if handle and user is not None:
        q |= Q(handle=handle, user__isnull=True)
    if q:
        mem = CrewMembership.objects.filter(crew=crew).filter(q).first()
        if mem:
            return mem.role
    if user is not None and crew.members.filter(pk=user.pk).exists():
        return CrewMembership.ROLE_MEMBER
    return None


def _can_manage_crew(role: str | None) -> bool:
    return role in (CrewMembership.ROLE_OWNER, CrewMembership.ROLE_ADMIN)


def _fetch_cloud_handle_record(cloud_issuer_url: str, handle: str) -> dict | None:
    """Resolve a Yodel Cloud @handle to its authoritative userEd25519 public key for CLOUD_FEDERATED servers."""
    base = (cloud_issuer_url or "").strip().rstrip("/")
    if not base:
        return None
    clean = handle.strip().lower().lstrip("@")
    for path in (f"/api/cloud/federation/resolve/{clean}", f"/api/handles/{clean}"):
        url = f"{base}{path}"
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "YodelBase/2.0"})
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    pub = str(data.get("userPubHex", "")).strip().lower()
                    raw_auth = data.get("authorizedPubHexes")
                    auth_keys = []
                    if _HEX64_RE.match(pub):
                        auth_keys.append(pub)
                    if isinstance(raw_auth, list):
                        for k in raw_auth:
                            ks = str(k).strip().lower()
                            if _HEX64_RE.match(ks) and ks not in auth_keys:
                                auth_keys.append(ks)
                    if auth_keys:
                        return {
                            "handle": str(data.get("handle", clean)).strip().lower(),
                            "userPubHex": auth_keys[0],
                            "authorizedPubHexes": auth_keys,
                        }
        except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError):
            continue
    return None


@csrf_exempt
@require_http_methods(["POST"])
def auth_federate_view(request: HttpRequest) -> JsonResponse:
    """
    CLOUD_FEDERATED login: verifies a user's signed Wire v3 DeviceCert against their
    authoritative Yodel Cloud @handle (on `cfg.cloud_issuer_url`), caches the local
    federated IdentityHandle + User, and issues a live server Bearer token.
    """
    cfg = _get_server_cfg()
    if cfg.auth_mode != ServerConfig.AUTH_MODE_CLOUD_FEDERATED:
        return JsonResponse({"error": f"Server is in {cfg.auth_mode} mode, not CLOUD_FEDERATED"}, status=400)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    req_handle = str(body.get("handle", "")).strip().lower().lstrip("@")
    cert_hex = str(body.get("deviceCertHex", "")).strip().lower()
    challenge_id = str(body.get("challengeId", "")).strip()
    sig_hex = str(body.get("signatureHex", "")).strip().lower()
    if not _HANDLE_RE.match(req_handle) or not cert_hex:
        return JsonResponse({"error": "Valid handle and deviceCertHex required"}, status=400)
    if not challenge_id or not sig_hex:
        return JsonResponse(
            {"error": "Signed AuthChallenge (challengeId + signatureHex) required to prove DeviceCert possession"},
            status=401,
        )

    try:
        cert = DeviceCert.from_bytes(bytes.fromhex(cert_hex))
    except ValueError:
        cert = None
    if cert is None or not cert.verify():
        return JsonResponse({"error": "Invalid DeviceCert signature"}, status=400)

    # Verify proof-of-possession of cert.device_pub over single-use server AuthChallenge
    ch = AuthChallenge.objects.filter(challenge_id=challenge_id).first()
    if ch is None or ch.used or ch.expires_at < timezone.now():
        return JsonResponse({"error": "Challenge missing, expired, or already used"}, status=401)
    if ch.device_pub_hex != cert.device_pub_hex or ch.user_pub_hex != cert.user_pub_hex:
        return JsonResponse({"error": "Challenge does not match DeviceCert keys"}, status=401)
    try:
        sig_bytes = bytes.fromhex(sig_hex)
        nonce_bytes = bytes.fromhex(ch.nonce_hex)
    except ValueError:
        return JsonResponse({"error": "Invalid hex signature"}, status=400)
    if not verify_ed25519(cert.device_pub, nonce_bytes, sig_bytes):
        return JsonResponse({"error": "Ed25519 challenge signature verification failed"}, status=401)
    ch.used = True
    ch.save(update_fields=["used"])

    cloud_rec = _fetch_cloud_handle_record(cfg.cloud_issuer_url, req_handle)
    if cloud_rec is None:
        return JsonResponse(
            {"error": f"Could not verify @{req_handle} with Yodel Cloud ({cfg.cloud_issuer_url})"},
            status=502,
        )
    allowed_keys = cloud_rec.get("authorizedPubHexes") or [cloud_rec["userPubHex"]]
    if cert.user_pub_hex not in allowed_keys:
        return JsonResponse(
            {"error": "KEY_COLLISION: DeviceCert root key does not match Yodel Cloud @handle"},
            status=403,
        )

    User = get_user_model()
    user, _ = User.objects.get_or_create(username=req_handle, defaults={"is_active": True})
    if not user.is_active:
        return JsonResponse({"error": "Federated account is disabled on this server"}, status=403)

    IdentityHandle.objects.update_or_create(
        handle=req_handle,
        defaults={"user_pub_hex": cert.user_pub_hex, "django_user": user},
    )
    CrewMembership.objects.filter(handle=req_handle, user__isnull=True).update(
        user=user, user_pub_hex=cert.user_pub_hex
    )

    token = issue_session_token(
        secret_key=django_settings.SECRET_KEY,
        user_pub_hex=cert.user_pub_hex,
        device_pub_hex=cert.device_pub_hex,
        device_id=cert.device_id,
        handle=req_handle,
    )
    is_server_owner, crews_data = _serialize_crews_for_actor(cfg, user, req_handle)
    proto = request.META.get("HTTP_X_FORWARDED_PROTO", "")
    ws_scheme = "wss" if (request.is_secure() or proto == "https") else "ws"
    ws_url = f"{ws_scheme}://{request.get_host()}/ws"
    return JsonResponse(
        {
            "ok": True,
            "serverName": cfg.name,
            "wsUrl": ws_url,
            "authMode": cfg.auth_mode,
            "cloudIssuerUrl": cfg.cloud_issuer_url,
            "handle": req_handle,
            "username": user.username,
            "isServerOwner": is_server_owner,
            "userPubHex": cert.user_pub_hex,
            "fingerprint": short_fingerprint(cert.user_pub),
            "token": token,
            "crews": crews_data,
        }
    )


@csrf_exempt
@require_http_methods(["GET", "POST"])
def crew_members_view(request: HttpRequest, slug: str) -> JsonResponse:
    """List or manage Discord-style RBAC memberships for an Online Crew."""
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required"}, status=401)
    actor_role = _actor_crew_role(cfg, crew, user, ident, handle)

    if request.method == "GET":
        if actor_role is None and not crew.is_public:
            return JsonResponse({"error": "Not a member of this crew"}, status=403)
        members = [
            {
                "id": m.id,
                "username": m.user.username if m.user else None,
                "handle": m.handle or (m.user.username if m.user else ""),
                "userPubHex": m.user_pub_hex or None,
                "role": m.role,
                "canTx": m.can_tx,
                "allowedRooms": m.allowed_rooms_json or [],
                "joinedAt": m.joined_at.isoformat(),
            }
            for m in crew.memberships.select_related("user").all()
        ]
        return JsonResponse(
            {
                "ok": True,
                "crewSlug": crew.slug,
                "crewName": crew.name,
                "crewType": crew.crew_type,
                "yourRole": actor_role,
                "members": members,
            }
        )

    if not _can_manage_crew(actor_role):
        return JsonResponse({"error": "Crew Owner or Admin role required"}, status=403)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    action = str(body.get("action", "upsert")).strip().lower()
    target_handle = str(body.get("handle") or body.get("username") or "").strip().lower().lstrip("@")
    target_role = str(body.get("role", CrewMembership.ROLE_MEMBER)).strip().upper()
    if not target_handle:
        return JsonResponse({"error": "handle or username required"}, status=400)
    if target_role not in (CrewMembership.ROLE_OWNER, CrewMembership.ROLE_ADMIN, CrewMembership.ROLE_MEMBER):
        return JsonResponse({"error": "Invalid role"}, status=400)
    if target_role == CrewMembership.ROLE_OWNER and actor_role != CrewMembership.ROLE_OWNER:
        return JsonResponse({"error": "Only the Crew Owner can grant OWNER role"}, status=403)

    if action == "remove":
        if crew.owner and crew.owner.username.lower() == target_handle:
            return JsonResponse({"error": "Cannot remove the Crew Owner"}, status=400)
        deleted, _ = CrewMembership.objects.filter(crew=crew, handle=target_handle).delete()
        User = get_user_model()
        t_user = User.objects.filter(username__iexact=target_handle).first()
        if t_user:
            crew.members.remove(t_user)
        return JsonResponse({"ok": True, "removed": deleted > 0, "handle": target_handle})

    User = get_user_model()
    t_user = User.objects.filter(username__iexact=target_handle).first()
    ih = IdentityHandle.objects.filter(handle=target_handle).first()
    can_tx = bool(body.get("canTx", True))
    raw_rooms = body.get("allowedRooms")
    allowed_rooms = []
    if isinstance(raw_rooms, list):
        for r in raw_rooms:
            try:
                allowed_rooms.append(int(r))
            except (TypeError, ValueError):
                pass
    mem, _ = CrewMembership.objects.update_or_create(
        crew=crew,
        handle=target_handle,
        defaults={
            "user": t_user or (ih.django_user if ih else None),
            "user_pub_hex": ih.user_pub_hex if ih else "",
            "role": target_role,
            "can_tx": can_tx,
            "allowed_rooms_json": allowed_rooms,
            "invited_by": user,
        },
    )
    if mem.user:
        crew.members.add(mem.user)
    return JsonResponse(
        {
            "ok": True,
            "crewSlug": crew.slug,
            "handle": mem.handle,
            "role": mem.role,
            "canTx": mem.can_tx,
            "allowedRooms": mem.allowed_rooms_json or [],
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def crew_room_members_view(request: HttpRequest, slug: str, room_id: int) -> JsonResponse:
    """
    Server/Owner/Admin explicitly adds or removes a user from a specific channel (`room_id`) in an Online Crew.
    Automatically ensures the user is a member of the crew and updates `allowed_rooms_json` cleanly.
    """
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required"}, status=401)
    if not _can_manage_crew(_actor_crew_role(cfg, crew, user, ident, handle)):
        return JsonResponse({"error": "Crew Owner or Admin role required"}, status=403)
    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    target_handle = str(body.get("handle") or body.get("username") or "").strip().lower().lstrip("@")
    action = str(body.get("action", "add")).strip().lower()
    if not target_handle:
        return JsonResponse({"error": "handle or username required"}, status=400)
    if action not in ("add", "remove"):
        return JsonResponse({"error": "action must be 'add' or 'remove'"}, status=400)

    all_room_ids = [int(r["id"]) for r in crew.rooms_list() if isinstance(r, dict) and "id" in r]
    if room_id not in all_room_ids:
        return JsonResponse({"error": f"Channel #{room_id} does not exist in crew {crew.slug}"}, status=404)

    User = get_user_model()
    t_user = User.objects.filter(username__iexact=target_handle).first()
    ih = IdentityHandle.objects.filter(handle=target_handle).first()
    mem, created = CrewMembership.objects.get_or_create(
        crew=crew,
        handle=target_handle,
        defaults={
            "user": t_user or (ih.django_user if ih else None),
            "user_pub_hex": ih.user_pub_hex if ih else "",
            "role": CrewMembership.ROLE_MEMBER,
            "can_tx": bool(body.get("canTx", True)),
            "allowed_rooms_json": [room_id] if action == "add" else [],
            "invited_by": user,
        },
    )
    if mem.user:
        crew.members.add(mem.user)
    if not created:
        cur_rooms = [int(r) for r in (mem.allowed_rooms_json or [])]
        if action == "add":
            if cur_rooms and room_id not in cur_rooms:
                cur_rooms.append(room_id)
                mem.allowed_rooms_json = sorted(set(cur_rooms))
                mem.save(update_fields=["allowed_rooms_json"])
        else:
            effective = cur_rooms if cur_rooms else list(all_room_ids)
            mem.allowed_rooms_json = [r for r in effective if r != room_id]
            mem.save(update_fields=["allowed_rooms_json"])

    return JsonResponse(
        {
            "ok": True,
            "crewSlug": crew.slug,
            "roomId": room_id,
            "action": action,
            "handle": mem.handle,
            "allowedRooms": mem.allowed_rooms_json or [],
        }
    )


@csrf_exempt
@require_http_methods(["GET", "POST"])
def crew_invites_view(request: HttpRequest, slug: str) -> JsonResponse:
    """List or mint server-managed Discord-style invites for an Online Crew."""
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required"}, status=401)
    actor_role = _actor_crew_role(cfg, crew, user, ident, handle)
    if not _can_manage_crew(actor_role):
        return JsonResponse({"error": "Crew Owner or Admin permission required to manage invites"}, status=403)

    ws_url = _build_ws_url(request)
    if request.method == "GET":
        invites = [
            {
                "code": inv.code,
                "role": inv.role,
                "label": inv.label,
                "uses": inv.uses,
                "maxUses": inv.max_uses,
                "revoked": inv.revoked,
                "expiresAt": inv.expires_at.isoformat() if inv.expires_at else None,
                "inviteUri": f"yodel://invite/v1?{urlencode({'srv': ws_url, 'crew': crew.slug, 'code': inv.code})}",
            }
            for inv in crew.invites.all()[:50]
        ]
        return JsonResponse({"ok": True, "crewSlug": crew.slug, "invites": invites})

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    role = str(body.get("role", CrewMembership.ROLE_MEMBER)).strip().upper()
    if role not in (CrewMembership.ROLE_MEMBER, CrewMembership.ROLE_ADMIN):
        return JsonResponse({"error": "Invite role must be MEMBER or ADMIN"}, status=400)
    try:
        max_uses = max(0, min(1000, int(body.get("maxUses", 0))))
        expires_hours = max(0, min(24 * 90, int(body.get("expiresInHours", 168))))
    except (TypeError, ValueError):
        return JsonResponse({"error": "maxUses and expiresInHours must be integers"}, status=400)

    code = secrets.token_urlsafe(9).replace("_", "").replace("-", "")[:12]
    expires_at = timezone.now() + datetime.timedelta(hours=expires_hours) if expires_hours > 0 else None
    inv = CrewInvite.objects.create(
        code=code,
        crew=crew,
        created_by=user,
        role=role,
        label=str(body.get("label", "")).strip()[:64],
        max_uses=max_uses,
        expires_at=expires_at,
    )
    invite_uri = f"yodel://invite/v1?{urlencode({'srv': ws_url, 'crew': crew.slug, 'code': inv.code})}"
    return JsonResponse(
        {
            "ok": True,
            "code": inv.code,
            "crewSlug": crew.slug,
            "crewName": crew.name,
            "role": inv.role,
            "maxUses": inv.max_uses,
            "expiresAt": inv.expires_at.isoformat() if inv.expires_at else None,
            "inviteUri": invite_uri,
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def crew_invite_revoke_view(request: HttpRequest, slug: str, code: str) -> JsonResponse:
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required"}, status=401)
    if not _can_manage_crew(_actor_crew_role(cfg, crew, user, ident, handle)):
        return JsonResponse({"error": "Crew Owner or Admin permission required"}, status=403)
    inv = CrewInvite.objects.filter(crew=crew, code=code).first()
    if inv is None:
        return JsonResponse({"error": "Invite not found"}, status=404)
    inv.revoked = True
    inv.save(update_fields=["revoked"])
    return JsonResponse({"ok": True, "code": inv.code, "revoked": True})


@csrf_exempt
@require_http_methods(["POST"])
def crew_invite_join_view(request: HttpRequest, code: str) -> JsonResponse:
    """Authenticated user redeems a server-managed Online Crew invite code (Discord-style join)."""
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required to join an Online Crew"}, status=401)

    inv = CrewInvite.objects.select_related("crew").filter(code=code).first()
    if inv is None or inv.revoked:
        return JsonResponse({"error": "Invite invalid or revoked"}, status=404)
    if inv.expires_at and inv.expires_at < timezone.now():
        return JsonResponse({"error": "Invite expired"}, status=410)
    if inv.max_uses > 0 and inv.uses >= inv.max_uses:
        return JsonResponse({"error": "Invite max uses reached"}, status=410)

    crew = inv.crew
    pub_hex = ident["sub"] if ident else ""
    mem_handle = handle or (user.username.lower() if user else pub_hex[:12])
    mem, created = CrewMembership.objects.get_or_create(
        crew=crew,
        handle=mem_handle,
        defaults={
            "user": user,
            "user_pub_hex": pub_hex,
            "role": inv.role,
            "invited_by": inv.created_by,
        },
    )
    if not created and user and mem.user_id is None:
        mem.user = user
        mem.save(update_fields=["user"])
    if user:
        crew.members.add(user)
    if created:
        inv.uses += 1
        inv.save(update_fields=["uses"])

    return JsonResponse(
        {
            "ok": True,
            "crew": {
                "slug": crew.slug,
                "name": crew.name,
                "crewType": crew.crew_type,
                "isPublic": crew.is_public,
                "wsUrl": _build_ws_url(request),
                "passphrase": crew.passphrase,
                "rooms": crew.rooms_list(),
                "role": mem.role,
            },
        }
    )


def _broadcast_netsplit_to_console(passphrase: str, crew_slug: str, bridged_by: str, records: list[dict]) -> None:
    """Best-effort live notification to connected /console-ws clients when a detached cluster merges back in."""
    if not records:
        return
    try:
        import asyncio
        import yodel_base

        topic = yodel_base.compute_crew_topic_hex(passphrase)
        sessions = list(yodel_base.BROKER.console_clients.get(topic, set()))
        if not sessions:
            return
        payload = {
            "kind": "netsplit_sync",
            "crewSlug": crew_slug,
            "bridgedBy": bridged_by,
            "count": len(records),
            "detachedCount": sum(1 for r in records if r.get("isDetached")),
            "messages": records,
        }
        loop = asyncio.get_running_loop()
        for sess in sessions:
            if not sess.ws.closed:
                loop.create_task(sess.ws.send_json(payload))
    except Exception:
        pass


@csrf_exempt
@require_http_methods(["POST"])
def crew_netsplit_sync_view(request: HttpRequest, slug: str) -> JsonResponse:
    """
    First-class Netsplit Reconciliation for Online Crews:
    Accepts historical messages captured while a detached RF cluster was offline,
    preserves original `sentAtMs`, stamps server `syncedAtMs`, flags `isDetached` when
    delayed >= 60s (or explicitly marked detached), deduplicates, and notifies connected peers.
    """
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if cfg.auth_mode != ServerConfig.AUTH_MODE_OPEN_KEYPAIR:
        if user is None and ident is None:
            return JsonResponse({"error": "Authentication required"}, status=401)
        if _actor_crew_role(cfg, crew, user, ident, handle) is None and not crew.is_public:
            return JsonResponse({"error": "Not a member of this Online Crew"}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    raw_msgs = body.get("messages")
    if not isinstance(raw_msgs, list):
        return JsonResponse({"error": "messages list required"}, status=400)

    now_ms = int(time.time() * 1000)
    bridged_by = str(body.get("bridgedBy") or handle or (user.username if user else "PEER")).strip()[:64]
    accepted = 0
    duplicates = 0
    detached_count = 0
    created_dicts: list[dict] = []

    for item in raw_msgs[:200]:
        if not isinstance(item, dict):
            continue
        try:
            room_id = max(1, int(item.get("roomId", 101)))
            sender_id = max(0, int(item.get("senderId", 0)))
            clip_id = max(0, int(item.get("clipId", 0)))
            sent_at_ms = int(item.get("sentAtMs") or now_ms)
            duration_ms = max(0, int(item.get("durationMs", 0)))
        except (TypeError, ValueError):
            continue
        if sent_at_ms <= 0 or sent_at_ms > now_ms + 300_000:
            sent_at_ms = now_ms

        kind_raw = str(item.get("kind", CrewMessageRecord.KIND_VOICE)).strip().upper()
        kind = kind_raw if kind_raw in (CrewMessageRecord.KIND_VOICE, CrewMessageRecord.KIND_TEXT, CrewMessageRecord.KIND_PIN) else CrewMessageRecord.KIND_VOICE
        is_detached = bool(item.get("detached")) or ((now_ms - sent_at_ms) >= 60_000)

        lat = item.get("lat")
        lon = item.get("lon")
        try:
            lat_f = float(lat) if lat is not None else None
            lon_f = float(lon) if lon is not None else None
        except (TypeError, ValueError):
            lat_f, lon_f = None, None

        rec, created = CrewMessageRecord.objects.get_or_create(
            crew=crew,
            room_id=room_id,
            sender_id=sender_id,
            clip_id=clip_id,
            defaults={
                "sender_callsign": str(item.get("senderCallsign", "CREW")).strip()[:32] or "CREW",
                "sender_handle": str(item.get("senderHandle", "")).strip().lower()[:32],
                "kind": kind,
                "transcript": str(item.get("transcript", "")).strip()[:1000],
                "duration_ms": duration_ms,
                "lat": lat_f,
                "lon": lon_f,
                "pin_label": str(item.get("pinLabel", "")).strip()[:64],
                "wire_b64": str(item.get("wireB64", "")).strip()[:8192],
                "sent_at_ms": sent_at_ms,
                "synced_at_ms": now_ms,
                "is_detached": is_detached,
                "bridged_by": bridged_by if is_detached else "",
            },
        )
        if created:
            accepted += 1
            if rec.is_detached:
                detached_count += 1
            created_dicts.append(rec.to_dict())
        else:
            duplicates += 1

    if created_dicts:
        _broadcast_netsplit_to_console(crew.passphrase, crew.slug, bridged_by, created_dicts)

    return JsonResponse(
        {
            "ok": True,
            "crewSlug": crew.slug,
            "accepted": accepted,
            "duplicates": duplicates,
            "detachedCount": detached_count,
            "serverNowMs": now_ms,
            "messages": created_dicts,
        }
    )


@require_http_methods(["GET"])
def crew_messages_view(request: HttpRequest, slug: str) -> JsonResponse:
    """Fetch Online Crew message history (including Detached netsplit timestamps) for mobile & browser catch-up."""
    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if cfg.auth_mode != ServerConfig.AUTH_MODE_OPEN_KEYPAIR or not crew.is_public:
        if user is None and ident is None:
            return JsonResponse({"error": "Authentication required"}, status=401)
        if _actor_crew_role(cfg, crew, user, ident, handle) is None and not crew.is_public:
            return JsonResponse({"error": "Not a member of this Online Crew"}, status=403)

    try:
        since_ms = int(request.GET.get("sinceMs", "0") or "0")
        limit = max(1, min(200, int(request.GET.get("limit", "60") or "60")))
    except ValueError:
        return JsonResponse({"error": "Invalid sinceMs or limit"}, status=400)

    qs = CrewMessageRecord.objects.filter(crew=crew)
    if since_ms > 0:
        qs = qs.filter(synced_at_ms__gt=since_ms)
    records = [m.to_dict() for m in qs.order_by("-sent_at_ms")[:limit]]
    return JsonResponse(
        {
            "ok": True,
            "crewSlug": crew.slug,
            "crewType": crew.crew_type,
            "detachedTotal": CrewMessageRecord.objects.filter(crew=crew, is_detached=True).count(),
            "messages": records,
        }
    )


@require_http_methods(["GET"])
def crew_message_audio_view(request: HttpRequest, slug: str, message_id: int) -> HttpResponse:
    """Stream an archived Online Crew voice clip decoded on-the-fly to 48 kHz mono WAV."""
    from .crew_archive import decode_clip_audio_to_wav, has_clip_audio

    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if cfg.auth_mode != ServerConfig.AUTH_MODE_OPEN_KEYPAIR or not crew.is_public:
        if user is None and ident is None:
            return JsonResponse({"error": "Authentication required"}, status=401)
        if _actor_crew_role(cfg, crew, user, ident, handle) is None and not crew.is_public:
            return JsonResponse({"error": "Not a member of this Online Crew"}, status=403)

    rec = CrewMessageRecord.objects.filter(id=message_id, crew=crew).first()
    if rec is None or not has_clip_audio(rec.wire_b64):
        return JsonResponse({"error": "Archived audio not available for this message"}, status=404)

    wav_bytes = decode_clip_audio_to_wav(rec.wire_b64)
    if not wav_bytes:
        return JsonResponse({"error": "Failed to decode archived audio"}, status=500)

    resp = HttpResponse(wav_bytes, content_type="audio/wav")
    resp["Cache-Control"] = "private, max-age=3600"
    resp["Content-Disposition"] = f'inline; filename="yodel-{crew.slug}-{rec.id}.wav"'
    return resp


@csrf_exempt
@require_http_methods(["POST"])
def crew_tx_grant_view(request: HttpRequest, slug: str) -> JsonResponse:
    """
    RBAC-gated short-lived TX capability lease (`TxGrant`) for Online Crews & Dispatch/Stage channels.
    Checks member's `can_tx` + `allowed_rooms_json` before minting a signed short-lived Ed25519 grant.
    """
    import base64

    cfg = _get_server_cfg()
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    user, ident, handle = _resolve_actor(request)
    if user is None and ident is None:
        return JsonResponse({"error": "Authentication required"}, status=401)
    actor_role = _actor_crew_role(cfg, crew, user, ident, handle)
    if actor_role is None:
        return JsonResponse({"error": "Not a member of this crew"}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    req_room = body.get("roomId")
    req_room_id = None
    if req_room is not None:
        try:
            req_room_id = int(req_room)
        except (TypeError, ValueError):
            return JsonResponse({"error": "roomId must be an integer"}, status=400)
    try:
        ttl_sec = max(60, min(3600, int(body.get("ttlSec", 900))))
    except (TypeError, ValueError):
        return JsonResponse({"error": "ttlSec must be an integer"}, status=400)

    can_tx = True
    allowed_rooms: list[int] = []
    if actor_role != CrewMembership.ROLE_OWNER:
        q = Q()
        if user is not None:
            q |= Q(user=user)
        if ident and ident.get("sub"):
            q |= Q(user_pub_hex=ident["sub"])
        if handle:
            q |= Q(handle=handle)
        mem = CrewMembership.objects.filter(crew=crew).filter(q).first() if q else None
        if mem is not None:
            can_tx = bool(mem.can_tx)
            allowed_rooms = [int(r) for r in (mem.allowed_rooms_json or [])]

    if not can_tx:
        return JsonResponse({"error": "Listen-only member (can_tx=false): broadcast denied"}, status=403)
    if req_room_id is not None and allowed_rooms and req_room_id not in allowed_rooms:
        return JsonResponse({"error": f"Room #{req_room_id} is restricted for your role"}, status=403)

    exp = int(time.time()) + ttl_sec
    claims = {
        "v": 1,
        "crew": crew.slug,
        "sub": ident["sub"] if ident else "",
        "hdl": handle,
        "role": actor_role,
        "canTx": True,
        "rooms": [req_room_id] if req_room_id is not None else allowed_rooms,
        "exp": exp,
        "jti": secrets.token_hex(8),
    }
    payload_bytes = json.dumps(claims, sort_keys=True, separators=(",", ":")).encode("utf-8")
    bot = _get_bot_identity()
    sig = bot.ed_priv.sign(b"yodel-tx-grant-v1:" + payload_bytes)
    b64_body = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=").decode("ascii")
    b64_sig = base64.urlsafe_b64encode(sig).rstrip(b"=").decode("ascii")
    return JsonResponse(
        {
            "ok": True,
            "txGrant": f"{b64_body}.{b64_sig}",
            "issuerEd25519PubHex": bot.ed25519_pub_hex,
            "claims": claims,
            "expiresInSec": ttl_sec,
        }
    )


@require_http_methods(["GET"])
def dm_threads_view(request: HttpRequest) -> JsonResponse:
    """List 1:1 Direct Message threads for the authenticated user."""
    user, ident, handle = _resolve_actor(request)
    if (user is None and ident is None) or not handle:
        return JsonResponse({"error": "Authentication required"}, status=401)

    msgs = DirectMessage.objects.filter(
        Q(sender_handle=handle) | Q(recipient_handle=handle)
    ).order_by("-sent_at_ms")[:200]
    threads: dict[str, dict] = {}
    for m in msgs:
        peer = m.recipient_handle if m.sender_handle == handle else m.sender_handle
        if peer not in threads:
            threads[peer] = {
                "peerHandle": peer,
                "threadKey": m.thread_key,
                "lastMessage": m.to_dict(),
                "detachedCount": 0,
            }
        if m.is_detached:
            threads[peer]["detachedCount"] += 1
    return JsonResponse({"ok": True, "handle": handle, "threads": list(threads.values())})


@csrf_exempt
@require_http_methods(["GET", "POST"])
def dm_messages_view(request: HttpRequest, peer_handle: str) -> JsonResponse:
    """Fetch or send/sync 1:1 Direct Messages (supports first-class Detached Netsplit timestamps)."""
    user, ident, handle = _resolve_actor(request)
    if (user is None and ident is None) or not handle:
        return JsonResponse({"error": "Authentication required"}, status=401)
    peer = peer_handle.strip().lower().lstrip("@")
    if not _HANDLE_RE.match(peer):
        return JsonResponse({"error": "Invalid peer handle"}, status=400)
    thread_key = DirectMessage.make_thread_key(handle, peer)

    if request.method == "GET":
        try:
            since_ms = int(request.GET.get("sinceMs", "0") or "0")
            limit = max(1, min(200, int(request.GET.get("limit", "60") or "60")))
        except ValueError:
            return JsonResponse({"error": "Invalid query params"}, status=400)
        qs = DirectMessage.objects.filter(thread_key=thread_key)
        if since_ms > 0:
            qs = qs.filter(synced_at_ms__gt=since_ms)
        return JsonResponse(
            {
                "ok": True,
                "peerHandle": peer,
                "threadKey": thread_key,
                "messages": [m.to_dict() for m in qs.order_by("-sent_at_ms")[:limit]],
            }
        )

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    now_ms = int(time.time() * 1000)
    try:
        sent_at_ms = int(body.get("sentAtMs") or now_ms)
        duration_ms = max(0, int(body.get("durationMs", 0)))
    except (TypeError, ValueError):
        return JsonResponse({"error": "Invalid numeric timestamp or duration"}, status=400)
    if sent_at_ms <= 0 or sent_at_ms > now_ms + 300_000:
        sent_at_ms = now_ms

    kind_raw = str(body.get("kind", DirectMessage.KIND_TEXT)).strip().upper()
    kind = kind_raw if kind_raw in (DirectMessage.KIND_TEXT, DirectMessage.KIND_VOICE, DirectMessage.KIND_PIN) else DirectMessage.KIND_TEXT
    msg_body = str(body.get("body") or body.get("transcript") or "").strip()[:2000]
    client_msg_id = str(body.get("clientMsgId", "")).strip()[:64]
    if not msg_body and not body.get("wireB64"):
        return JsonResponse({"error": "DM body or wireB64 required"}, status=400)

    if client_msg_id:
        existing = DirectMessage.objects.filter(thread_key=thread_key, client_msg_id=client_msg_id).first()
        if existing is not None:
            return JsonResponse({"ok": True, "duplicate": True, "message": existing.to_dict()})

    is_detached = bool(body.get("detached")) or ((now_ms - sent_at_ms) >= 60_000)
    dm = DirectMessage.objects.create(
        thread_key=thread_key,
        sender_handle=handle,
        recipient_handle=peer,
        sender_callsign=str(body.get("senderCallsign") or handle.upper()).strip()[:32],
        client_msg_id=client_msg_id,
        kind=kind,
        body=msg_body,
        duration_ms=duration_ms,
        wire_b64=str(body.get("wireB64", "")).strip()[:8192],
        sent_at_ms=sent_at_ms,
        synced_at_ms=now_ms,
        is_detached=is_detached,
        bridged_by=str(body.get("bridgedBy") or handle).strip()[:64] if is_detached else "",
    )

    lat_val = body.get("lat")
    lon_val = body.get("lon")
    bot_reply = maybe_reply_to_bot_dm(
        peer_handle=peer,
        sender_handle=handle,
        sender_user=user,
        text=msg_body,
        crew_slug=(str(body.get("crewSlug") or "").strip().lower() or None),
        lat=float(lat_val) if lat_val is not None else None,
        lon=float(lon_val) if lon_val is not None else None,
    )
    resp_payload = {"ok": True, "duplicate": False, "message": dm.to_dict()}
    if bot_reply is not None:
        resp_payload["botReply"] = bot_reply.to_dict()
    return JsonResponse(resp_payload)


@require_http_methods(["GET"])
def bots_catalog_view(request: HttpRequest) -> JsonResponse:
    """List discovered django-ergo bots available on this Yodel Base server."""
    bots = discover_bots()
    return JsonResponse(
        {
            "ok": True,
            "botsEnabled": bots_feature_enabled(),
            "bots": [b.to_dict() for b in bots.values()],
        }
    )


@csrf_exempt
@require_http_methods(["GET", "POST"])
def crew_bots_view(request: HttpRequest, slug: str) -> JsonResponse:
    """
    List bots bound to a crew (`GET`, members) or invite/configure a django-ergo bot on a crew
    (`POST`, Crew Owner / Admin / Server Owner only). Defaults to `triggerMode=DM_ONLY`.
    """
    user, ident, handle = _resolve_actor(request)
    if (user is None and ident is None) or not handle:
        return JsonResponse({"error": "Authentication required"}, status=401)
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)

    actor_role = _actor_crew_role(_get_server_cfg(), crew, user, ident, handle)
    is_admin = actor_role in (CrewMembership.ROLE_OWNER, CrewMembership.ROLE_ADMIN)
    is_member = is_admin or crew.is_public or actor_role is not None

    if request.method == "GET":
        if not is_member:
            return JsonResponse({"error": "Forbidden"}, status=403)
        bindings = ChannelBotBinding.objects.filter(crew=crew)
        return JsonResponse(
            {
                "ok": True,
                "crewSlug": crew.slug,
                "botsEnabled": bots_feature_enabled(),
                "bindings": [b.to_dict() for b in bindings],
            }
        )

    if not is_admin:
        return JsonResponse({"error": "Only crew owner or admin may configure crew bots"}, status=403)

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON"}, status=400)

    bot_name = str(body.get("botName") or "").strip().lower().lstrip("@")
    bots = discover_bots()
    if not bot_name or bot_name not in bots:
        return JsonResponse(
            {"error": f"Unknown bot '{bot_name}'. Available: {', '.join(sorted(bots.keys()))}"},
            status=400,
        )
    bot_def = bots[bot_name]

    valid_triggers = {c[0] for c in ChannelBotBinding.TRIGGER_CHOICES}
    valid_replies = {c[0] for c in ChannelBotBinding.REPLY_CHOICES}
    trigger_raw = str(body.get("triggerMode") or bot_def.default_trigger).strip().upper()
    reply_raw = str(body.get("replyMode") or bot_def.default_reply).strip().upper()
    trigger_mode = trigger_raw if trigger_raw in valid_triggers else ChannelBotBinding.TRIGGER_DM_ONLY
    reply_mode = reply_raw if reply_raw in valid_replies else ChannelBotBinding.REPLY_CAPTION_ONLY

    allowed_rooms = body.get("allowedRooms")
    if allowed_rooms is None:
        clean_rooms: list[int] = []
    elif isinstance(allowed_rooms, list):
        try:
            clean_rooms = sorted({int(r) for r in allowed_rooms})
        except (TypeError, ValueError):
            return JsonResponse({"error": "allowedRooms must be integers"}, status=400)
    else:
        return JsonResponse({"error": "allowedRooms must be a list"}, status=400)

    binding, created = ChannelBotBinding.objects.update_or_create(
        crew=crew,
        bot_name=bot_name,
        defaults={
            "display_name": str(body.get("displayName") or bot_def.display_name).strip()[:64],
            "trigger_mode": trigger_mode,
            "reply_mode": reply_mode,
            "wake_phrase": str(body.get("wakePhrase") or f"Hey {bot_def.display_name}").strip()[:64],
            "allowed_rooms_json": clean_rooms,
            "can_drop_pins": bool(body.get("canDropPins", bot_def.default_can_drop_pins)),
            "can_tx_channel": bool(body.get("canTxChannel", bot_def.default_can_tx_channel)),
            "can_tx_lora": bool(body.get("canTxLora", False)),
            "enabled": bool(body.get("enabled", True)),
            "config_json": body.get("config") if isinstance(body.get("config"), dict) else {},
            "added_by": user,
        },
    )
    return JsonResponse({"ok": True, "created": created, "binding": binding.to_dict()})


@csrf_exempt
@require_http_methods(["DELETE"])
def crew_bot_delete_view(request: HttpRequest, slug: str, bot_name: str) -> JsonResponse:
    """Remove a django-ergo bot binding from a crew (Crew Owner / Admin / Server Owner only)."""
    user, ident, handle = _resolve_actor(request)
    if (user is None and ident is None) or not handle:
        return JsonResponse({"error": "Authentication required"}, status=401)
    crew = Crew.objects.select_related("owner").filter(slug=slug).first()
    if crew is None:
        return JsonResponse({"error": "Crew not found"}, status=404)
    actor_role = _actor_crew_role(_get_server_cfg(), crew, user, ident, handle)
    if actor_role not in (CrewMembership.ROLE_OWNER, CrewMembership.ROLE_ADMIN):
        return JsonResponse({"error": "Only crew owner or admin may remove crew bots"}, status=403)
    clean_bot = bot_name.strip().lower().lstrip("@")
    deleted, _ = ChannelBotBinding.objects.filter(crew=crew, bot_name=clean_bot).delete()
    if not deleted:
        return JsonResponse({"error": "Bot binding not found"}, status=404)
    return JsonResponse({"ok": True, "removed": clean_bot})
