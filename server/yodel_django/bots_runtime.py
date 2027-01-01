"""
Yodel Base — django-ergo Compatible Channel & DM-First Bot Runtime.

Design principles:
- Folder-based bots (`server/bots/<name>/bot.yaml` + `agents.md` + `tools/*.py`) matching
  `django-ergo`'s bot folder specification.
- DM-first by default (`trigger_mode = DM_ONLY`): personal queries ("what's the weather?",
  "where is Dad?", "what did I miss?") stay in private 1:1 DMs so shared radio channels stay quiet.
- Strict Crew RBAC: a bot only reads transcripts, GPS beacons, or Rally Pins from crews where
  BOTH (a) an enabled `ChannelBotBinding` exists for that bot AND (b) the asking user is a
  member/owner of that crew (or the crew is public).
- Works with zero external LLM keys (fast deterministic radio toolkit execution) and seamlessly
  exposes `make_yodel_toolkit(ctx)` for full `django-ergo` agent orchestration when installed.
"""

from __future__ import annotations

import json
import math
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

from django.db.models import Q

from .models import ChannelBotBinding, Crew, CrewMembership, CrewMessageRecord, DirectMessage

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_BOTS_DIR = BASE_DIR / "bots"

_CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
_WMO_CODES = {
    0: "clear",
    1: "mostly clear",
    2: "partly cloudy",
    3: "overcast",
    45: "foggy",
    48: "freezing fog",
    51: "light drizzle",
    53: "drizzle",
    55: "heavy drizzle",
    61: "light rain",
    63: "rain",
    65: "heavy rain",
    71: "light snow",
    73: "snow",
    75: "heavy snow",
    77: "snow grains",
    80: "rain showers",
    81: "showers",
    82: "heavy showers",
    85: "snow showers",
    86: "heavy snow showers",
    95: "thunderstorm",
}

# Optional injectable hooks for tests
_WEATHER_FETCHER: Optional[Callable[[float, float], dict]] = None
_ERGONAUT_CALLER: Optional[Callable[[str, str, Optional[dict]], dict]] = None
_SCOUT_LLM_CALLER: Optional[Callable[[str, str, bool], Optional[str]]] = None

KNOWLEDGE_DIR = DEFAULT_BOTS_DIR / "scout" / "knowledge"


def _scout_memory_dir() -> Path:
    data_dir = Path(os.environ.get("YODEL_DATA_DIR", "/data"))
    mem_dir = data_dir / "scout_memory"
    try:
        mem_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        mem_dir = Path("/tmp/yodel_scout_memory")
        mem_dir.mkdir(parents=True, exist_ok=True)
    return mem_dir


def load_mountain_knowledge(max_chars: int = 16000) -> str:
    """Load seeded mountain KBs (e.g. Mt. Rose) + persistent self-learned mountain notes."""
    chunks: list[str] = []
    for folder in (KNOWLEDGE_DIR, _scout_memory_dir()):
        if not folder.exists():
            continue
        for md in sorted(folder.glob("*.md")):
            try:
                content = md.read_text(encoding="utf-8", errors="ignore").strip()
                if content:
                    chunks.append(content)
            except OSError:
                continue
    combined = "\n\n---\n\n".join(chunks)
    return combined[:max_chars]


def save_mountain_note(topic_slug: str, note: str) -> Path:
    """Persist a self-learned mountain/resort note to durable DATA_DIR/scout_memory."""
    clean_slug = re.sub(r"[^a-z0-9_-]", "_", (topic_slug or "general").strip().lower()).strip("_") or "general"
    path = _scout_memory_dir() / f"{clean_slug}.md"
    ts = time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime())
    entry = f"\n- [{ts}] {note.strip()}\n"
    if not path.exists():
        path.write_text(f"# Learned Notes: {clean_slug.replace('_', ' ').title()}\n{entry}", encoding="utf-8")
    else:
        with path.open("a", encoding="utf-8") as f:
            f.write(entry)
    return path


