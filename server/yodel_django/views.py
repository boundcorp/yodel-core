import json
from pathlib import Path

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.db.models import Q
from django.http import FileResponse, HttpRequest, HttpResponse, JsonResponse
from django.shortcuts import redirect, render
from django.views.decorators.http import require_http_methods

from .models import Crew, ServerConfig

STATIC_INDEX = Path(__file__).resolve().parent.parent / "static" / "index.html"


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


@require_http_methods(["GET", "POST"])
def login_view(request: HttpRequest) -> HttpResponse:
    cfg = _get_server_cfg()
    if request.user.is_authenticated:
        return redirect("/")
    error = None
    next_url = request.GET.get("next") or request.POST.get("next") or "/"
    if not next_url.startswith("/"):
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
        {
            "server_name": cfg.name,
            "server_owner": cfg.owner.username if cfg.owner else "admin",
            "allow_registration": cfg.allow_registration,
            "error": error,
            "next": next_url,
        },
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
        {
            "server_name": cfg.name,
            "server_owner": cfg.owner.username if cfg.owner else "admin",
            "register_mode": True,
            "allow_registration": True,
            "error": error,
            "next": "/",
        },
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
            "requireBrowserAuth": cfg.require_browser_auth,
            "publicCrews": [
                {"slug": c["slug"], "name": c["name"], "owner": c["owner__username"]} for c in pub_crews
            ],
            **stats,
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
    return JsonResponse(
        {
            "serverName": cfg.name,
            "serverOwner": cfg.owner.username if cfg.owner else None,
            "requireBrowserAuth": cfg.require_browser_auth,
            "allowPublicCrews": cfg.allow_public_crews,
            "publicCrews": pub_crews,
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

    body = json.loads(request.body.decode("utf-8") or "{}")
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

    body = json.loads(request.body.decode("utf-8") or "{}")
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
