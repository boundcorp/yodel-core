import os
import secrets
import tomllib
from pathlib import Path

from django.contrib.auth import get_user_model
from django.db import transaction

from .models import ChannelBotBinding, Crew, CrewMembership, ServerConfig

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_ROOMS = [
    {"id": 101, "name": "#MAIN"},
    {"id": 102, "name": "#SQUAD"},
    {"id": 103, "name": "#CAMP"},
    {"id": 104, "name": "#LONG-RANGE"},
]


def resolve_config_path() -> Path:
    env_path = os.environ.get("YODEL_CONFIG_FILE", "").strip()
    if env_path and Path(env_path).exists():
        return Path(env_path)
    for cand in (
        Path("/data/yodel-base.toml"),
        BASE_DIR / "yodel-base.toml",
        BASE_DIR / "yodel-base.example.toml",
    ):
        if cand.exists():
            return cand
    return BASE_DIR / "yodel-base.example.toml"


def _ensure_user(username: str, is_superuser: bool = False):
    User = get_user_model()
    clean = (username or "admin").strip()[:150] or "admin"
    user, created = User.objects.get_or_create(username=clean)
    if created:
        pw = os.environ.get("YODEL_OWNER_PASSWORD", "").strip()
        if not pw:
            pw = secrets.token_urlsafe(12)
            print(f"[yodel-base] Bootstrapped owner account '{clean}' (set YODEL_OWNER_PASSWORD in .env to customize)", flush=True)
        user.set_password(pw)
        user.is_staff = is_superuser
        user.is_superuser = is_superuser
        user.save()
    elif is_superuser and (not user.is_staff or not user.is_superuser):
        user.is_staff = True
        user.is_superuser = True
        user.save(update_fields=["is_staff", "is_superuser"])
    return user