def _call_openai_responses_with_search(system_prompt: str, user_prompt: str, enable_web_search: bool = True) -> Optional[str]:
    """Call OpenAI Responses API with optional built-in web_search_preview using OPENAI_API_KEY."""
    if _SCOUT_LLM_CALLER is not None:
        return _SCOUT_LLM_CALLER(system_prompt, user_prompt, enable_web_search)

    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("YODEL_BOT_LLM_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
    base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/")
    payload: dict[str, Any] = {
        "model": model,
        "instructions": system_prompt,
        "input": user_prompt,
        "max_output_tokens": 350,
    }
    if enable_web_search:
        payload["tools"] = [{"type": "web_search_preview"}]

    req = urllib.request.Request(
        f"{base_url}/responses",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "YodelBase/2.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        # Extract output_text or assistant message text blocks
        if isinstance(data.get("output_text"), str) and data["output_text"].strip():
            return data["output_text"].strip()
        for item in data.get("output") or []:
            if item.get("type") == "message":
                for c in item.get("content") or []:
                    if c.get("type") in ("output_text", "text") and c.get("text"):
                        return str(c["text"]).strip()
    except Exception as exc:
        print(f"[yodel-base] scout LLM error: {exc}", flush=True)
    return None


@dataclass
class BotDefinition:
    name: str
    display_name: str
    description: str
    icon: str = "🤖"
    color: str = "cyan"
    instructions: str = ""
    default_trigger: str = ChannelBotBinding.TRIGGER_DM_ONLY
    default_reply: str = ChannelBotBinding.REPLY_CAPTION_ONLY
    default_can_drop_pins: bool = False
    default_can_tx_channel: bool = False
    folder: str = ""
    raw_yaml: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "handle": f"@{self.name}",
            "displayName": self.display_name,
            "description": self.description,
            "icon": self.icon,
            "color": self.color,
            "defaultTriggerMode": self.default_trigger,
            "defaultReplyMode": self.default_reply,
            "defaultCanDropPins": self.default_can_drop_pins,
            "defaultCanTxChannel": self.default_can_tx_channel,
            "djangoErgoInstalled": is_django_ergo_installed(),
        }


def is_django_ergo_installed() -> bool:
    try:
        import django_ergo  # noqa: F401
        return True
    except ImportError:
        return False


def bots_feature_enabled() -> bool:
    raw = os.environ.get("YODEL_ENABLE_BOTS", "").strip().lower()
    if raw in ("1", "true", "yes", "on"):
        return True
    if raw in ("0", "false", "no", "off"):
        return False
    # Auto-enable when at least one ChannelBotBinding is active in DB.
    return ChannelBotBinding.objects.filter(enabled=True).exists()


def _parse_simple_yaml(text: str) -> dict:
    """Uses PyYAML when installed, with a tiny stdlib fallback for simple key: value bot.yaml files."""
    try:
        import yaml  # type: ignore
        parsed = yaml.safe_load(text)
        return parsed if isinstance(parsed, dict) else {}
    except ImportError:
        out: dict[str, Any] = {}
        current_section: Optional[str] = None
        for raw_line in text.splitlines():
            line = raw_line.split("#", 1)[0].rstrip()
            if not line.strip():
                continue
            indent = len(line) - len(line.lstrip(" "))
            stripped = line.strip()
            if indent == 0 and ":" in stripped:
                k, v = stripped.split(":", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if v == "":
                    out[k] = {}
                    current_section = k
                else:
                    out[k] = _coerce_scalar(v)
                    current_section = None
            elif indent > 0 and current_section and ":" in stripped and isinstance(out.get(current_section), dict):
                k, v = stripped.split(":", 1)
                out[current_section][k.strip()] = _coerce_scalar(v.strip().strip('"').strip("'"))
        return out


def _coerce_scalar(val: str) -> Any:
    low = val.lower()
    if low == "true":
        return True
    if low == "false":
        return False
    if val.isdigit():
        return int(val)
    return val


def _bot_search_dirs() -> list[Path]:
    dirs: list[Path] = []
    if DEFAULT_BOTS_DIR.is_dir():
        dirs.append(DEFAULT_BOTS_DIR)
    extra = os.environ.get("YODEL_BOTS_DIRS", "").strip()
    if extra:
        for chunk in extra.split(os.pathsep):
            p = Path(chunk.strip())
            if p.is_dir() and p not in dirs:
                dirs.append(p)
    return dirs


def discover_bots() -> dict[str, BotDefinition]:
    """Discovers django-ergo bot folders (`<dir>/<bot>/bot.yaml`)."""
    found: dict[str, BotDefinition] = {}
    for root in _bot_search_dirs():
        for child in sorted(root.iterdir()):
            if not child.is_dir():
                continue
            yaml_path = child / "bot.yaml"
            if not yaml_path.is_file():
                continue
            data = _parse_simple_yaml(yaml_path.read_text(encoding="utf-8"))
            name = str(data.get("name") or child.name).strip().lower()
            if not name:
                continue
            instr_name = str(data.get("instructions") or "agents.md")
            instr_path = child / instr_name
            instr_text = instr_path.read_text(encoding="utf-8") if instr_path.is_file() else ""
            perms = data.get("permissions") if isinstance(data.get("permissions"), dict) else {}
            display = str(data.get("display_name") or name.title())
            found[name] = BotDefinition(
                name=name,
                display_name=display,
                description=str(data.get("description") or f"Yodel {display} bot"),
                icon=str(data.get("icon") or "🤖"),
                color=str(data.get("color") or "cyan"),
                instructions=instr_text,
                default_trigger=str(perms.get("yodel_default_trigger") or ChannelBotBinding.TRIGGER_DM_ONLY),
                default_reply=str(perms.get("yodel_default_reply") or ChannelBotBinding.REPLY_CAPTION_ONLY),
                default_can_drop_pins=bool(perms.get("yodel_default_can_drop_pins", False)),
                default_can_tx_channel=bool(perms.get("yodel_default_can_tx_channel", False)),
                folder=str(child),
                raw_yaml=data,
            )
    return found


def haversine_m_and_bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> tuple[float, str]:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    dist = 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    brng = (math.degrees(math.atan2(y, x)) + 360.0) % 360.0
    idx = int((brng + 22.5) // 45) % 8
    return dist, _CARDINALS[idx]


def _format_distance(meters: float) -> str:
    if meters < 1000:
        return f"{int(round(meters))} m"
    return f"{meters / 1000.0:.1f} km"


def _fetch_open_meteo(lat: float, lon: float) -> dict:
    if _WEATHER_FETCHER is not None:
        return _WEATHER_FETCHER(lat, lon)
    url = (
        "https://api.open-meteo.com/v1/forecast?"
        + urllib.parse.urlencode(
            {
                "latitude": f"{lat:.4f}",
                "longitude": f"{lon:.4f}",
                "current": "temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code",
                "temperature_unit": "fahrenheit",
                "wind_speed_unit": "mph",
            }
        )
    )
    req = urllib.request.Request(url, headers={"User-Agent": "YodelScoutBot/1.0 (+https://yodelchat.com)"})
    with urllib.request.urlopen(req, timeout=6.0) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    cur = raw.get("current") or {}
    code = int(cur.get("weather_code", 0) or 0)
    deg = float(cur.get("wind_direction_10m", 0) or 0)
    wind_dir = _CARDINALS[int((deg + 22.5) // 45) % 8]
    return {
        "ok": True,
        "tempF": round(float(cur.get("temperature_2m", 0) or 0)),
        "windMph": round(float(cur.get("wind_speed_10m", 0) or 0)),
        "gustMph": round(float(cur.get("wind_gusts_10m", 0) or 0)),
        "windDir": wind_dir,
        "condition": _WMO_CODES.get(code, "conditions normal"),
        "lat": lat,
        "lon": lon,
    }


def _live_crew_peers(crew_slug: str) -> list[dict]:
    """Reads live in-memory peer beacons from the active yodel_base runtime if loaded."""
    try:
        import yodel_base  # type: ignore

        state = getattr(yodel_base, "RUNTIME", None)
        if state is None:
            return []
        crew_state = state.crews.get(crew_slug)
        if crew_state is None:
            return []
        now = time.time()
        peers = []
        for sid, p in list(getattr(crew_state, "peers", {}).items()):
            peers.append(
                {
                    "senderId": sid,
                    "callsign": getattr(p, "callsign", "CREW"),
                    "handle": getattr(p, "handle", "") or "",
                    "lat": getattr(p, "lat", None),
                    "lon": getattr(p, "lon", None),
                    "altM": getattr(p, "alt_m", 0) or 0,
                    "isIdle": bool(getattr(p, "is_idle", False)),
                    "ageSec": max(0, int(now - float(getattr(p, "last_seen", now)))),
                }
            )
        return peers
    except Exception:
        return []


class YodelChannelToolkit:
    """
    RBAC-enforced toolkit shared by django-ergo tools and the fast-path Yodel DM bot runner.
    """

    def __init__(self, actor_handle: str, actor_user=None, bot_name: str = "scout"):
        self.actor_handle = (actor_handle or "").strip().lower().lstrip("@")
        self.actor_user = actor_user
        self.bot_name = (bot_name or "scout").strip().lower()

    @classmethod
    def from_context(cls, ctx, bot_name: str = "scout") -> "YodelChannelToolkit":
        user = getattr(ctx, "user", None)
        handle = getattr(ctx, "actor_handle", None) or (getattr(user, "username", "") if user else "")
        return cls(actor_handle=handle, actor_user=user, bot_name=bot_name)

    def _actor_can_access_crew(self, crew: Crew) -> bool:
        if crew.is_public:
            return True
        if self.actor_user is not None:
            if getattr(self.actor_user, "is_superuser", False) or crew.owner_id == self.actor_user.id:
                return True
            if crew.members.filter(id=self.actor_user.id).exists():
                return True
        if self.actor_handle:
            if crew.owner and crew.owner.username.lower() == self.actor_handle:
                return True
            if CrewMembership.objects.filter(crew=crew, handle__iexact=self.actor_handle).exists():
                return True
        return False

    def accessible_bindings(self, crew_slug: Optional[str] = None) -> list[ChannelBotBinding]:
        qs = ChannelBotBinding.objects.select_related("crew", "crew__owner").filter(
            bot_name=self.bot_name, enabled=True
        )
        if crew_slug:
            qs = qs.filter(crew__slug=crew_slug.strip().lower())
        return [b for b in qs if self._actor_can_access_crew(b.crew)]

    def get_recent_transcripts(
        self,
        crew_slug: Optional[str] = None,
        minutes: int = 120,
        limit: int = 12,
    ) -> dict:
        bindings = self.accessible_bindings(crew_slug)
        if not bindings:
            return {"ok": False, "error": f"@{self.bot_name} is not enabled on any crew you belong to.", "messages": []}

        cutoff_ms = int((time.time() - max(1, minutes) * 60) * 1000)
        items: list[dict] = []
        detached_count = 0
        pin_count = 0
        crew_names: list[str] = []

        for b in bindings:
            crew_names.append(b.crew.name)
            qs = CrewMessageRecord.objects.filter(crew=b.crew, sent_at_ms__gte=cutoff_ms)
            allowed_rooms = list(b.allowed_rooms_json or [])
            if allowed_rooms:
                qs = qs.filter(room_id__in=allowed_rooms)
            for msg in qs.order_by("-sent_at_ms")[:limit]:
                if msg.is_detached:
                    detached_count += 1
                if msg.kind == CrewMessageRecord.KIND_PIN:
                    pin_count += 1
                items.append(msg.to_dict())

        items.sort(key=lambda m: m["sentAtMs"], reverse=True)
        return {
            "ok": True,
            "crews": crew_names,
            "minutes": minutes,
            "detachedCount": detached_count,
            "pinCount": pin_count,
            "messages": items[:limit],
        }

    def locate_teammate(
        self,
        query: str = "",
        crew_slug: Optional[str] = None,
        my_lat: Optional[float] = None,
        my_lon: Optional[float] = None,
    ) -> dict:
        bindings = self.accessible_bindings(crew_slug)
        if not bindings:
            return {"ok": False, "error": f"@{self.bot_name} has no active crew bindings you can access."}

        q = (query or "").strip().lower().lstrip("@")
        candidates: list[dict] = []
        seen: set[str] = set()

        for b in bindings:
            for p in _live_crew_peers(b.crew.slug):
                key = f"{b.crew.slug}:{p['callsign'].lower()}"
                if key in seen:
                    continue
                seen.add(key)
                candidates.append({**p, "crewName": b.crew.name, "source": "beacon"})

            # Also include latest GPS-tagged messages/pins per sender for offline/async fallback
            gps_msgs = (
                CrewMessageRecord.objects.filter(crew=b.crew, lat__isnull=False, lon__isnull=False)
                .order_by("-sent_at_ms")[:25]
            )
            now_ms = int(time.time() * 1000)
            for m in gps_msgs:
                who = (m.sender_handle or m.sender_callsign).lower()
                key = f"{b.crew.slug}:{who}"
                if key in seen:
                    continue
                seen.add(key)
                candidates.append(
                    {
                        "callsign": m.sender_callsign,
                        "handle": m.sender_handle,
                        "lat": m.lat,
                        "lon": m.lon,
                        "altM": 0,
                        "isIdle": False,
                        "ageSec": max(0, int((now_ms - m.sent_at_ms) / 1000)),
                        "crewName": b.crew.name,
                        "pinLabel": m.pin_label or None,
                        "source": "pin" if m.kind == CrewMessageRecord.KIND_PIN else "message",
                    }
                )

        # Resolve requester GPS from live beacons if not explicitly provided
        if my_lat is None or my_lon is None:
            for c in candidates:
                if (c.get("handle") or "").lower() == self.actor_handle or c["callsign"].lower() == self.actor_handle:
                    if c.get("lat") is not None and c.get("lon") is not None:
                        my_lat, my_lon = float(c["lat"]), float(c["lon"])
                        break

        matches = candidates
        if q:
            matches = [
                c
                for c in candidates
                if q in c["callsign"].lower()
                or q in (c.get("handle") or "").lower()
                or q in (c.get("pinLabel") or "").lower()
            ]

        enriched = []
        for c in matches:
            entry = dict(c)
            if my_lat is not None and my_lon is not None and c.get("lat") is not None and c.get("lon") is not None:
                dist_m, brng = haversine_m_and_bearing(my_lat, my_lon, float(c["lat"]), float(c["lon"]))
                entry["distanceM"] = round(dist_m)
                entry["distanceText"] = _format_distance(dist_m)
                entry["bearing"] = brng
            enriched.append(entry)

        return {"ok": True, "query": q, "matches": enriched, "totalTracked": len(candidates)}

    def get_weather(
        self,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
        crew_slug: Optional[str] = None,
    ) -> dict:
        if lat is None or lon is None:
            loc = self.locate_teammate(query="", crew_slug=crew_slug)
            for c in loc.get("matches", []):
                if c.get("lat") is not None and c.get("lon") is not None:
                    lat, lon = float(c["lat"]), float(c["lon"])
                    break
        if lat is None or lon is None:
            # Default Reno / Sierra Nevada fallback when no beacon GPS is present yet
            lat, lon = 39.5296, -119.8138
        try:
            return _fetch_open_meteo(lat, lon)
        except Exception as exc:
            return {"ok": False, "error": f"Weather service unavailable ({exc})"}

    def drop_rally_pin(
        self,
        crew_slug: Optional[str],
        label: str,
        lat: float,
        lon: float,
        room_id: int = 101,
    ) -> dict:
        bindings = self.accessible_bindings(crew_slug)
        if not bindings:
            return {"ok": False, "error": f"@{self.bot_name} is not enabled on that crew."}
        binding = bindings[0]
        if not binding.can_drop_pins:
            return {"ok": False, "error": f"@{self.bot_name} does not have pin-drop permission on {binding.crew.name}."}

        now_ms = int(time.time() * 1000)
        clean_label = (label or "Rally Point").strip()[:64] or "Rally Point"
        clip_id = (now_ms // 100) & 0xFFFF
        rec = CrewMessageRecord.objects.create(
            crew=binding.crew,
            room_id=room_id,
            sender_id=0xB071,
            clip_id=clip_id,
            sender_callsign=f"BOT:{self.bot_name.upper()}",
            sender_handle=self.bot_name,
            kind=CrewMessageRecord.KIND_PIN,
            transcript=f"Pin dropped by @{self.actor_handle}: {clean_label}",
            lat=float(lat),
            lon=float(lon),
            pin_label=clean_label,
            sent_at_ms=now_ms,
            synced_at_ms=now_ms,
            is_detached=False,
        )
        return {"ok": True, "crew": binding.crew.name, "pin": rec.to_dict()}


def make_yodel_toolkit(ctx):
    """django-ergo toolkit factory (`toolkits: ['yodel_django.bots_runtime:make_yodel_toolkit']`)."""
    return YodelChannelToolkit.from_context(ctx)


def _ergonaut_request(method: str, path: str, payload: Optional[dict] = None) -> dict:
    if _ERGONAUT_CALLER is not None:
        return _ERGONAUT_CALLER(method, path, payload)
    base_url = os.environ.get("ERGONAUT_URL", "").strip().rstrip("/")
    api_key = os.environ.get("ERGONAUT_API_KEY", "").strip()
    if not base_url or not api_key:
        return {
            "ok": False,
            "error": "Ergonaut bridge not configured on this server (set ERGONAUT_URL and ERGONAUT_API_KEY).",
        }
    url = f"{base_url}{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Accept": "application/json",
        "User-Agent": "YodelErgoBridge/1.0",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            body = resp.read().decode("utf-8") or "{}"
            return {"ok": True, "data": json.loads(body)}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:200]
        return {"ok": False, "error": f"Ergonaut HTTP {exc.code}: {detail}"}
    except Exception as exc:
        return {"ok": False, "error": f"Ergonaut unreachable: {exc}"}


def list_ergonaut_bots() -> dict:
    res = _ergonaut_request("GET", "/api/v1/bots")
    if not res.get("ok"):
        return res
    raw = res.get("data")
    bots = raw.get("bots", raw) if isinstance(raw, dict) else raw
    if not isinstance(bots, list):
        bots = []
    return {
        "ok": True,
        "bots": [
            {
                "name": str(b.get("name") or b.get("slug") or ""),
                "description": str(b.get("description") or "")[:120],
            }
            for b in bots
            if isinstance(b, dict)
        ],
    }


def ask_ergonaut_server(bot_name: str, message: str) -> dict:
    clean_bot = re.sub(r"[^a-z0-9_-]", "", (bot_name or "").strip().lower())
    if not clean_bot:
        return {"ok": False, "error": "Specify an Ergonaut bot name, e.g. 'ask boundcorp check status'."}
    res = _ergonaut_request(
        "POST",
        f"/api/v1/bots/{clean_bot}/threads",
        {"message": message.strip(), "title": f"Yodel Voice DM ({clean_bot})"},
    )
    if not res.get("ok"):
        return res
    data = res.get("data") or {}
    reply = (
        data.get("reply")
        or data.get("assistant_message")
        or data.get("message")
        or f"Sent to Ergonaut @{clean_bot} (thread {data.get('id') or data.get('thread_id') or 'started'})."
    )
    return {"ok": True, "bot": clean_bot, "reply": str(reply)[:800], "raw": data}


def _handle_scout_message(
    tk: YodelChannelToolkit,
    text: str,
    crew_slug: Optional[str],
    lat: Optional[float],
    lon: Optional[float],
) -> str:
    low = text.strip().lower()

    # 1. Catch-up / summary
    if any(k in low for k in ("miss", "catch up", "catch-up", "catchup", "summary", "recap", "recent")):
        res = tk.get_recent_transcripts(crew_slug=crew_slug, minutes=180, limit=8)
        if not res.get("ok"):
            return res.get("error", "No active crew bindings for @scout.")
        msgs = res.get("messages") or []
        if not msgs:
            crews_str = ", ".join(res.get("crews") or ["your crew"])
            return f"All quiet on {crews_str} over the last 3 hours — zero missed clips or pins."
        lines = []
        for m in msgs[:4]:
            who = m.get("senderCallsign") or "CREW"
            tag = " [DETACHED]" if m.get("isDetached") else ""
            if m.get("kind") == CrewMessageRecord.KIND_PIN:
                lines.append(f"{who} dropped pin '{m.get('pinLabel') or 'Pin'}'{tag}")
            else:
                snippet = (m.get("transcript") or "(voice clip)").strip()[:90]
                lines.append(f"{who}: \"{snippet}\"{tag}")
        det_note = f" ({res['detachedCount']} detached netsplit)" if res.get("detachedCount") else ""
        return f"Catch-up ({len(msgs)} updates{det_note}): " + " · ".join(lines)

    # 2. Drop Rally Pin
    pin_match = re.search(r"\b(?:drop|set|place)\s+(?:a\s+)?(?:rally\s+|hazard\s+|staging\s+)?pin(?:\s+(?:called|named|for|at)\s+)?(.*)", text, re.I)
    if pin_match:
        label = (pin_match.group(1) or "").strip(" .!?") or (
            "Hazard" if "hazard" in low else "Staging" if "staging" in low else "Rally Point"
        )
        pin_lat, pin_lon = lat, lon
        if pin_lat is None or pin_lon is None:
            loc = tk.locate_teammate(query=tk.actor_handle, crew_slug=crew_slug)
            if loc.get("matches"):
                pin_lat = loc["matches"][0].get("lat")
                pin_lon = loc["matches"][0].get("lon")
        if pin_lat is None or pin_lon is None:
            return "Share your GPS beacon (or include coordinates) so I know where to drop that Rally Pin."
        res = tk.drop_rally_pin(crew_slug=crew_slug, label=label, lat=float(pin_lat), lon=float(pin_lon))
        if not res.get("ok"):
            return res.get("error", "Could not drop pin.")
        return f"Dropped '{label}' Rally Pin on {res['crew']} ({pin_lat:.4f}, {pin_lon:.4f})."

    # 3. Weather / Wind
    if any(k in low for k in ("weather", "wind", "temp", "forecast", "snow", "rain")):
        w = tk.get_weather(lat=lat, lon=lon, crew_slug=crew_slug)
        if not w.get("ok"):
            return w.get("error", "Weather lookup failed.")
        return (
            f"Current conditions ({w['lat']:.2f}, {w['lon']:.2f}): "
            f"{w['tempF']}°F, {w['condition']}, wind {w['windMph']} mph {w['windDir']} (gusts {w['gustMph']} mph)."
        )

    # 4. Where is <teammate> / Roster GPS
    where_match = re.search(r"\b(?:where(?:'s| is)?|locate|find)\s+@?([a-z0-9._-]+)", low)
    if where_match or any(k in low for k in ("roster", "whos online", "who's online", "beacons", "everyone")):
        target = where_match.group(1) if where_match else ""
        if target in ("everyone", "all", "crew", "the"):
            target = ""
        loc = tk.locate_teammate(query=target, crew_slug=crew_slug, my_lat=lat, my_lon=lon)
        if not loc.get("ok"):
            return loc.get("error", "No crew access.")
        matches = loc.get("matches") or []
        if not matches:
            if target:
                return f"No live GPS beacon or recent pin found for '{target}'."
            return "No crew GPS beacons reported yet."
        parts = []
        for m in matches[:4]:
            status = " (Idle)" if m.get("isIdle") else ""
            if m.get("distanceText"):
                pos = f"{m['distanceText']} {m['bearing']}"
            elif m.get("lat") is not None:
                pos = f"{m['lat']:.4f}, {m['lon']:.4f}"
            else:
                pos = "no GPS"
            age = m.get("ageSec", 0)
            age_txt = f"{age}s ago" if age < 120 else f"{age // 60}m ago"
            parts.append(f"{m['callsign']}{status}: {pos} ({age_txt})")
        return " · ".join(parts)

    # 5. Self-learning memory & Full LLM + Web Search + Mountain Knowledge Base (e.g. Mt. Rose)
    remember_match = re.match(r"^(?:remember|save note|note|learn about)\s+(.+)$", text.strip(), re.I)
    kb_text = load_mountain_knowledge()
    crew_ctx_parts = []
    if lat is not None and lon is not None:
        crew_ctx_parts.append(f"User GPS: {lat:.5f}, {lon:.5f}")
    if crew_slug:
        crew_ctx_parts.append(f"Active crew: {crew_slug}")

    sys_prompt = (
        "You are @scout, a concise, radio-friendly mountain & crew assistant inside Yodel Voice Mesh Radio. "
        "Keep answers clear, practical, and under 600 characters unless the user asks for details. "
        "Use the Mountain Knowledge Base below for exact lift/run names, trail intersections, lodges, and schedules. "
        "Use web search whenever the user asks for live snow reports, lift status, current events, or mountains not yet in the KB.\n\n"
        + ("\n".join(crew_ctx_parts) + "\n\n" if crew_ctx_parts else "")
        + (f"=== MOUNTAIN KNOWLEDGE BASE ===\n{kb_text}" if kb_text else "")
    )

    if remember_match:
        subject = remember_match.group(1).strip()
        if low.startswith("learn about"):
            llm_summary = _call_openai_responses_with_search(
                sys_prompt,
                f"Research '{subject}' (lifts, key runs & intersections, lodges/cafeterias, hours) and summarize concisely in bullet points.",
                enable_web_search=True,
            )
            if llm_summary:
                save_mountain_note(subject[:32], llm_summary)
                return f"Learned & saved to mountain memory:\n{llm_summary[:900]}"
            return "Web search requires OPENAI_API_KEY on this server to auto-learn new mountains."
        save_mountain_note("mt_rose_ski_tahoe" if "rose" in low else "field_notes", subject)
        return f"Saved to mountain memory: \"{subject[:180]}\""

    llm_reply = _call_openai_responses_with_search(sys_prompt, text.strip(), enable_web_search=True)
    if llm_reply:
        return llm_reply[:1200]

    # 6. Offline keyword search fallback over local Mountain KB (zero API key needed)
    if kb_text and len(low) >= 4:
        tokens = [t for t in re.findall(r"[a-z0-9']+", low) if len(t) >= 3 and t not in ("the", "and", "how", "what", "where", "does", "meet", "with", "from", "runs", "open")]
        if tokens:
            scored = []
            for line in kb_text.splitlines():
                ll = line.lower()
                hits = sum(1 for t in tokens if t in ll)
                if hits > 0 and line.strip().startswith("-"):
                    scored.append((hits, line.strip()))
            scored.sort(key=lambda x: x[0], reverse=True)
            if scored:
                return "Mountain KB:\n" + "\n".join(s[1] for s in scored[:4])

    # 7. Concise radio help
    return (
        "Scout ready (DM-first). Ask me: 'what did I miss?', 'where is <name>?', "
        "'weather', 'drop a Hazard pin', or ask about Mt. Rose runs, lifts & lodges."
    )


def _handle_ergo_message(tk: YodelChannelToolkit, text: str) -> str:
    # Restrict @ergo strictly to local server staff/owner or members of a crew with an active @ergo binding
    u = tk.actor_user
    is_admin = bool(u is not None and u.is_active and (u.is_superuser or u.is_staff))
    if not is_admin:
        bindings = tk.accessible_bindings()
        if not bindings:
            return "Access denied: @ergo requires server admin privileges or an active crew @ergo bot binding."

    clean = text.strip()
    low = clean.lower()
    if low in ("bots", "list bots", "list", "whoami", "help"):
        if low == "help":
            return "Ergo bridge ready. Say 'list bots' or 'ask <bot> <message>' (e.g. 'ask boundcorp status')."
        res = list_ergonaut_bots()
        if not res.get("ok"):
            return res.get("error", "Ergonaut unavailable.")
        bots = res.get("bots") or []
        if not bots:
            return "Connected to Ergonaut, but no bots were returned."
        summary = ", ".join(f"@{b['name']}" for b in bots[:8])
        return f"Ergonaut bots available: {summary}. Say 'ask <bot> <request>'."

    m = re.match(r"^(?:ask|tell|msg|ping)\s+@?([a-z0-9_-]+)\s+(.+)$", clean, re.I)
    if not m:
        m = re.match(r"^@?([a-z0-9_-]+)\s*:\s*(.+)$", clean, re.I)
    if m:
        bot_name, prompt = m.group(1), m.group(2)
        res = ask_ergonaut_server(bot_name=bot_name, message=prompt)
        if not res.get("ok"):
            return res.get("error", "Ergonaut call failed.")
        return f"[Ergo/{res['bot']}] {res['reply']}"

    default_bot = os.environ.get("ERGONAUT_DEFAULT_BOT", "boundcorp").strip().lower()
    res = ask_ergonaut_server(bot_name=default_bot, message=clean)
    if not res.get("ok"):
        return res.get("error", "Ergonaut call failed.")
    return f"[Ergo/{res['bot']}] {res['reply']}"


def maybe_reply_to_bot_dm(
    *,
    peer_handle: str,
    sender_handle: str,
    sender_user=None,
    text: str,
    crew_slug: Optional[str] = None,
    lat: Optional[float] = None,
    lon: Optional[float] = None,
) -> Optional[DirectMessage]:
    """
    If `peer_handle` matches a discovered django-ergo bot and bots are enabled on this server,
    runs the DM-first bot handler and persists its concise radio reply in the same 1:1 DM thread.
    """
    bot_name = (peer_handle or "").strip().lower().lstrip("@")
    if not bot_name or not bots_feature_enabled():
        return None
    bots = discover_bots()
    bot_def = bots.get(bot_name)
    if bot_def is None:
        return None

    tk = YodelChannelToolkit(actor_handle=sender_handle, actor_user=sender_user, bot_name=bot_name)
    if bot_name == "scout":
        reply_text = _handle_scout_message(tk, text=text, crew_slug=crew_slug, lat=lat, lon=lon)
    elif bot_name == "ergo":
        reply_text = _handle_ergo_message(tk, text=text)
    else:
        reply_text = f"{bot_def.display_name} ({bot_def.description}) received: {text[:120]}"

    now_ms = int(time.time() * 1000)
    thread_key = DirectMessage.make_thread_key(sender_handle, bot_name)
    return DirectMessage.objects.create(
        thread_key=thread_key,
        sender_handle=bot_name,
        recipient_handle=sender_handle.strip().lower().lstrip("@"),
        sender_callsign=f"{bot_def.icon} {bot_def.display_name}",
        kind=DirectMessage.KIND_TEXT,
        body=reply_text[:2000],
        sent_at_ms=now_ms,
        synced_at_ms=now_ms,
        is_detached=False,
    )
