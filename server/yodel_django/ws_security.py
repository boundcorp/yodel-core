"""Security & input-validation guards for Yodel Base ASGI WebSockets."""

from __future__ import annotations

import base64
import binascii
import json
from typing import Iterable, Optional, Sequence, Tuple
from urllib.parse import parse_qs, urlparse

MIN_RAW_WS_PACKET_BYTES = 24
MAX_RAW_WS_PACKET_BYTES = 4096
MAX_PHOTO_RAW_BYTES = 512 * 1024
# Base64 expands 3 bytes -> 4 chars (+ optional padding/whitespace margin)
MAX_PHOTO_BASE64_CHARS = 720_000

VALID_WIRE_VERSIONS = (2, 3)
VALID_PACKET_TYPES = range(1, 11)  # 1..10 (CLIP_FRAME..SYNC_REQUEST)
_HEX_CHARS = frozenset("0123456789abcdef")


def is_valid_topic(topic: str) -> bool:
    """Topics must be 16..64 lowercase hex characters (HMAC-SHA256 crew topic)."""
    return 16 <= len(topic) <= 64 and all(c in _HEX_CHARS for c in topic)


def is_valid_raw_ws_packet(raw: Optional[bytes]) -> bool:
    """Guard `/ws` against oversized amplification frames and non-Yodel garbage."""
    if not raw or not isinstance(raw, (bytes, bytearray)):
        return False
    n = len(raw)
    if n < MIN_RAW_WS_PACKET_BYTES or n > MAX_RAW_WS_PACKET_BYTES:
        return False
    b0 = raw[0]
    version = (b0 >> 4) & 0x0F
    ptype = b0 & 0x0F
    return version in VALID_WIRE_VERSIONS and ptype in VALID_PACKET_TYPES


def _normalize_origin(origin: str) -> Optional[str]:
    try:
        parsed = urlparse(origin.strip())
    except Exception:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def is_allowed_console_origin(
    headers: Sequence[Tuple[bytes, bytes]],
    trusted_origins: Iterable[str] = (),
) -> bool:
    """Cross-Site WebSocket Hijacking (CSWSH) defense for cookie-authenticated `/console-ws`.

    Allows:
    - Requests without an `Origin` header (non-browser clients).
    - Requests whose `Origin` matches an entry in `trusted_origins` (case-insensitive).
    - Requests whose `Origin` host:port matches the request's `Host` or `X-Forwarded-Host`.
    """
    origin_raw = ""
    hosts = set()
    for k, v in headers:
        kl = k.lower()
        if kl == b"origin":
            origin_raw = v.decode("latin1").strip()
        elif kl in (b"host", b"x-forwarded-host"):
            for part in v.decode("latin1").split(","):
                h = part.strip().lower()
                if h:
                    hosts.add(h)

    if not origin_raw:
        return True

    norm = _normalize_origin(origin_raw)
    if not norm:
        return False

    trusted_norm = {n for o in trusted_origins if (n := _normalize_origin(o))}
    if norm in trusted_norm:
        return True

    origin_host = urlparse(norm).netloc.lower()
    return origin_host in hosts


def safe_parse_console_json(text: str) -> Optional[dict]:
    """Parse a JSON object from `/console-ws`; return None on malformed or non-object payloads."""
    if not text or len(text) > MAX_PHOTO_BASE64_CHARS + 16_384:
        return None
    try:
        obj = json.loads(text)
    except (ValueError, TypeError):
        return None
    return obj if isinstance(obj, dict) else None


def safe_decode_photo_base64(b64: str) -> Optional[bytes]:
    """Enforce pre-decode size cap before base64 decoding progressive photo uploads."""
    if not b64 or not isinstance(b64, str) or len(b64) > MAX_PHOTO_BASE64_CHARS:
        return None
    try:
        raw = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        return None
    if not (0 < len(raw) <= MAX_PHOTO_RAW_BYTES):
        return None
    return raw


def extract_ws_bearer_token(
    headers: Sequence[Tuple[bytes, bytes]],
    query_string: bytes = b"",
) -> Optional[str]:
    """Extract an Ed25519/Auth v2 Bearer token from `Authorization: Bearer ...` or `?token=...`."""
    for k, v in headers:
        if k.lower() == b"authorization":
            val = v.decode("latin1").strip()
            if val.lower().startswith("bearer "):
                tok = val[7:].strip()
                if tok:
                    return tok
    if query_string:
        qs = parse_qs(query_string.decode("utf-8", errors="ignore"))
        tok = (qs.get("token", [""])[0] or "").strip()
        if tok:
            return tok
    return None


def authorize_raw_ws(
    auth_mode: str,
    cookie_user_active: bool,
    bearer_verified: bool,
    bound_user_active: bool,
) -> bool:
    """
    Auth v2 policy for `/ws?topic=<hex>`:
    - OPEN_KEYPAIR: open blind relay (packet bounds & wire header still enforced).
    - LOCAL_ACCOUNTS: requires an active local Django user (via cookie OR bound Ed25519 Bearer token).
    - CLOUD_FEDERATED: requires an active local Django user OR a verified Bearer token (bound user must not be disabled).
    """
    mode = (auth_mode or "OPEN_KEYPAIR").upper()
    if mode == "OPEN_KEYPAIR":
        return True
    if cookie_user_active:
        return True
    if mode == "LOCAL_ACCOUNTS":
        return bearer_verified and bound_user_active
    if mode == "CLOUD_FEDERATED":
        return bearer_verified and bound_user_active
    return False


def authorize_console_ws(
    require_browser_auth: bool,
    auth_mode: str,
    cookie_user_active: bool,
    bearer_verified: bool,
    bound_user_active: bool,
) -> bool:
    """
    Auth v2 dual-auth policy for `/console-ws`:
    Accepts BOTH active Django session cookies AND verified QR-paired Ed25519 Bearer tokens.
    In LOCAL_ACCOUNTS mode, Bearer tokens must also map to an active bound Django user.
    """
    if not require_browser_auth and (auth_mode or "OPEN_KEYPAIR").upper() == "OPEN_KEYPAIR":
        return True
    if cookie_user_active:
        return True
    if not bearer_verified:
        return False
    if (auth_mode or "OPEN_KEYPAIR").upper() == "LOCAL_ACCOUNTS":
        return bound_user_active
    return bound_user_active