@transaction.atomic
def sync_toml_to_db() -> ServerConfig:
    """Loads yodel-base.toml and reconciles ServerConfig, Server Owner, Crews, and Crew Owners into Django DB."""
    cfg_path = resolve_config_path()
    raw = {}
    if cfg_path.exists():
        with cfg_path.open("rb") as f:
            raw = tomllib.load(f)

    srv_sec = raw.get("server", {})
    srv_name = os.environ.get("YODEL_SERVER_NAME") or str(srv_sec.get("name", "Yodel Base")).strip()[:64] or "Yodel Base"
    owner_username = os.environ.get("YODEL_OWNER_USERNAME") or str(srv_sec.get("owner_username", "admin")).strip() or "admin"
    raw_auth_mode = (os.environ.get("YODEL_AUTH_MODE") or str(srv_sec.get("auth_mode", ServerConfig.AUTH_MODE_OPEN_KEYPAIR))).strip().upper()
    valid_modes = {
        ServerConfig.AUTH_MODE_OPEN_KEYPAIR,
        ServerConfig.AUTH_MODE_LOCAL_ACCOUNTS,
        ServerConfig.AUTH_MODE_CLOUD_FEDERATED,
    }
    auth_mode = raw_auth_mode if raw_auth_mode in valid_modes else ServerConfig.AUTH_MODE_OPEN_KEYPAIR
    cloud_issuer_url = (os.environ.get("YODEL_CLOUD_ISSUER_URL") or str(srv_sec.get("cloud_issuer_url", "https://yodelchat.com"))).strip()[:255]
    require_auth = bool(srv_sec.get("require_browser_auth", True))
    allow_reg = bool(srv_sec.get("allow_registration", False))
    allow_pub = bool(srv_sec.get("allow_public_crews", True))
    stt_model = os.environ.get("YODEL_STT_MODEL") or str(srv_sec.get("stt_model", "small.en")).strip() or "small.en"

    server_owner = _ensure_user(owner_username, is_superuser=True)

    srv_cfg = ServerConfig.objects.first()
    if srv_cfg is None:
        srv_cfg = ServerConfig.objects.create(
            name=srv_name,
            owner=server_owner,
            auth_mode=auth_mode,
            cloud_issuer_url=cloud_issuer_url,
            require_browser_auth=require_auth,
            allow_registration=allow_reg,
            allow_public_crews=allow_pub,
            stt_model=stt_model,
        )
    else:
        changed = False
        if srv_cfg.owner_id is None:
            srv_cfg.owner = server_owner
            changed = True
        if srv_cfg.name != srv_name:
            srv_cfg.name = srv_name
            changed = True
        if srv_cfg.auth_mode != auth_mode:
            srv_cfg.auth_mode = auth_mode
            changed = True
        if srv_cfg.cloud_issuer_url != cloud_issuer_url:
            srv_cfg.cloud_issuer_url = cloud_issuer_url
            changed = True
        if srv_cfg.require_browser_auth != require_auth:
            srv_cfg.require_browser_auth = require_auth
            changed = True
        if srv_cfg.allow_registration != allow_reg:
            srv_cfg.allow_registration = allow_reg
            changed = True
        if srv_cfg.allow_public_crews != allow_pub:
            srv_cfg.allow_public_crews = allow_pub
            changed = True
        if srv_cfg.stt_model != stt_model:
            srv_cfg.stt_model = stt_model
            changed = True
        if changed:
            srv_cfg.save()

    crews_sec = raw.get("crews") or []
    if not crews_sec and not Crew.objects.exists():
        crews_sec = [
            {
                "slug": "default",
                "name": "Alpha Crew",
                "owner_username": owner_username,
                "passphrase": "open-mesh",
                "is_public": False,
                "rooms": DEFAULT_ROOMS,
            }
        ]

    for c in crews_sec:
        slug = str(c.get("slug", "default")).strip().lower()[:48] or "default"
        cname = str(c.get("name", slug.title())).strip()[:64] or "Crew"
        c_owner_name = str(c.get("owner_username", owner_username)).strip() or owner_username
        c_owner = _ensure_user(c_owner_name, is_superuser=(c_owner_name == owner_username))
        c_pass = str(c.get("passphrase", "open-mesh") or "open-mesh")[:128]
        c_pub = bool(c.get("is_public", False))
        c_type_raw = str(c.get("crew_type", Crew.CREW_TYPE_ONLINE)).strip().upper()
        c_type = c_type_raw if c_type_raw in (Crew.CREW_TYPE_ONLINE, Crew.CREW_TYPE_OFF_GRID) else Crew.CREW_TYPE_ONLINE
        c_rooms = c.get("rooms") or DEFAULT_ROOMS

        crew, created = Crew.objects.get_or_create(
            slug=slug,
            defaults={
                "name": cname,
                "crew_type": c_type,
                "owner": c_owner,
                "passphrase": c_pass,
                "is_public": c_pub,
                "rooms_json": c_rooms,
            },
        )
        if created:
            crew.members.add(c_owner)
        elif crew.owner_id is None:
            crew.owner = c_owner
            crew.save(update_fields=["owner"])
            crew.members.add(c_owner)

        CrewMembership.objects.get_or_create(
            crew=crew,
            user=c_owner,
            defaults={
                "handle": c_owner.username.lower(),
                "role": CrewMembership.ROLE_OWNER,
            },
        )
        for mem_name in c.get("members") or []:
            clean_m = str(mem_name).strip()
            if not clean_m or clean_m == c_owner.username:
                continue
            m_user = _ensure_user(clean_m, is_superuser=False)
            crew.members.add(m_user)
            CrewMembership.objects.get_or_create(
                crew=crew,
                user=m_user,
                defaults={
                    "handle": m_user.username.lower(),
                    "role": CrewMembership.ROLE_MEMBER,
                    "invited_by": c_owner,
                },
            )

        # Optional django-ergo bot bootstrap per crew (e.g. YODEL_BOOTSTRAP_BOTS=scout,ergo)
        env_bots = [
            b.strip().lower()
            for b in os.environ.get("YODEL_BOOTSTRAP_BOTS", "").split(",")
            if b.strip()
        ]
        crew_bots = [str(b).strip().lower() for b in (c.get("bots") or []) if str(b).strip()]
        for bot_name in dict.fromkeys([*crew_bots, *env_bots]):
            ChannelBotBinding.objects.get_or_create(
                crew=crew,
                bot_name=bot_name,
                defaults={
                    "display_name": bot_name.title(),
                    "trigger_mode": ChannelBotBinding.TRIGGER_DM_ONLY,
                    "reply_mode": ChannelBotBinding.REPLY_CAPTION_ONLY,
                    "can_drop_pins": bot_name == "scout",
                    "can_tx_channel": False,
                    "can_tx_lora": False,
                    "enabled": True,
                    "added_by": c_owner,
                },
            )

    return srv_cfg
