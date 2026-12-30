"""
Yodel Auth & Identity v3 Cryptographic Primitives (Server Core).

Implements byte-for-byte compatible primitives matching `boundcorp/yodel` Kotlin `IdentityManager.kt`:
- 134-byte `DeviceCert`: [32B userPubKey][32B devicePubKey][2B deviceId][4B issuedAtSec][64B rootSig]
- X25519 + HMAC-SHA256 + AES-256-GCM sealed-box (`yodel-v3-x25519-box`)
- Persistent server/bot Ed25519 + X25519 identity (`🤖 Yodel Base · STT`, blind by default)
- Canonical Owner-signed Crew Roster verification (MLS-lite `keyEpoch` + explicit `BOT_STT` membership)
- Short-lived HMAC-SHA256 Bearer session tokens for passwordless Ed25519 clients
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import struct
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.asymmetric.x25519 import (
    X25519PrivateKey,
    X25519PublicKey,
)
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

DEVICE_CERT_BYTES = 134


def short_fingerprint(pub_bytes: bytes) -> str:
    digest = hashlib.sha256(pub_bytes).digest()
    return f"{digest[0]:02X}{digest[1]:02X}"


def verify_ed25519(pub_bytes: bytes, message: bytes, sig_bytes: bytes) -> bool:
    if len(pub_bytes) != 32 or len(sig_bytes) != 64:
        return False
    try:
        Ed25519PublicKey.from_public_bytes(pub_bytes).verify(sig_bytes, message)
        return True
    except (InvalidSignature, ValueError):
        return False


@dataclass(frozen=True)
class DeviceCert:
    user_pub: bytes
    device_pub: bytes
    device_id: int
    issued_at_sec: int
    root_sig: bytes

    def body_bytes(self) -> bytes:
        return (
            self.user_pub
            + self.device_pub
            + struct.pack(">HI", self.device_id & 0xFFFF, self.issued_at_sec & 0xFFFFFFFF)
        )

    def to_bytes(self) -> bytes:
        return self.body_bytes() + self.root_sig

    def verify(self) -> bool:
        if len(self.user_pub) != 32 or len(self.device_pub) != 32 or len(self.root_sig) != 64:
            return False
        return verify_ed25519(self.user_pub, self.body_bytes(), self.root_sig)

    @property
    def user_pub_hex(self) -> str:
        return self.user_pub.hex()

    @property
    def device_pub_hex(self) -> str:
        return self.device_pub.hex()

    @classmethod
    def from_bytes(cls, raw: bytes) -> Optional["DeviceCert"]:
        if len(raw) != DEVICE_CERT_BYTES:
            return None
        user_pub = raw[0:32]
        device_pub = raw[32:64]
        device_id, issued_at = struct.unpack(">HI", raw[64:70])
        root_sig = raw[70:134]
        return cls(user_pub, device_pub, device_id, issued_at, root_sig)

    @classmethod
    def issue(
        cls,
        user_priv: Ed25519PrivateKey,
        device_pub: bytes,
        device_id: int,
        issued_at_sec: Optional[int] = None,
    ) -> "DeviceCert":
        user_pub = user_priv.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )
        ts = int(time.time()) if issued_at_sec is None else int(issued_at_sec)
        unsigned = cls(user_pub, device_pub, device_id & 0xFFFF, ts & 0xFFFFFFFF, b"\x00" * 64)
        sig = user_priv.sign(unsigned.body_bytes())
        return cls(user_pub, device_pub, unsigned.device_id, unsigned.issued_at_sec, sig)


def _hkdf_box_key(shared: bytes, eph_pub: bytes, rec_pub: bytes) -> bytes:
    return hmac.new(b"yodel-v3-x25519-box", shared + eph_pub + rec_pub, hashlib.sha256).digest()


def seal_x25519_box(recipient_pub_32: bytes, plaintext: bytes) -> bytes:
    """Matches Kotlin `IdentityManager.sealX25519Box` byte-for-byte."""
    if len(recipient_pub_32) != 32:
        raise ValueError("Recipient X25519 public key must be 32 bytes")
    eph_priv = X25519PrivateKey.generate()
    eph_pub = eph_priv.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    shared = eph_priv.exchange(X25519PublicKey.from_public_bytes(recipient_pub_32))
    aes_key = _hkdf_box_key(shared, eph_pub, recipient_pub_32)
    iv = os.urandom(12)
    ct = AESGCM(aes_key).encrypt(iv, plaintext, eph_pub)
    return eph_pub + iv + ct


def open_x25519_sealed_box(recipient_priv: X25519PrivateKey, sealed: bytes) -> Optional[bytes]:
    if len(sealed) < 32 + 12 + 16:
        return None
    eph_pub = sealed[0:32]
    iv = sealed[32:44]
    ct = sealed[44:]
    rec_pub = recipient_priv.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    try:
        shared = recipient_priv.exchange(X25519PublicKey.from_public_bytes(eph_pub))
        aes_key = _hkdf_box_key(shared, eph_pub, rec_pub)
        return AESGCM(aes_key).decrypt(iv, ct, eph_pub)
    except Exception:
        return None


def canonical_roster_bytes(roster: dict[str, Any]) -> bytes:
    """Deterministic canonical JSON encoding for Owner-signed Crew Rosters."""
    normalized = {
        "crewSlug": str(roster.get("crewSlug", "")).strip().lower(),
        "keyEpoch": int(roster.get("keyEpoch", 1)),
        "ownerPubHex": str(roster.get("ownerPubHex", "")).strip().lower(),
        "members": sorted(
            [
                {
                    "userPubHex": str(m.get("userPubHex", "")).strip().lower(),
                    "callsign": str(m.get("callsign", "")).strip()[:32],
                    "role": str(m.get("role", "MEMBER")).strip().upper(),
                }
                for m in (roster.get("members") or [])
            ],
            key=lambda x: (x["userPubHex"], x["role"]),
        ),
        "revoked": sorted(
            [str(r).strip().lower() for r in (roster.get("revoked") or []) if str(r).strip()]
        ),
    }
    return json.dumps(normalized, sort_keys=True, separators=(",", ":")).encode("utf-8")


def verify_signed_roster(roster: dict[str, Any], owner_sig_hex: str) -> bool:
    owner_hex = str(roster.get("ownerPubHex", "")).strip().lower()
    if len(owner_hex) != 64 or len(owner_sig_hex.strip()) != 128:
        return False
    try:
        owner_pub = bytes.fromhex(owner_hex)
        sig = bytes.fromhex(owner_sig_hex.strip())
    except ValueError:
        return False
    return verify_ed25519(owner_pub, canonical_roster_bytes(roster), sig)


def is_bot_invited_in_roster(roster: dict[str, Any], bot_ed25519_pub_hex: str) -> bool:
    """Returns True ONLY if the server bot is explicitly listed as BOT_STT and not revoked."""
    target = bot_ed25519_pub_hex.strip().lower()
    revoked = {str(r).strip().lower() for r in (roster.get("revoked") or [])}
    if target in revoked:
        return False
    for m in roster.get("members") or []:
        if (
            str(m.get("userPubHex", "")).strip().lower() == target
            and str(m.get("role", "")).strip().upper() == "BOT_STT"
        ):
            return True
    return False


class ServerBotIdentity:
    """Persistent Ed25519 + X25519 keypair representing this Yodel Base server as an optional Crew Member."""

    def __init__(self, data_dir: Path):
        self.path = Path(data_dir) / "yodel_bot_identity.json"
        self.ed_priv, self.x_priv = self._load_or_create()
        self.ed_pub = self.ed_priv.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )
        self.x_pub = self.x_priv.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )

    @property
    def ed25519_pub_hex(self) -> str:
        return self.ed_pub.hex()

    @property
    def x25519_pub_hex(self) -> str:
        return self.x_pub.hex()

    @property
    def fingerprint(self) -> str:
        return short_fingerprint(self.ed_pub)

    def public_dict(self, server_name: str = "Yodel Base") -> dict[str, Any]:
        return {
            "label": f"🤖 {server_name} · STT",
            "role": "BOT_STT",
            "ed25519PubHex": self.ed25519_pub_hex,
            "x25519PubHex": self.x25519_pub_hex,
            "fingerprint": self.fingerprint,
            "blindByDefault": True,
        }

    def open_sealed_crew_key(self, sealed_b64: str) -> Optional[bytes]:
        try:
            raw = base64.b64decode(sealed_b64)
        except Exception:
            return None
        return open_x25519_sealed_box(self.x_priv, raw)

    def issue_console_device_cert(self, device_id: int) -> bytes:
        """Issue a canonical 134-byte Wire v3 DeviceCert signed by this server's persistent Ed25519 key."""
        cert = DeviceCert.issue(
            user_priv=self.ed_priv,
            device_pub=self.ed_pub,
            device_id=device_id & 0xFFFF,
        )
        return cert.to_bytes()

    def _load_or_create(self) -> tuple[Ed25519PrivateKey, X25519PrivateKey]:
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text())
                ed_priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(data["edPrivHex"]))
                x_priv = X25519PrivateKey.from_private_bytes(bytes.fromhex(data["xPrivHex"]))
                return ed_priv, x_priv
            except Exception:
                pass
        ed_priv = Ed25519PrivateKey.generate()
        x_priv = X25519PrivateKey.generate()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "v": 1,
            "edPrivHex": ed_priv.private_bytes(
                serialization.Encoding.Raw,
                serialization.PrivateFormat.Raw,
                serialization.NoEncryption(),
            ).hex(),
            "xPrivHex": x_priv.private_bytes(
                serialization.Encoding.Raw,
                serialization.PrivateFormat.Raw,
                serialization.NoEncryption(),
            ).hex(),
        }
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, indent=2))
        os.chmod(tmp, 0o600)
        tmp.replace(self.path)
        return ed_priv, x_priv


