#!/usr/bin/env python3
"""
Yodel Base ASGI Application — Unified Django Auth + Zero-Knowledge WebSocket Broker & Console.

- HTTP (`/`, `/login/`, `/logout/`, `/admin/`, `/api/*`, `/healthz`):
  Served by Django with full SessionMiddleware, AuthenticationMiddleware, CSRF, ORM, and TOML config sync.
- WebSocket `/ws?topic=<hex>`:
  Zero-knowledge binary Yodel v2 packet broker for mobile clients.
- WebSocket `/console-ws`:
  Authenticated browser Walkie-Talkie Console (verifies Django `sessionid` cookie before accepting!)
  with real libopus 8k + offline faster-whisper small.en STT.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import struct
import time
import urllib.parse
import zlib
from http.cookies import SimpleCookie
from typing import Optional

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "yodel_django.settings")

import django

django.setup()

from asgiref.sync import sync_to_async
from django.conf import settings as django_settings
from django.contrib.auth import get_user_model
from django.contrib.sessions.backends.db import SessionStore
from django.core.asgi import get_asgi_application
from django.core.management import call_command
from django.db import close_old_connections
from django.http import parse_cookie

from yodel_django.background_stt import BACKGROUND_STT
from yodel_django.config_loader import sync_toml_to_db
from yodel_django.crew_archive import ONLINE_CREW_ARCHIVE
from yodel_django.identity_v3 import verify_session_token
from yodel_django.models import Crew, CrewMembership, IdentityHandle, ServerConfig
from yodel_django.rf_gateway import RF_GATEWAY, SWARM_NACK_CACHE
from yodel_django.views import _get_bot_identity
from yodel_django.ws_security import (
    authorize_console_ws,
    authorize_raw_ws,
    extract_ws_bearer_token,
    is_allowed_console_origin,
    is_valid_raw_ws_packet,
    is_valid_topic,
    safe_decode_photo_base64,
    safe_parse_console_json,
)

# Ensure DB schema + yodel-base.toml config reconciliation run cleanly at boot
call_command("migrate", verbosity=0)
SERVER_CFG = sync_toml_to_db()
os.environ["YODEL_SERVER_NAME"] = SERVER_CFG.name
os.environ["YODEL_STT_MODEL"] = SERVER_CFG.stt_model

import yodel_base  # noqa: E402

yodel_base.SERVER_NAME = SERVER_CFG.name
yodel_base.STT.model_name = SERVER_CFG.stt_model
yodel_base.STT.preload()

BACKGROUND_STT.configure_runtime(
    new_decoder=yodel_base.OPUS.new_decoder,
    decode_60ms=yodel_base.OPUS.decode_60ms,
    destroy_decoder=yodel_base.OPUS.destroy_decoder,
    transcribe_pcm48k=yodel_base.STT.transcribe_pcm48k,
    broadcast_wire=lambda topic, wire: yodel_base.BROKER.broadcast_wire(topic, wire),
)
_online_stt_env = os.environ.get("YODEL_ONLINE_CREW_STT", "").strip().lower()
_enable_online_stt = (
    _online_stt_env in ("1", "true", "yes", "on")
    if _online_stt_env
    else yodel_base.STT.fast_api_enabled
)
if yodel_base.STT.fast_api_enabled:
    BACKGROUND_STT.grace_sec = 0.0
yodel_base.BROKER.add_wire_observer(BACKGROUND_STT.on_wire_packet)
_bg_synced = BACKGROUND_STT.sync_from_django_db(_get_bot_identity(), include_hosted_online=_enable_online_stt)
print(
    f"[yodel-base] background STT ready ({_bg_synced} crew(s), mode={'api:' + yodel_base.STT.api_model if yodel_base.STT.fast_api_enabled else 'local:' + yodel_base.STT.model_name}, grace={BACKGROUND_STT.grace_sec}s)",
    flush=True,
)

_archived_crews = ONLINE_CREW_ARCHIVE.sync_from_db()
yodel_base.BROKER.add_wire_observer(ONLINE_CREW_ARCHIVE.on_wire_packet)
print(f"[yodel-base] persistent history archiver ready ({_archived_crews} hosted online crew(s))", flush=True)

SWARM_NACK_CACHE.configure_broadcast(
    lambda topic, wire: yodel_base.BROKER.broadcast_wire(topic, wire, source="swarm_cache")
)
yodel_base.BROKER.add_wire_observer(SWARM_NACK_CACHE.on_wire_packet)

_serial_port = os.environ.get("YODEL_SERIAL_PORT", "").strip()
_serial_baud = int(os.environ.get("YODEL_SERIAL_BAUD", "115200") or "115200")
_serial_sf10 = os.environ.get("YODEL_SERIAL_SF10", "0").strip() in ("1", "true", "yes")
if _serial_port:
    RF_GATEWAY.port = _serial_port
    RF_GATEWAY.baud = _serial_baud
    RF_GATEWAY.default_sf10 = _serial_sf10
    RF_GATEWAY.enabled = True


_rf_topics_env = os.environ.get("YODEL_RF_TOPICS", "").strip()
if _rf_topics_env:
    RF_GATEWAY.allowed_topics = {t.strip().lower() for t in _rf_topics_env.split(",") if t.strip()}


async def _broadcast_rf_packet_to_active_topics(wire: bytes) -> None:
    topics = set(yodel_base.BROKER.raw_clients.keys()) | set(yodel_base.BROKER.console_clients.keys())
    allowed = getattr(RF_GATEWAY, "allowed_topics", None)
    if allowed:
        topics &= allowed
    for topic in list(topics):
        await yodel_base.BROKER.broadcast_wire(topic, wire, source="rf")


RF_GATEWAY.configure_hooks(broadcast_rf_to_ip=_broadcast_rf_packet_to_active_topics)
yodel_base.BROKER.add_wire_observer(RF_GATEWAY.on_ip_wire_packet)

django_http_app = get_asgi_application()


class AsgiWebSocketAdapter:
    """Thin adapter giving ASGI WebSocket send/receive the `.send_bytes` / `.send_json` / `.closed` API used by yodel_base."""

    def __init__(self, send):
        self._send = send
        self.closed = False

    async def send_bytes(self, data: bytes) -> None:
        if self.closed:
            return
        await self._send({"type": "websocket.send", "bytes": data})

    async def send_json(self, obj: dict) -> None:
        if self.closed:
            return
        await self._send({"type": "websocket.send", "text": json.dumps(obj)})


@sync_to_async
def _authenticate_ws_request(cookie_header: str, bearer_token: Optional[str]):
    # ASGI WebSocket handshakes run outside Django's HTTP request signals,
    # so we must explicitly prune expired/closed DB connections on this thread.
    close_old_connections()
    try:
        cfg = ServerConfig.objects.select_related("owner").first()
        require_auth = cfg.require_browser_auth if cfg else True
        auth_mode = cfg.auth_mode if cfg else ServerConfig.AUTH_MODE_OPEN_KEYPAIR

        cookie_user = None
        if cookie_header:
            cookies = parse_cookie(cookie_header)
            session_key = cookies.get(django_settings.SESSION_COOKIE_NAME)
            if session_key:
                store = SessionStore(session_key=session_key)
                uid = store.get("_auth_user_id")
                if uid:
                    User = get_user_model()
                    cookie_user = User.objects.filter(pk=uid, is_active=True).first()

        bearer_ident = None
        bound_user = None
        if bearer_token:
            bearer_ident = verify_session_token(django_settings.SECRET_KEY, bearer_token)
            if bearer_ident:
                ih = (
                    IdentityHandle.objects.select_related("django_user")
                    .filter(user_pub_hex=bearer_ident["sub"])
                    .first()
                )
                if ih and ih.django_user:
                    bound_user = ih.django_user

        # In OPEN_KEYPAIR mode, a verified Bearer token without a local Django binding is still active;
        # if a binding exists, respect django_user.is_active so admin revocation works immediately!
        if bound_user is not None:
            bound_user_active = bool(bound_user.is_active)
        else:
            bound_user_active = (auth_mode == ServerConfig.AUTH_MODE_OPEN_KEYPAIR)

        return {
            "cfg": cfg,
            "require_auth": require_auth,
            "auth_mode": auth_mode,
            "cookie_user": cookie_user,
            "bearer_ident": bearer_ident,
            "bound_user": bound_user,
            "bound_user_active": bound_user_active,
        }
    finally:
        close_old_connections()


@sync_to_async
def _get_public_crews_payload() -> list:
    close_old_connections()
    try:
        out = []
        for c in Crew.objects.filter(is_public=True).select_related("owner"):
            out.append(
                {
                    "slug": c.slug,
                    "name": c.name,
                    "owner": c.owner.username if c.owner else None,
                    "roomCount": len(c.rooms_list()),
                }
            )
        return out
    finally:
        close_old_connections()


@sync_to_async
def _resolve_ws_topic_rbac(topic: str, user, bearer_ident) -> dict:
    """Resolve CrewMembership RBAC (membership, can_tx, allowed_rooms) for hosted ONLINE crews."""
    close_old_connections()
    try:
        from django.db.models import Q

        matched_crew = None
        for c in Crew.objects.filter(crew_type=Crew.CREW_TYPE_ONLINE).select_related("owner"):
            if yodel_base.compute_crew_topic_hex(c.passphrase) == topic:
                matched_crew = c
                break
        if matched_crew is None:
            return {"managed": False, "allowed": True, "can_tx": True, "allowed_rooms": None}

        cfg = ServerConfig.objects.select_related("owner").first()
        if user is not None and (
            user.is_superuser
            or (cfg and cfg.owner_id == user.id)
            or matched_crew.owner_id == user.id
        ):
            return {"managed": True, "allowed": True, "can_tx": True, "allowed_rooms": None}

        q = Q()
        if user is not None:
            q |= Q(user=user)
        if bearer_ident and bearer_ident.get("sub"):
            q |= Q(user_pub_hex=bearer_ident["sub"])
        mem = CrewMembership.objects.filter(crew=matched_crew).filter(q).first() if q else None
        if mem is not None:
            rooms = mem.allowed_rooms_list()
            return {
                "managed": True,
                "allowed": True,
                "can_tx": bool(mem.can_tx),
                "allowed_rooms": set(rooms) if rooms else None,
            }
        if matched_crew.is_public or (cfg and cfg.auth_mode == ServerConfig.AUTH_MODE_OPEN_KEYPAIR):
            return {"managed": True, "allowed": True, "can_tx": True, "allowed_rooms": None}
        return {"managed": True, "allowed": False, "can_tx": False, "allowed_rooms": set()}
    finally:
        close_old_connections()


async def _handle_raw_ws(scope, receive, send):
    raw_qs = scope.get("query_string", b"")
    qs = urllib.parse.parse_qs(raw_qs.decode("utf-8", errors="ignore"))
    topic = (qs.get("topic", [""])[0] or "").strip().lower()
    if not is_valid_topic(topic):
        await send({"type": "websocket.close", "code": 4400})
        return

    headers = scope.get("headers", [])
    cookie_header = "; ".join(v.decode("latin1") for k, v in headers if k.lower() == b"cookie")
    bearer_token = extract_ws_bearer_token(headers, raw_qs)
    auth = await _authenticate_ws_request(cookie_header, bearer_token)
    if not authorize_raw_ws(
        auth["auth_mode"],
        cookie_user_active=auth["cookie_user"] is not None,
        bearer_verified=auth["bearer_ident"] is not None,
        bound_user_active=auth["bound_user_active"],
    ):
        print(f"[yodel-base] /ws auth rejected (auth_mode={auth['auth_mode']})", flush=True)
        await send({"type": "websocket.close", "code": 4401})
        return

    ws_user = auth["cookie_user"] or (auth["bound_user"] if auth["bound_user_active"] else None)
    rbac = await _resolve_ws_topic_rbac(topic, ws_user, auth["bearer_ident"])
    if not rbac["allowed"]:
        print(f"[yodel-base] /ws RBAC rejected (topic={topic[:8]}...)", flush=True)
        await send({"type": "websocket.close", "code": 4403})
        return

    await send({"type": "websocket.accept"})
    adapter = AsgiWebSocketAdapter(send)
    yodel_base.BROKER.add_raw(topic, adapter)
    _tx_types = {
        yodel_base.TYPE_CLIP_FRAME,
        yodel_base.TYPE_CLIP_END,
        yodel_base.TYPE_CLIP_TRANSCRIPT,
        yodel_base.TYPE_LOCATION_PIN,
        yodel_base.TYPE_MEDIA_CHUNK,
        yodel_base.TYPE_MEDIA_END,
    }
    try:
        while True:
            ev = await receive()
            if ev["type"] == "websocket.disconnect":
                break
            if ev["type"] == "websocket.receive":
                raw = ev.get("bytes")
                if is_valid_raw_ws_packet(raw):
                    pkt_type = raw[0] & 0x0F
                    room_id = (raw[1] << 8) | raw[2]
                    if pkt_type in _tx_types:
                        if not rbac["can_tx"]:
                            continue
                        if rbac["allowed_rooms"] is not None and room_id not in rbac["allowed_rooms"]:
                            continue
                    await yodel_base.BROKER.broadcast_wire(topic, raw, exclude_raw=adapter)
    finally:
        adapter.closed = True
        yodel_base.BROKER.remove_raw(topic, adapter)


async def _replay_recent_presence(sess: yodel_base.ConsoleSession) -> None:
    """Immediately hydrate a newly connected browser console with recent crew beacons and pins."""
    q = yodel_base.BROKER.recent_packets.get(sess.topic)
    if not q:
        return
    cutoff_beacon = time.time() - 120.0
    cutoff_pin = time.time() - 600.0
    latest_beacon_by_sender = {}
    recent_pins = []
    for ts, wire in list(q):
        if len(wire) < 24:
            continue
        b0 = wire[0]
        ptype = b0 & 0x0F
        if ptype == yodel_base.TYPE_BEACON and ts >= cutoff_beacon:
            sender_id = (wire[3] << 8) | wire[4]
            if sender_id == sess.sender_id:
                continue
            latest_beacon_by_sender[sender_id] = wire
        elif ptype == yodel_base.TYPE_LOCATION_PIN and ts >= cutoff_pin:
            recent_pins.append(wire)
    for wire in latest_beacon_by_sender.values():
        try:
            await yodel_base.deliver_wire_to_console(sess, wire)
        except Exception:
            pass
    for wire in recent_pins[-12:]:
        try:
            await yodel_base.deliver_wire_to_console(sess, wire)
        except Exception:
            pass


def _purge_sender_beacons(topic: str, sender_id: int) -> None:
    """Remove cached beacons for a disconnected browser console so reloads don't leave ghosts."""
    q = yodel_base.BROKER.recent_packets.get(topic)
    if not q:
        return
    kept = [
        item for item in q
        if not (
            len(item[1]) >= 24
            and (item[1][0] & 0x0F) == yodel_base.TYPE_BEACON
            and (((item[1][3] << 8) | item[1][4]) == sender_id)
        )
    ]
    q.clear()
    q.extend(kept)