def _b64u_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64u_decode(text: str) -> bytes:
    pad = "=" * ((4 - (len(text) % 4)) % 4)
    return base64.urlsafe_b64decode((text + pad).encode("ascii"))


def issue_session_token(
    secret_key: str,
    user_pub_hex: str,
    device_pub_hex: str,
    device_id: int,
    handle: Optional[str] = None,
    ttl_sec: int = 86400,
) -> str:
    payload = {
        "v": 3,
        "sub": user_pub_hex.lower(),
        "dev": device_pub_hex.lower(),
        "did": int(device_id) & 0xFFFF,
        "hdl": handle or "",
        "exp": int(time.time()) + int(ttl_sec),
        "jti": secrets.token_hex(8),
    }
    body = _b64u_encode(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8"))
    sig = _b64u_encode(
        hmac.new(secret_key.encode("utf-8"), f"yodel-v3-tok:{body}".encode("utf-8"), hashlib.sha256).digest()
    )
    return f"{body}.{sig}"


def verify_session_token(secret_key: str, token: str) -> Optional[dict[str, Any]]:
    if not token or "." not in token:
        return None
    parts = token.split(".", 1)
    if len(parts) != 2:
        return None
    body, sig = parts
    expected = _b64u_encode(
        hmac.new(secret_key.encode("utf-8"), f"yodel-v3-tok:{body}".encode("utf-8"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(_b64u_decode(body).decode("utf-8"))
    except Exception:
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    return payload