async def _handle_console_ws(scope, receive, send):
    headers = scope.get("headers", [])
    if not is_allowed_console_origin(headers, getattr(django_settings, "CSRF_TRUSTED_ORIGINS", ())):
        print("[yodel-base] /console-ws origin rejected (CSWSH guard)", flush=True)
        await send({"type": "websocket.close", "code": 4403})
        return
    cookie_parts = [
        v.decode("latin1")
        for k, v in headers
        if k.lower() == b"cookie"
    ]
    cookie_header = "; ".join(cookie_parts)
    bearer_token = extract_ws_bearer_token(headers, scope.get("query_string", b""))
    auth = await _authenticate_ws_request(cookie_header, bearer_token)
    user = auth["cookie_user"] or (auth["bound_user"] if auth["bound_user_active"] else None)
    cfg = auth["cfg"]
    if not authorize_console_ws(
        require_browser_auth=auth["require_auth"],
        auth_mode=auth["auth_mode"],
        cookie_user_active=auth["cookie_user"] is not None,
        bearer_verified=auth["bearer_ident"] is not None,
        bound_user_active=auth["bound_user_active"],
    ):
        present_names = sorted(parse_cookie(cookie_header).keys()) if cookie_header else []
        print(f"[yodel-base] /console-ws auth rejected (mode={auth['auth_mode']}, cookies={present_names})", flush=True)
        await send({"type": "websocket.close", "code": 4401})
        return

    await send({"type": "websocket.accept"})
    adapter = AsgiWebSocketAdapter(send)
    raw_display = (
        user.username
        if user
        else (auth["bearer_ident"].get("handle") or f"KEY-{auth['bearer_ident']['sub'][:4]}")
        if auth["bearer_ident"]
        else "BASE-DESK"
    )
    # Give desktop web sessions a distinct device label (e.g. "LEEWARD · WEB") so running
    # phone + desktop simultaneously never collides with the phone's hardware Ed25519 callsign.
    upper_base = raw_display.upper()
    default_console_callsign = (
        upper_base[:16]
        if upper_base == "BASE-DESK" or upper_base.endswith("WEB")
        else f"{upper_base[:10]} · WEB"
    )
    sess = yodel_base.ConsoleSession(
        ws=adapter,
        callsign=default_console_callsign,
        encoder=yodel_base.OPUS.new_encoder(8000),
        decoder=yodel_base.OPUS.new_decoder(),
    )
    sess.device_cert_bytes = _get_bot_identity().issue_console_device_cert(sess.sender_id)
    sess.topic = yodel_base.compute_crew_topic_hex(sess.passphrase)
    yodel_base.BROKER.add_console(sess.topic, sess)
    pub_crews = await _get_public_crews_payload()
    await adapter.send_json({
        "kind": "ready",
        "serverName": cfg.name if cfg else yodel_base.SERVER_NAME,
        "serverOwner": cfg.owner.username if (cfg and cfg.owner) else None,
        "username": user.username if user else "guest",
        "opusAvailable": yodel_base.OPUS.available,
        "sttStatus": yodel_base.STT.status,
        "senderId": sess.sender_id,
        "topic": sess.topic,
        "rawClients": len(yodel_base.BROKER.raw_clients.get(sess.topic, ())),
        "publicCrews": pub_crews,
    })

    try:
        while True:
            ev = await receive()
            if ev["type"] == "websocket.disconnect":
                break
            if ev["type"] != "websocket.receive":
                continue

            if ev.get("text") is not None:
                data = safe_parse_console_json(ev["text"])
                if data is None:
                    await adapter.send_json({"kind": "error", "error": "Malformed JSON console payload"})
                    continue
                act = data.get("action")
                if act == "configure":
                    yodel_base.BROKER.remove_console(sess.topic, sess)
                    # Only allow client-supplied senderId in unauthenticated guest mode;
                    # authenticated console users keep their server-assigned senderId to prevent impersonation.
                    if user is None:
                        req_sid = data.get("senderId")
                        if isinstance(req_sid, int) and 1 <= req_sid <= 0xFFFE:
                            sess.sender_id = req_sid
                    sess.device_cert_bytes = _get_bot_identity().issue_console_device_cert(sess.sender_id)
                    sess.passphrase = str(data.get("passphrase", "open-mesh") or "open-mesh")
                    req_cs = str(data.get("callsign", sess.callsign) or default_console_callsign).strip()[:16]
                    if user and req_cs.upper() == user.username.upper():
                        req_cs = default_console_callsign
                    sess.callsign = req_cs
                    req_mode = str(data.get("participationMode", sess.participation_mode) or "LIVE").upper()
                    sess.participation_mode = "IDLE" if req_mode == "IDLE" else "LIVE"
                    try:
                        sess.room_id = max(1, min(65535, int(data.get("roomId", 101))))
                    except (TypeError, ValueError):
                        sess.room_id = 101
                    sess.topic = yodel_base.compute_crew_topic_hex(sess.passphrase)
                    yodel_base.BROKER.add_console(sess.topic, sess)
                    ONLINE_CREW_ARCHIVE.register_sender(
                        sess.topic,
                        sess.sender_id,
                        sess.callsign,
                        user.username if user else "",
                    )
                    await yodel_base.send_console_beacon(sess, data.get("lat"), data.get("lon"), data.get("altM"))
                    await adapter.send_json({
                        "kind": "configured",
                        "serverName": cfg.name if cfg else yodel_base.SERVER_NAME,
                        "senderId": sess.sender_id,
                        "topic": sess.topic,
                        "callsign": sess.callsign,
                        "roomId": sess.room_id,
                        "sttStatus": yodel_base.STT.status,
                        "rawClients": len(yodel_base.BROKER.raw_clients.get(sess.topic, ())),
                    })
                    await _replay_recent_presence(sess)
                elif act == "ptt_start":
                    sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                    sess.active_clip_id = sess.clip_counter
                    sess.active_frame_idx = 0
                    sess.active_tx_pcm = []
                    sess.tx_started_ms = time.time() * 1000.0
                elif act == "ptt_stop":
                    if sess.active_clip_id is not None and sess.active_frame_idx > 0:
                        clip_id = sess.active_clip_id
                        room_id = sess.room_id
                        dur_ms = max(60, int(time.time() * 1000.0 - sess.tx_started_ms))
                        end_pl = struct.pack(">BHH", yodel_base.CODEC_OPUS_8K, sess.active_frame_idx, min(dur_ms, 65000))
                        for _ in range(2):
                            sess.nonce_counter += 1
                            wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_CLIP_END, room_id, sess.sender_id, clip_id, end_pl, sess.nonce_counter)
                            await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                        await adapter.send_json({
                            "kind": "tx_done",
                            "clipId": clip_id,
                            "roomId": room_id,
                            "frames": sess.active_frame_idx,
                            "durationMs": dur_ms,
                        })
                        if sess.active_tx_pcm:
                            BACKGROUND_STT.mark_handled(sess.topic, room_id, sess.sender_id, clip_id)
                            asyncio.create_task(yodel_base.transcribe_and_broadcast_tx(sess, room_id, clip_id, list(sess.active_tx_pcm)))
                    sess.active_clip_id = None
                    sess.active_tx_pcm = []
                elif act == "text":
                    txt = str(data.get("text", "")).strip()[:160]
                    if txt:
                        sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                        raw_t = txt.encode("utf-8")[:160]
                        pl = struct.pack(">B", len(raw_t)) + raw_t
                        sess.nonce_counter += 1
                        wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_CLIP_TRANSCRIPT, sess.room_id, sess.sender_id, sess.clip_counter, pl, sess.nonce_counter)
                        await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "pin":
                    try:
                        lat = float(data.get("lat", 0.0))
                        lon = float(data.get("lon", 0.0))
                        alt_m = int(data.get("altM", 0))
                    except (TypeError, ValueError):
                        await adapter.send_json({"kind": "error", "error": "Invalid pin coordinates"})
                        continue
                    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
                        await adapter.send_json({"kind": "error", "error": "Pin coordinates out of range"})
                        continue
                    label = str(data.get("label", "Rally Point")).strip()[:48] or "Rally Point"
                    raw_l = label.encode("utf-8")[:48]
                    pl = struct.pack(">iihB", int(round(lat * 1e7)), int(round(lon * 1e7)), max(-32000, min(32000, alt_m)), len(raw_l)) + raw_l
                    sess.nonce_counter += 1
                    wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_LOCATION_PIN, sess.room_id, sess.sender_id, 0, pl, sess.nonce_counter)
                    await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "photo":
                    raw = safe_decode_photo_base64(str(data.get("base64", "")))
                    if raw:
                        try:
                            fmt_id = max(1, min(3, int(data.get("formatId", 1))))
                            width = max(1, min(8192, int(data.get("width", 640))))
                            height = max(1, min(8192, int(data.get("height", 480))))
                        except (TypeError, ValueError):
                            await adapter.send_json({"kind": "error", "error": "Invalid photo metadata"})
                            continue
                        caption = str(data.get("caption", "")).strip()[:80]
                        sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                        clip_id = sess.clip_counter
                        chunk_sz = 180
                        chunks = [raw[i : i + chunk_sz] for i in range(0, len(raw), chunk_sz)]
                        flags = 0x02 if len(raw) > 5120 else 0x00
                        for idx, ch in enumerate(chunks):
                            pl = struct.pack(">BHB", fmt_id, idx, flags) + ch
                            sess.nonce_counter += 1
                            wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_MEDIA_CHUNK, sess.room_id, sess.sender_id, clip_id, pl, sess.nonce_counter)
                            await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                        crc_val = zlib.crc32(raw) & 0xFFFFFFFF
                        raw_c = caption.encode("utf-8")[:80]
                        end_pl = struct.pack(">BBHIHHIB", fmt_id, flags, len(chunks), len(raw), width, height, crc_val, len(raw_c)) + raw_c
                        for _ in range(2):
                            sess.nonce_counter += 1
                            wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_MEDIA_END, sess.room_id, sess.sender_id, clip_id, end_pl, sess.nonce_counter)
                            await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "set_presence":
                    req_mode = str(data.get("mode", "LIVE") or "LIVE").upper()
                    sess.participation_mode = "IDLE" if req_mode == "IDLE" else "LIVE"
                    await yodel_base.send_console_beacon(sess, data.get("lat"), data.get("lon"), data.get("altM"))
                    await adapter.send_json({"kind": "presence_ack", "mode": sess.participation_mode})
                elif act == "beacon":
                    await yodel_base.send_console_beacon(sess, data.get("lat"), data.get("lon"), data.get("altM"))
            elif ev.get("bytes") and ev["bytes"].startswith(b"PCM0"):
                if sess.active_clip_id is None or not sess.encoder:
                    continue
                pcm = ev["bytes"][4:]
                if len(sess.active_tx_pcm) < 500:
                    sess.active_tx_pcm.append(pcm)
                opus_frame = yodel_base.OPUS.encode_60ms(sess.encoder, pcm)
                if opus_frame:
                    pl = struct.pack(">BHB", yodel_base.CODEC_OPUS_8K, sess.active_frame_idx, 0) + opus_frame
                    sess.nonce_counter += 1
                    wire = yodel_base.seal_packet(sess.passphrase, yodel_base.TYPE_CLIP_FRAME, sess.room_id, sess.sender_id, sess.active_clip_id, pl, sess.nonce_counter)
                    sess.active_frame_idx += 1
                    await yodel_base.BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
    finally:
        adapter.closed = True
        yodel_base.BROKER.remove_console(sess.topic, sess)
        _purge_sender_beacons(sess.topic, sess.sender_id)
        yodel_base.OPUS.destroy_encoder(sess.encoder)
        yodel_base.OPUS.destroy_decoder(sess.decoder)


async def application(scope, receive, send):
    if scope["type"] == "lifespan":
        while True:
            msg = await receive()
            if msg["type"] == "lifespan.startup":
                RF_GATEWAY.start()
                await send({"type": "lifespan.startup.complete"})
            elif msg["type"] == "lifespan.shutdown":
                await RF_GATEWAY.stop()
                await send({"type": "lifespan.shutdown.complete"})
                return
        return

    if scope["type"] == "websocket":
        path = scope.get("path", "")
        if path == "/ws":
            await _handle_raw_ws(scope, receive, send)
        elif path == "/console-ws":
            await _handle_console_ws(scope, receive, send)
        else:
            await send({"type": "websocket.close", "code": 4404})
        return

    await django_http_app(scope, receive, send)
