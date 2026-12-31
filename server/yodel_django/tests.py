"""End-to-end Django tests for Yodel Auth & Identity v3 (`docs/auth-and-identity.md`)."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import struct
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from django.test import Client, TestCase, override_settings

from . import views
from .background_stt import (
    BACKGROUND_STT,
    CODEC_OPUS_8K,
    TYPE_CLIP_END,
    TYPE_CLIP_FRAME,
    TYPE_CLIP_TRANSCRIPT,
    BackgroundSttBot,
    compute_crew_topic_hex,
    derive_room_key_v2,
    open_with_room_key,
    seal_with_room_key,
)
from .rf_gateway import (
    SWARM_NACK_CACHE,
    TYPE_CLIP_NACK,
    SwarmNackCache,
    T1000eSerialGateway,
    crc8_smbus,
    format_serial_tx_command,
    packet_dedup_key,
    parse_serial_rx_frame,
)
from .identity_v3 import (
    DEVICE_CERT_BYTES,
    DeviceCert,
    canonical_roster_bytes,
    open_x25519_sealed_box,
    seal_x25519_box,
)
from .models import Crew


def _pub_bytes(priv) -> bytes:
    return priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


class AuthAndIdentityV3Tests(TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory()
        self.data_dir = Path(self._tmpdir.name)
        views._BOT_IDENTITY = None
        BACKGROUND_STT.reset_all()
        self.override = override_settings(DATA_DIR=self.data_dir)
        self.override.enable()
        self.client = Client()
        self.crew = Crew.objects.create(slug="alpha-crew", name="Alpha Crew", passphrase="open-mesh")

    def tearDown(self):
        self.override.disable()
        views._BOT_IDENTITY = None
        BACKGROUND_STT.reset_all()
        self._tmpdir.cleanup()

    def _ed25519_login(self, user_priv: Ed25519PrivateKey, device_priv: Ed25519PrivateKey, device_id: int, handle: str = ""):
        cert = DeviceCert.issue(user_priv, _pub_bytes(device_priv), device_id)
        r1 = self.client.post(
            "/api/auth/challenge",
            data=json.dumps({"deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        )
        self.assertEqual(r1.status_code, 200, r1.content)
        ch = r1.json()
        sig = device_priv.sign(bytes.fromhex(ch["nonceHex"]))
        payload = {"challengeId": ch["challengeId"], "signatureHex": sig.hex()}
        if handle:
            payload["handle"] = handle
        r2 = self.client.post(
            "/api/auth/verify",
            data=json.dumps(payload),
            content_type="application/json",
        )
        return r2, cert

    def test_device_cert_wire_layout_and_x25519_sealed_box(self):
        root = Ed25519PrivateKey.generate()
        dev = Ed25519PrivateKey.generate()
        cert = DeviceCert.issue(root, _pub_bytes(dev), device_id=0x1A2B)
        raw = cert.to_bytes()
        self.assertEqual(len(raw), DEVICE_CERT_BYTES)
        parsed = DeviceCert.from_bytes(raw)
        self.assertIsNotNone(parsed)
        self.assertTrue(parsed.verify())
        self.assertEqual(parsed.device_id, 0x1A2B)

        tampered = bytearray(raw)
        tampered[65] ^= 0x01
        self.assertFalse(DeviceCert.from_bytes(bytes(tampered)).verify())

        rec = X25519PrivateKey.generate()
        other = X25519PrivateKey.generate()
        secret = b"crew-epoch-key-32-bytes-01234567"
        sealed = seal_x25519_box(_pub_bytes(rec), secret)
        self.assertEqual(open_x25519_sealed_box(rec, sealed), secret)
        self.assertIsNone(open_x25519_sealed_box(other, sealed))

    def test_challenge_verify_replay_guard_and_handle_collision(self):
        lee_root = Ed25519PrivateKey.generate()
        lee_phone = Ed25519PrivateKey.generate()
        r_ok, cert = self._ed25519_login(lee_root, lee_phone, 0x1001, handle="leeward")
        self.assertEqual(r_ok.status_code, 200, r_ok.content)
        data = r_ok.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["handle"], "leeward")
        self.assertEqual(data["userPubHex"], _pub_bytes(lee_root).hex())
        self.assertEqual(len(data["fingerprint"]), 4)

        # Handle lookup returns bound root key
        lk = self.client.get("/api/handles/leeward")
        self.assertEqual(lk.status_code, 200)
        self.assertEqual(lk.json()["userPubHex"], _pub_bytes(lee_root).hex())

        # Second device under SAME root key can reuse @leeward cleanly (no collision!)
        lee_tablet = Ed25519PrivateKey.generate()
        r_tab, _ = self._ed25519_login(lee_root, lee_tablet, 0x1002, handle="leeward")
        self.assertEqual(r_tab.status_code, 200)

        # Rogue attacker claiming @leeward gets 409 HANDLE_KEY_COLLISION
        rogue_root = Ed25519PrivateKey.generate()
        rogue_dev = Ed25519PrivateKey.generate()
        r_spoof, _ = self._ed25519_login(rogue_root, rogue_dev, 0x9999, handle="leeward")
        self.assertEqual(r_spoof.status_code, 409)
        self.assertEqual(r_spoof.json()["code"], "HANDLE_KEY_COLLISION")

        # Challenge nonce replay is rejected on second verify attempt
        ch = self.client.post(
            "/api/auth/challenge",
            data=json.dumps({"deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        ).json()
        sig = lee_phone.sign(bytes.fromhex(ch["nonceHex"])).hex()
        first = self.client.post(
            "/api/auth/verify",
            data=json.dumps({"challengeId": ch["challengeId"], "signatureHex": sig}),
            content_type="application/json",
        )
        second = self.client.post(
            "/api/auth/verify",
            data=json.dumps({"challengeId": ch["challengeId"], "signatureHex": sig}),
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 401)

    def test_browser_qr_pairing_e2e_blind_bundle_transfer(self):
        # 1. Phone authenticates via Ed25519
        lee_root = Ed25519PrivateKey.generate()
        lee_phone = Ed25519PrivateKey.generate()
        r_auth, _ = self._ed25519_login(lee_root, lee_phone, 0x1001, handle="leeward")
        phone_token = r_auth.json()["token"]

        # 2. Browser generates ephemeral Ed25519 + X25519 keys and starts pairing session
        br_ed = Ed25519PrivateKey.generate()
        br_x = X25519PrivateKey.generate()
        r_start = self.client.post(
            "/api/pair/start",
            data=json.dumps(
                {
                    "browserEd25519PubHex": _pub_bytes(br_ed).hex(),
                    "browserX25519PubHex": _pub_bytes(br_x).hex(),
                    "label": "Chrome on Linux",
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(r_start.status_code, 200)
        sid = r_start.json()["sessionId"]
        self.assertTrue(r_start.json()["qrUri"].startswith("yodel://pair/v3?"))

        # Pending before approval
        self.assertEqual(self.client.get(f"/api/pair/status/{sid}").json()["status"], "PENDING")

        # 3. Phone signs DeviceCert for browser + seals active crew key to browser's X25519 pub
        br_cert = DeviceCert.issue(lee_root, _pub_bytes(br_ed), device_id=0x2002)
        crew_bundle = json.dumps({"crewSlug": "alpha-crew", "keyEpoch": 1, "crewKeyHex": "aa" * 32}).encode("utf-8")
        sealed_b64 = base64.b64encode(seal_x25519_box(_pub_bytes(br_x), crew_bundle)).decode("ascii")

        r_app = self.client.post(
            "/api/pair/approve",
            data=json.dumps(
                {
                    "sessionId": sid,
                    "deviceCertHex": br_cert.to_bytes().hex(),
                    "sealedCrewBundleB64": sealed_b64,
                }
            ),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {phone_token}",
        )
        self.assertEqual(r_app.status_code, 200, r_app.content)

        # 4. Browser fetches APPROVED bundle, decrypts crew key, and subsequent poll is 410 CONSUMED
        r_stat = self.client.get(f"/api/pair/status/{sid}")
        self.assertEqual(r_stat.status_code, 200)
        st = r_stat.json()
        self.assertEqual(st["status"], "APPROVED")
        self.assertTrue(st["token"])
        decrypted = open_x25519_sealed_box(br_x, base64.b64decode(st["sealedCrewBundleB64"]))
        self.assertEqual(decrypted, crew_bundle)

        r_again = self.client.get(f"/api/pair/status/{sid}")
        self.assertEqual(r_again.status_code, 410)

    def test_mls_lite_epoch_roster_and_explicit_bot_stt_invite_and_revoke(self):
        # Discover server bot identity from /api/server (blind by default)
        srv = self.client.get("/api/server").json()
        bot = srv["botIdentity"]
        self.assertTrue(bot["blindByDefault"])
        self.assertEqual(bot["role"], "BOT_STT")

        owner_root = Ed25519PrivateKey.generate()
        owner_dev = Ed25519PrivateKey.generate()
        member_root = Ed25519PrivateKey.generate()
        member_x = X25519PrivateKey.generate()
        r_owner, _ = self._ed25519_login(owner_root, owner_dev, 0x3001)
        owner_tok = r_owner.json()["token"]

        # Epoch 1: Owner invites member + explicitly invites 🤖 Yodel Base · STT with sealed 32B crewKey
        epoch1_key = os.urandom(32)
        roster_e1 = {
            "crewSlug": "alpha-crew",
            "keyEpoch": 1,
            "ownerPubHex": _pub_bytes(owner_root).hex(),
            "members": [
                {"userPubHex": _pub_bytes(owner_root).hex(), "callsign": "LEEWARD", "role": "OWNER"},
                {"userPubHex": _pub_bytes(member_root).hex(), "callsign": "AUDREY", "role": "MEMBER"},
                {"userPubHex": bot["ed25519PubHex"], "callsign": bot["label"], "role": "BOT_STT"},
            ],
            "revoked": [],
        }
        sig_e1 = owner_root.sign(canonical_roster_bytes(roster_e1)).hex()
        sealed_e1 = {
            _pub_bytes(member_x).hex(): base64.b64encode(seal_x25519_box(_pub_bytes(member_x), epoch1_key)).decode("ascii"),
            bot["x25519PubHex"]: base64.b64encode(
                seal_x25519_box(bytes.fromhex(bot["x25519PubHex"]), epoch1_key)
            ).decode("ascii"),
        }
        r1 = self.client.post(
            "/api/crews/alpha-crew/roster",
            data=json.dumps({"roster": roster_e1, "ownerSignatureHex": sig_e1, "sealedEpochKeys": sealed_e1}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {owner_tok}",
        )
        self.assertEqual(r1.status_code, 200, r1.content)
        self.assertTrue(r1.json()["botSttInvited"])
        self.assertTrue(r1.json()["botKeyReady"])

        # Member fetches their sealed epoch 1 key and unwraps exact 32-byte key
        get_m = self.client.get(f"/api/crews/alpha-crew/roster?x25519Pub={_pub_bytes(member_x).hex()}").json()
        self.assertEqual(get_m["keyEpoch"], 1)
        self.assertEqual(
            open_x25519_sealed_box(member_x, base64.b64decode(get_m["sealedEpochKeyB64"])),
            epoch1_key,
        )

        # Epoch 2: Owner revokes bot (returns crew to 100% blind relay!)
        epoch2_key = os.urandom(32)
        roster_e2 = {
            "crewSlug": "alpha-crew",
            "keyEpoch": 2,
            "ownerPubHex": _pub_bytes(owner_root).hex(),
            "members": [
                {"userPubHex": _pub_bytes(owner_root).hex(), "callsign": "LEEWARD", "role": "OWNER"},
                {"userPubHex": _pub_bytes(member_root).hex(), "callsign": "AUDREY", "role": "MEMBER"},
            ],
            "revoked": [bot["ed25519PubHex"]],
        }
        sig_e2 = owner_root.sign(canonical_roster_bytes(roster_e2)).hex()
        r2 = self.client.post(
            "/api/crews/alpha-crew/roster",
            data=json.dumps(
                {
                    "roster": roster_e2,
                    "ownerSignatureHex": sig_e2,
                    "sealedEpochKeys": {
                        _pub_bytes(member_x).hex(): base64.b64encode(
                            seal_x25519_box(_pub_bytes(member_x), epoch2_key)
                        ).decode("ascii")
                    },
                }
            ),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {owner_tok}",
        )
        self.assertEqual(r2.status_code, 200)
        self.assertFalse(r2.json()["botSttInvited"])

        # Epoch rollback (back to epoch 1) is rejected with 409
        r_rollback = self.client.post(
            "/api/crews/alpha-crew/roster",
            data=json.dumps({"roster": roster_e1, "ownerSignatureHex": sig_e1}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {owner_tok}",
        )
        self.assertEqual(r_rollback.status_code, 409)

        # Non-owner attempting to overwrite roster gets 403
        r_mem_auth, _ = self._ed25519_login(member_root, Ed25519PrivateKey.generate(), 0x4001)
        evil_roster = dict(roster_e2, keyEpoch=3, ownerPubHex=_pub_bytes(member_root).hex())
        evil_sig = member_root.sign(canonical_roster_bytes(evil_roster)).hex()
        r_evil = self.client.post(
            "/api/crews/alpha-crew/roster",
            data=json.dumps({"roster": evil_roster, "ownerSignatureHex": evil_sig}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {r_mem_auth.json()['token']}",
        )
        self.assertEqual(r_evil.status_code, 403)


class PhoneOnlyBackgroundSttTests(TestCase):
    """Tests for Zero-Knowledge Blind-by-Default Phone-Only Background STT (Watch #3 Tick 11)."""

    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory()
        self.data_dir = Path(self._tmpdir.name)
        views._BOT_IDENTITY = None
        BACKGROUND_STT.reset_all()
        self.override = override_settings(DATA_DIR=self.data_dir)
        self.override.enable()
        self.client = Client()
        self.crew = Crew.objects.create(slug="summit-crew", name="Summit Crew", passphrase="alpha-pass-2026")

    def tearDown(self):
        self.override.disable()
        views._BOT_IDENTITY = None
        BACKGROUND_STT.reset_all()
        self._tmpdir.cleanup()

    def _invite_or_revoke_bot(self, owner_root: Ed25519PrivateKey, owner_dev: Ed25519PrivateKey, epoch: int, invite: bool):
        cert = DeviceCert.issue(owner_root, _pub_bytes(owner_dev), 0x3301)
        ch = self.client.post(
            "/api/auth/challenge",
            data=json.dumps({"deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        ).json()
        tok = self.client.post(
            "/api/auth/verify",
            data=json.dumps({"challengeId": ch["challengeId"], "signatureHex": owner_dev.sign(bytes.fromhex(ch["nonceHex"])).hex()}),
            content_type="application/json",
        ).json()["token"]
        bot = self.client.get("/api/server").json()["botIdentity"]
        members = [{"userPubHex": _pub_bytes(owner_root).hex(), "callsign": "OWNER", "role": "OWNER"}]
        revoked = []
        sealed = {}
        if invite:
            members.append({"userPubHex": bot["ed25519PubHex"], "callsign": bot["label"], "role": "BOT_STT"})
            sealed[bot["x25519PubHex"]] = base64.b64encode(
                seal_x25519_box(bytes.fromhex(bot["x25519PubHex"]), os.urandom(32))
            ).decode("ascii")
        else:
            revoked.append(bot["ed25519PubHex"])
        roster = {
            "crewSlug": self.crew.slug,
            "keyEpoch": epoch,
            "ownerPubHex": _pub_bytes(owner_root).hex(),
            "members": members,
            "revoked": revoked,
        }
        sig = owner_root.sign(canonical_roster_bytes(roster)).hex()
        return self.client.post(
            f"/api/crews/{self.crew.slug}/roster",
            data=json.dumps({"roster": roster, "ownerSignatureHex": sig, "sealedEpochKeys": sealed}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {tok}",
        )

    def _make_voice_packets(self, passphrase: str, room_id: int = 101, sender_id: int = 0x1234, clip_id: int = 77):
        rkey = derive_room_key_v2(passphrase, room_id)
        pkts = []
        for idx in range(4):
            pl = struct.pack(">BHB", CODEC_OPUS_8K, idx, 0) + bytes([0x48, idx, 0x11, 0x22])
            pkts.append(seal_with_room_key(rkey, TYPE_CLIP_FRAME, room_id, sender_id, clip_id, pl, salt=10 + idx))
        end_pl = struct.pack(">BHH", CODEC_OPUS_8K, 4, 240)
        pkts.append(seal_with_room_key(rkey, TYPE_CLIP_END, room_id, sender_id, clip_id, end_pl, salt=99))
        return rkey, pkts

    def test_blind_by_default_never_decrypts_uninvited_topic(self):
        bot = BackgroundSttBot(grace_sec=0.02)
        stt_calls = []
        broadcasts = []

        async def _bcast(topic: str, wire: bytes):
            broadcasts.append((topic, wire))

        bot.configure_runtime(
            new_decoder=lambda: object(),
            decode_60ms=lambda _d, _b: b"\x01\x00" * 2880,
            destroy_decoder=lambda _d: None,
            transcribe_pcm48k=lambda pcm: (stt_calls.append(len(pcm)), {"unclear": False, "text": "hello", "wireText": "hello"})[1],
            broadcast_wire=_bcast,
        )
        topic = compute_crew_topic_hex("secret-uninvited")
        _, pkts = self._make_voice_packets("secret-uninvited")

        async def _run():
            for p in pkts:
                await bot.on_wire_packet(topic, p)
            await asyncio.sleep(0.06)

        asyncio.run(_run())
        self.assertEqual(len(stt_calls), 0)
        self.assertEqual(len(broadcasts), 0)
        self.assertEqual(bot.blind_packets_ignored, len(pkts))

    def test_phone_only_background_stt_broadcasts_when_invited_via_roster(self):
        owner_root = Ed25519PrivateKey.generate()
        owner_dev = Ed25519PrivateKey.generate()
        resp = self._invite_or_revoke_bot(owner_root, owner_dev, epoch=1, invite=True)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()["botSttInvited"])
        self.assertTrue(resp.json()["botSttActive"])

        topic = compute_crew_topic_hex(self.crew.passphrase)
        self.assertTrue(BACKGROUND_STT.is_topic_active(topic))

        destroyed = []
        broadcasts = []

        async def _bcast(t: str, wire: bytes):
            broadcasts.append((t, wire))

        BACKGROUND_STT.grace_sec = 0.02
        BACKGROUND_STT.configure_runtime(
            new_decoder=lambda: "dec-token",
            decode_60ms=lambda _d, _b: b"\x10\x00" * 2880,
            destroy_decoder=lambda d: destroyed.append(d),
            transcribe_pcm48k=lambda _pcm: {"unclear": False, "confidence": 92, "text": "Meet at north gate", "wireText": "Meet at north gate"},
            broadcast_wire=_bcast,
        )

        rkey, pkts = self._make_voice_packets(self.crew.passphrase, room_id=101, sender_id=0x2244, clip_id=505)

        async def _run():
            for p in pkts:
                await BACKGROUND_STT.on_wire_packet(topic, p)
            await asyncio.sleep(0.12)

        asyncio.run(_run())
        self.assertEqual(BACKGROUND_STT.clips_transcribed, 1)
        self.assertEqual(len(destroyed), 1)
        self.assertEqual(len(broadcasts), 2)  # 2x resilient CLIP_TRANSCRIPT
        for b_topic, b_wire in broadcasts:
            self.assertEqual(b_topic, topic)
            opened = open_with_room_key(rkey, b_wire)
            self.assertIsNotNone(opened)
            hdr, pt = opened
            self.assertEqual(hdr["type"], TYPE_CLIP_TRANSCRIPT)
            self.assertEqual(hdr["room_id"], 101)
            self.assertEqual(hdr["sender_id"], 0x2244)
            self.assertEqual(hdr["clip_id"], 505)
            # High-bit nonce salt prevents AES-GCM nonce collision with sender's counter
            self.assertTrue((hdr["salt"] & 0x80000000) != 0)
            tlen = pt[0]
            self.assertEqual(pt[1 : 1 + tlen].decode("utf-8"), "Meet at north gate")

    def test_background_stt_skips_when_phone_sends_own_transcript(self):
        bot = BackgroundSttBot(grace_sec=0.05)
        topic = bot.register_crew("summit-crew", key_epoch=1, passphrase=self.crew.passphrase)
        stt_calls = []
        broadcasts = []

        async def _bcast(t: str, w: bytes):
            broadcasts.append((t, w))

        bot.configure_runtime(
            new_decoder=lambda: object(),
            decode_60ms=lambda _d, _b: b"\x10\x00" * 2880,
            destroy_decoder=lambda _d: None,
            transcribe_pcm48k=lambda _pcm: (stt_calls.append(1), {"unclear": False, "wireText": "duplicate"})[1],
            broadcast_wire=_bcast,
        )
        rkey, pkts = self._make_voice_packets(self.crew.passphrase, room_id=101, sender_id=0x2244, clip_id=808)
        phone_txt = b"Phone already captioned this"
        phone_tr_wire = seal_with_room_key(
            rkey, TYPE_CLIP_TRANSCRIPT, 101, 0x2244, 808, struct.pack(">B", len(phone_txt)) + phone_txt, salt=150
        )

        async def _run():
            for p in pkts:
                await bot.on_wire_packet(topic, p)
            await asyncio.sleep(0.01)
            await bot.on_wire_packet(topic, phone_tr_wire)
            await asyncio.sleep(0.08)

        asyncio.run(_run())
        self.assertEqual(len(stt_calls), 0)
        self.assertEqual(len(broadcasts), 0)
        self.assertEqual(bot.clips_skipped_existing_transcript, 1)

    def test_background_stt_revocation_purges_and_restores_blind_relay(self):
        owner_root = Ed25519PrivateKey.generate()
        owner_dev = Ed25519PrivateKey.generate()
        self.assertEqual(self._invite_or_revoke_bot(owner_root, owner_dev, epoch=1, invite=True).status_code, 200)
        topic = compute_crew_topic_hex(self.crew.passphrase)
        self.assertTrue(BACKGROUND_STT.is_topic_active(topic))

        # Revoke in epoch 2 -> immediately unregistered and blind again!
        r_rev = self._invite_or_revoke_bot(owner_root, owner_dev, epoch=2, invite=False)
        self.assertEqual(r_rev.status_code, 200)
        self.assertFalse(r_rev.json()["botSttInvited"])
        self.assertFalse(r_rev.json()["botSttActive"])
        self.assertFalse(BACKGROUND_STT.is_topic_active(topic))
        self.assertEqual(BACKGROUND_STT.active_topic_count, 0)


class RfGatewayAndSwarmNackCacheTests(TestCase):
    """Tests for Yodel Base USB-Serial T1000-E Gateway Driver & Swarm NACK Cache (Watch #3 Tick 12)."""

    def test_crc8_yrx2_ytx10_codec_and_tamper_rejection(self):
        self.assertEqual(crc8_smbus(b"123456789"), 0xF4)
        rkey = derive_room_key_v2("rf-pass", 101)
        wire = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0xA001, 12, b"\x02\x00\x00\x00ABCD", salt=55)

        cmd7 = format_serial_tx_command(wire, sf10=False)
        cmd10 = format_serial_tx_command(wire, sf10=True)
        self.assertTrue(cmd7.startswith("YTX,") and cmd7.endswith("\n") and "*" in cmd7)
        self.assertTrue(cmd10.startswith("YTX10,") and cmd10.endswith("\n") and "*" in cmd10)

        body = f"YRX2,445566,10,-109,-18,{wire.hex().upper()}"
        yrx2 = f"{body}*{crc8_smbus(body.encode('ascii')):02X}\n"
        parsed = parse_serial_rx_frame(yrx2)
        self.assertIsNotNone(parsed)
        ts_ms, sf, rssi, snr, rx_wire = parsed
        self.assertEqual((ts_ms, sf, rssi, snr, rx_wire), (445566, 10, -109, -4.5, wire))

        # Flip 1 char -> CRC-8 must reject
        bad = yrx2[:-2] + ("0\n" if yrx2[-2] != "0" else "1\n")
        self.assertIsNone(parse_serial_rx_frame(bad))

        # Legacy YRX remains supported
        leg = parse_serial_rx_frame(f"YRX,-80,24,{wire.hex().upper()}\n")
        self.assertEqual(leg, (None, 7, -80, 6.0, wire))

    def test_serial_gateway_loop_safe_rf_ip_bridge_and_mtu_filter(self):
        gw = T1000eSerialGateway(port="/dev/ttyACM0", baud=115200, default_sf10=False)
        ip_received = []
        serial_written = []

        async def _to_ip(wire: bytes):
            ip_received.append(wire)

        gw.configure_hooks(broadcast_rf_to_ip=_to_ip, serial_write_fn=lambda s: serial_written.append(s))

        rkey = derive_room_key_v2("rf-pass", 101)
        rf_wire = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0xA001, 9, b"\x02\x00\x00\x00HELLO", salt=77, max_hops=2)
        body = f"YRX2,1000,7,-82,28,{rf_wire.hex().upper()}"
        yrx2 = f"{body}*{crc8_smbus(body.encode('ascii')):02X}\n"

        # IP-originated packet (<= 220B) + oversized IP HD media (> 220B)
        ip_wire = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0xB002, 10, b"\x02\x00\x01\x00WORLD", salt=88, max_hops=2)
        oversized_hd = seal_with_room_key(rkey, 7, 101, 0xB002, 11, b"\x01\x00\x00\x02" + (b"\x55" * 240), salt=89, max_hops=2)
        self.assertGreater(len(oversized_hd), 220)

        async def _run():
            # 1. RF -> IP forwards once with hopCount incremented 0 -> 1
            self.assertTrue(await gw.handle_serial_line(yrx2))
            # Duplicate RF copy is dropped by FNV-1a dedup
            self.assertFalse(await gw.handle_serial_line(yrx2))
            # Echoing that exact RF packet back from IP (source="rf" OR dedup) never transmits to serial
            self.assertFalse(await gw.on_ip_wire_packet("t", ip_received[0], source="rf"))
            self.assertFalse(await gw.on_ip_wire_packet("t", ip_received[0], source="ip"))
            # 2. Fresh IP packet forwards to serial with YTX + CRC8 and hopCount incremented
            self.assertTrue(await gw.on_ip_wire_packet("t", ip_wire, source="ip"))
            # 3. Oversized >220B HD media packet is blocked from LoRa
            self.assertFalse(await gw.on_ip_wire_packet("t", oversized_hd, source="ip"))

        asyncio.run(_run())
        self.assertEqual(len(ip_received), 1)
        self.assertEqual((ip_received[0][7] >> 4) & 0x0F, 1)  # hopCount incremented 0 -> 1
        self.assertEqual(packet_dedup_key(ip_received[0]), packet_dedup_key(rf_wire))
        self.assertEqual(len(serial_written), 1)
        self.assertTrue(serial_written[0].startswith("YTX,"))
        self.assertEqual(gw.tx_rf_packets, 1)
        self.assertEqual(gw.tx_rf_dropped_mtu, 1)

    def test_serial_gateway_backpressure_and_crc_error_telemetry(self):
        gw = T1000eSerialGateway(port="/dev/ttyACM0")
        written = []
        gw.configure_hooks(broadcast_rf_to_ip=lambda _w: asyncio.sleep(0), serial_write_fn=lambda s: written.append(s))
        rkey = derive_room_key_v2("rf-pass", 101)
        pkt = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0x1111, 2, b"\x02\x00\x00\x00DATA", salt=301, max_hops=2)

        async def _run():
            # Puck reports queue depth 7/8 -> gateway applies backpressure and refuses TX
            self.assertTrue(await gw.handle_serial_line("YOK,Q,7,8\n"))
            self.assertFalse(await gw.on_ip_wire_packet("t", pkt, source="ip"))
            self.assertEqual(gw.tx_rf_dropped_backpressure, 1)
            # Puck finishes 3 TX frames -> queue drops to 4/8 -> TX succeeds
            await gw.handle_serial_line("YOK,TX,40,1200\n")
            await gw.handle_serial_line("YOK,TX,40,1250\n")
            await gw.handle_serial_line("YOK,TX,40,1300\n")
            self.assertTrue(await gw.on_ip_wire_packet("t", pkt, source="ip"))
            # Bad CRC line increments crc_errors
            self.assertFalse(await gw.handle_serial_line("YERR,BAD_CRC\n"))
            self.assertFalse(await gw.handle_serial_line("YRX2,1,7,-80,20,AABBCC*00\n"))

        asyncio.run(_run())
        self.assertEqual(len(written), 1)
        self.assertEqual(gw.crc_errors, 2)

    def test_swarm_nack_cache_replays_exact_missing_frames_for_invited_crew(self):
        bot = BackgroundSttBot(grace_sec=10.0)
        topic = bot.register_crew("alpha-crew", key_epoch=1, passphrase="swarm-pass")
        cache = SwarmNackCache(stt_bot=bot)
        replayed = []

        async def _bcast(t: str, w: bytes):
            replayed.append((t, w))

        cache.configure_broadcast(_bcast)
        rkey = derive_room_key_v2("swarm-pass", 101)
        orig_wires = {}
        for idx in range(5):
            pl = struct.pack(">BHB", CODEC_OPUS_8K, idx, 0) + bytes([0xAA, idx, 0xBB])
            orig_wires[idx] = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0xCAFE, 44, pl, salt=500 + idx, max_hops=2)

        # Receiver requests missing frames 1 and 3 via 8-byte 32-bit CLIP_NACK bitmask (0b01010 = 0x0A)
        nack_pl = struct.pack(">HHI", 0xCAFE, 0, (1 << 1) | (1 << 3))
        nack_wire = seal_with_room_key(rkey, TYPE_CLIP_NACK, 101, 0xBEEF, 44, nack_pl, salt=900, max_hops=2)

        async def _run():
            for idx in range(5):
                await cache.on_wire_packet(topic, orig_wires[idx])
            await cache.on_wire_packet(topic, nack_wire)

        asyncio.run(_run())
        self.assertEqual(cache.nacks_repaired, 1)
        self.assertEqual(cache.frames_replayed, 2)
        self.assertEqual(len(replayed), 2)
        got_indices = []
        for t, rw in replayed:
            self.assertEqual(t, topic)
            opened = open_with_room_key(rkey, rw)
            self.assertIsNotNone(opened)
            hdr, pt = opened
            self.assertEqual(hdr["sender_id"], 0xCAFE)  # authentic original sender preserved!
            self.assertEqual(hdr["hop_count"], 1)       # blind-relay safe hop increment
            _, fidx, _ = struct.unpack(">BHB", pt[:4])
            got_indices.append(fidx)
        self.assertEqual(got_indices, [1, 3])

    def test_swarm_nack_cache_stays_strictly_blind_for_uninvited_topic(self):
        bot = BackgroundSttBot(grace_sec=10.0)
        cache = SwarmNackCache(stt_bot=bot)
        replayed = []

        async def _bcast(t: str, w: bytes):
            replayed.append((t, w))

        cache.configure_broadcast(_bcast)
        topic = compute_crew_topic_hex("blind-crew")
        rkey = derive_room_key_v2("blind-crew", 101)
        frame = seal_with_room_key(rkey, TYPE_CLIP_FRAME, 101, 0xCAFE, 7, b"\x02\x00\x00\x00DATA", salt=10)
        nack = seal_with_room_key(rkey, TYPE_CLIP_NACK, 101, 0xBEEF, 7, struct.pack(">HHI", 0xCAFE, 0, 1), salt=11)

        async def _run():
            await cache.on_wire_packet(topic, frame)
            await cache.on_wire_packet(topic, nack)

        asyncio.run(_run())
        self.assertEqual(cache.cached_clip_count, 0)
        self.assertEqual(cache.blind_nacks_ignored, 1)
        self.assertEqual(len(replayed), 0)


class WsSecurityAndOriginTests(TestCase):
    def test_topic_validation_strict_hex_bounds(self):
        from yodel_django.ws_security import is_valid_topic

        self.assertTrue(is_valid_topic("0123456789abcdef"))
        self.assertTrue(is_valid_topic("a" * 64))
        self.assertFalse(is_valid_topic("short"))
        self.assertFalse(is_valid_topic("a" * 65))
        self.assertFalse(is_valid_topic("0123456789ABCDEf"))  # uppercase rejected
        self.assertFalse(is_valid_topic("0123456789abcdeg"))  # non-hex rejected

    def test_raw_ws_packet_bounds_and_wire_header_validation(self):
        from yodel_django.ws_security import MAX_RAW_WS_PACKET_BYTES, is_valid_raw_ws_packet

        # Valid Wire v2 (0x21..0x2A) and Wire v3 (0x31..0x3A) packets within bounds
        self.assertTrue(is_valid_raw_ws_packet(bytes([0x21]) + b"\x00" * 23))
        self.assertTrue(is_valid_raw_ws_packet(bytes([0x3A]) + b"\x00" * (MAX_RAW_WS_PACKET_BYTES - 1)))

        # Reject empty, too short, oversized amplification, bad version, and bad type
        self.assertFalse(is_valid_raw_ws_packet(None))
        self.assertFalse(is_valid_raw_ws_packet(bytes([0x21]) + b"\x00" * 22))
        self.assertFalse(is_valid_raw_ws_packet(bytes([0x21]) + b"\x00" * MAX_RAW_WS_PACKET_BYTES))
        self.assertFalse(is_valid_raw_ws_packet(bytes([0x11]) + b"\x00" * 30))  # v1 rejected
        self.assertFalse(is_valid_raw_ws_packet(bytes([0x20]) + b"\x00" * 30))  # type 0 rejected
        self.assertFalse(is_valid_raw_ws_packet(bytes([0x2B]) + b"\x00" * 30))  # type 11 rejected

    def test_console_ws_origin_check_blocks_cswsh_and_allows_same_host_or_trusted(self):
        from yodel_django.ws_security import is_allowed_console_origin

        # Non-browser client without Origin header -> allowed
        self.assertTrue(is_allowed_console_origin([(b"host", b"base.yodelchat.com")]))
        # Same-origin matching Host or X-Forwarded-Host -> allowed
        self.assertTrue(
            is_allowed_console_origin([
                (b"host", b"base.yodelchat.com"),
                (b"origin", b"https://base.yodelchat.com"),
            ])
        )
        self.assertTrue(
            is_allowed_console_origin([
                (b"host", b"127.0.0.1:8787"),
                (b"x-forwarded-host", b"base.yodelchat.com"),
                (b"origin", b"https://base.yodelchat.com"),
            ])
        )
        # Explicit CSRF_TRUSTED_ORIGINS match -> allowed
        self.assertTrue(
            is_allowed_console_origin(
                [(b"host", b"internal:8787"), (b"origin", b"https://console.example.com")],
                trusted_origins=["https://console.example.com"],
            )
        )
        # Cross-site CSWSH attempts -> rejected
        self.assertFalse(
            is_allowed_console_origin([
                (b"host", b"base.yodelchat.com"),
                (b"origin", b"https://evil.example"),
            ])
        )
        self.assertFalse(
            is_allowed_console_origin([
                (b"host", b"base.yodelchat.com"),
                (b"origin", b"https://base.yodelchat.com.evil.example"),
            ])
        )
        self.assertFalse(
            is_allowed_console_origin([
                (b"host", b"base.yodelchat.com"),
                (b"origin", b"null"),
            ])
        )

    def test_console_json_and_photo_base64_pre_decode_caps(self):
        from yodel_django.ws_security import (
            MAX_PHOTO_BASE64_CHARS,
            safe_decode_photo_base64,
            safe_parse_console_json,
        )

        self.assertEqual(safe_parse_console_json('{"action":"beacon"}'), {"action": "beacon"})
        self.assertIsNone(safe_parse_console_json("{broken json"))
        self.assertIsNone(safe_parse_console_json('["array-not-object"]'))

        valid_b64 = base64.b64encode(b"yodel-img-bytes").decode("ascii")
        self.assertEqual(safe_decode_photo_base64(valid_b64), b"yodel-img-bytes")
        self.assertIsNone(safe_decode_photo_base64("!!!not-base64!!!"))
        self.assertIsNone(safe_decode_photo_base64("A" * (MAX_PHOTO_BASE64_CHARS + 4)))


class OnboardingAndLoginUiTests(TestCase):
    def test_api_onboarding_readiness_payload_and_ws_url(self):
        client = Client()
        resp = client.get("/api/onboarding")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertTrue(body["ok"])
        self.assertTrue(body["pairSupported"])
        self.assertTrue(body["wsUrl"].endswith("/ws"))
        self.assertIn("checklist", body)
        for key in (
            "ownerConfigured",
            "opusReady",
            "sttReady",
            "sttStatus",
            "rfGatewayEnabled",
            "rfGatewayConnected",
            "backgroundSttInvitedCrews",
            "publicCrewsCount",
        ):
            self.assertIn(key, body["checklist"])
        # Ensure zero sensitive fields leak on public readiness endpoint
        raw_text = resp.content.decode("utf-8").lower()
        self.assertNotIn("secret", raw_text)
        self.assertNotIn("password", raw_text)

    def test_login_page_renders_pair_with_phone_tab_and_daylight_toggle(self):
        client = Client()
        resp = client.get("/login/")
        self.assertEqual(resp.status_code, 200)
        html = resp.content.decode("utf-8")
        self.assertIn("Pair With Phone", html)
        self.assertIn("/api/pair/start", html)
        self.assertIn("DAYLIGHT", html)
        self.assertIn("CONNECT YODEL MOBILE APP", html)


class AuthV2ServerModesTests(TestCase):
    def test_ws_authorization_matrix_for_open_local_and_federated_modes(self):
        from yodel_django.ws_security import (
            authorize_console_ws,
            authorize_raw_ws,
            extract_ws_bearer_token,
        )

        # OPEN_KEYPAIR: blind /ws stays open; /console-ws accepts cookie OR paired Bearer token
        self.assertTrue(authorize_raw_ws("OPEN_KEYPAIR", False, False, False))
        self.assertTrue(authorize_console_ws(True, "OPEN_KEYPAIR", False, True, True))
        self.assertFalse(authorize_console_ws(True, "OPEN_KEYPAIR", False, False, False))

        # LOCAL_ACCOUNTS (air-gapped BLM / Taxi Dispatch): blocks anonymous /ws & disabled users!
        self.assertFalse(authorize_raw_ws("LOCAL_ACCOUNTS", False, False, False))
        self.assertFalse(authorize_raw_ws("LOCAL_ACCOUNTS", False, True, False))  # disabled/unbound rejected
        self.assertTrue(authorize_raw_ws("LOCAL_ACCOUNTS", False, True, True))   # enrolled active user allowed
        self.assertTrue(authorize_raw_ws("LOCAL_ACCOUNTS", True, False, False))  # Django cookie allowed
        self.assertFalse(authorize_console_ws(True, "LOCAL_ACCOUNTS", False, True, False))
        self.assertTrue(authorize_console_ws(True, "LOCAL_ACCOUNTS", False, True, True))

        # CLOUD_FEDERATED: rejects anonymous /ws; allows verified bound user
        self.assertFalse(authorize_raw_ws("CLOUD_FEDERATED", False, False, False))
        self.assertTrue(authorize_raw_ws("CLOUD_FEDERATED", False, True, True))

        # Token extractor supports both Authorization header and ?token= query param
        self.assertEqual(
            extract_ws_bearer_token([(b"authorization", b"Bearer tok-hdr-123")], b""),
            "tok-hdr-123",
        )
        self.assertEqual(
            extract_ws_bearer_token([], b"topic=0123456789abcdef&token=tok-qs-456"),
            "tok-qs-456",
        )

    def test_airgapped_enrollment_token_bind_and_single_use_replay_guard(self):
        from django.contrib.auth import get_user_model
        from yodel_django.identity_v3 import DeviceCert, verify_session_token
        from yodel_django.models import IdentityHandle, ServerConfig
        from django.conf import settings as django_settings

        User = get_user_model()
        admin_user = User.objects.create_superuser("dispatch_admin", "a@example.com", "strong-pass-123")
        driver = User.objects.create_user("unit_14", "d@example.com", "driver-pass-123")
        ServerConfig.objects.create(name="County Dispatch", owner=admin_user, auth_mode="LOCAL_ACCOUNTS")

        client = Client()
        # Unauthenticated cannot mint enrollment tokens
        r_unauth = client.post("/api/auth/enroll/create", data="{}", content_type="application/json")
        self.assertEqual(r_unauth.status_code, 401)

        # Admin mints 1-time enrollment token for unit_14
        client.force_login(admin_user)
        r_create = client.post(
            "/api/auth/enroll/create",
            data=json.dumps({"username": "unit_14", "label": "Unit 14 Pixel"}),
            content_type="application/json",
        )
        self.assertEqual(r_create.status_code, 200)
        created = r_create.json()
        self.assertEqual(created["username"], "unit_14")
        self.assertEqual(created["authMode"], "LOCAL_ACCOUNTS")
        self.assertIn("yodel://enroll/v2?", created["enrollUri"])

        # Phone generates Ed25519 keys + DeviceCert and redeems token (no Cloud needed!)
        root_priv = Ed25519PrivateKey.generate()
        dev_priv = Ed25519PrivateKey.generate()
        root_pub = root_priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        dev_pub = dev_priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        cert = DeviceCert.issue(root_priv, dev_pub, device_id=0x1414)

        anon = Client()
        r_redeem = anon.post(
            "/api/auth/enroll/redeem",
            data=json.dumps({"token": created["token"], "deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        )
        self.assertEqual(r_redeem.status_code, 200)
        redeemed = r_redeem.json()
        self.assertEqual(redeemed["username"], "unit_14")
        self.assertEqual(redeemed["userPubHex"], root_pub.hex())
        claims = verify_session_token(django_settings.SECRET_KEY, redeemed["token"])
        self.assertIsNotNone(claims)
        self.assertEqual(claims["sub"], root_pub.hex())

        # Binding persisted in IdentityHandle -> local Django User
        ih = IdentityHandle.objects.get(handle="unit_14")
        self.assertEqual(ih.django_user_id, driver.id)
        self.assertEqual(ih.user_pub_hex, root_pub.hex())

        # Single-use replay rejected immediately
        r_replay = anon.post(
            "/api/auth/enroll/redeem",
            data=json.dumps({"token": created["token"], "deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        )
        self.assertEqual(r_replay.status_code, 404)

    def test_onboarding_and_server_api_expose_auth_mode(self):
        from yodel_django.models import ServerConfig

        ServerConfig.objects.create(name="BLM District 4", auth_mode="LOCAL_ACCOUNTS")
        client = Client()
        ob = client.get("/api/onboarding").json()
        srv = client.get("/api/server").json()
        self.assertEqual(ob["authMode"], "LOCAL_ACCOUNTS")
        self.assertEqual(srv["authMode"], "LOCAL_ACCOUNTS")

    def test_beacon_flag_idle_roundtrip_with_and_without_gps(self):
        import yodel_base

        sent_payloads = []

        class _FakeWs:
            closed = False

            async def send_json(self, obj):
                sent_payloads.append(obj)

            async def send_bytes(self, data):
                pass

        sess_idle = yodel_base.ConsoleSession(ws=_FakeWs(), callsign="AUDREY", participation_mode="IDLE")
        sess_idle.topic = yodel_base.compute_crew_topic_hex(sess_idle.passphrase)
        sess_rx = yodel_base.ConsoleSession(ws=_FakeWs(), callsign="LEE")
        sess_rx.topic = sess_idle.topic

        # Encode IDLE beacon without GPS & with GPS, verify FLAG_IDLE decodes cleanly on receiver
        async def _run():
            # 1) IDLE without GPS
            raw_name = sess_idle.callsign.encode("utf-8")
            pl_no_gps = struct.pack(">BB", 95, len(raw_name)) + raw_name + struct.pack(">B", yodel_base.BEACON_FLAG_IDLE)
            wire1 = yodel_base.seal_packet(sess_idle.passphrase, yodel_base.TYPE_BEACON, 101, 0xA001, 0, pl_no_gps, 1)
            await yodel_base.deliver_wire_to_console(sess_rx, wire1)

            # 2) IDLE with GPS
            pl_gps = (
                struct.pack(">BB", 92, len(raw_name))
                + raw_name
                + struct.pack(">Biih", yodel_base.BEACON_FLAG_GPS | yodel_base.BEACON_FLAG_IDLE, 378270000, -1224995000, 140)
            )
            wire2 = yodel_base.seal_packet(sess_idle.passphrase, yodel_base.TYPE_BEACON, 101, 0xA001, 0, pl_gps, 2)
            await yodel_base.deliver_wire_to_console(sess_rx, wire2)

            # 3) LIVE with GPS + Wire v3 DeviceCert (0x02) must NOT be misclassified as IDLE!
            fake_cert = b"\xAA" * 134
            pl_live = (
                struct.pack(">BB", 91, len(raw_name))
                + raw_name
                + struct.pack(">Biih", yodel_base.BEACON_FLAG_GPS | yodel_base.BEACON_FLAG_CERT, 378270000, -1224995000, 140)
                + fake_cert
            )
            wire3 = yodel_base.seal_packet(sess_idle.passphrase, yodel_base.TYPE_BEACON, 101, 0xA001, 0, pl_live, 3)
            await yodel_base.deliver_wire_to_console(sess_rx, wire3)

        asyncio.run(_run())
        self.assertEqual(len(sent_payloads), 3)
        self.assertTrue(sent_payloads[0]["isIdle"])
        self.assertEqual(sent_payloads[0]["presenceMode"], "IDLE")
        self.assertIsNone(sent_payloads[0]["lat"])

        self.assertTrue(sent_payloads[1]["isIdle"])
        self.assertAlmostEqual(sent_payloads[1]["lat"], 37.8270, places=4)

        self.assertFalse(sent_payloads[2]["isIdle"])
        self.assertEqual(sent_payloads[2]["presenceMode"], "LIVE")

    def test_web_console_has_zero_blocking_prompts_and_idle_map_parity(self):
        from pathlib import Path

        html = (Path(__file__).resolve().parent.parent / "static" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("prompt(", html)
        self.assertNotIn("alert(", html)
        self.assertIn(".map-pill.idle", html)
        self.assertIn("function escapeHtml(", html)
        self.assertIn('id="pinComposer"', html)
        self.assertIn('id="enrollUserInput"', html)
        self.assertIn("ARCGIS_DARK_BASE", html)
        self.assertIn("ARCGIS_DAYLIGHT_TOPO", html)

    def test_login_blocks_open_redirect_and_syncs_console_theme(self):
        from django.contrib.auth import get_user_model
        from yodel_django.models import ServerConfig

        User = get_user_model()
        User.objects.create_user("alice", "a@example.com", "strong-pass-123")
        ServerConfig.objects.create(name="Dispatch Hub", auth_mode="LOCAL_ACCOUNTS")

        client = Client()
        r_get = client.get("/login/")
        self.assertEqual(r_get.status_code, 200)
        html = r_get.content.decode("utf-8")
        self.assertIn("yodel_theme", html)
        self.assertIn("LOCAL_ACCOUNTS", html)
        self.assertIn("yodel://enroll/v2", html)

        # Protocol-relative and external open-redirect attempts must be neutralized to "/"
        for bad_next in ("//evil.example/phish", "/\\evil.example", "https://evil.example/phish"):
            c = Client()
            r_post = c.post(
                "/login/",
                {"username": "alice", "password": "strong-pass-123", "next": bad_next},
            )
            self.assertEqual(r_post.status_code, 302)
            self.assertEqual(r_post["Location"], "/")

    def test_enroll_rbac_non_staff_rejection_expired_token_and_malformed_inputs(self):
        import datetime
        from django.contrib.auth import get_user_model
        from django.utils import timezone
        from yodel_django.models import EnrollmentToken, ServerConfig

        User = get_user_model()
        owner = User.objects.create_superuser("boss", "b@example.com", "boss-pass-123")
        member = User.objects.create_user("member1", "m@example.com", "member-pass-123")
        ServerConfig.objects.create(name="County Radio", owner=owner, auth_mode="LOCAL_ACCOUNTS")

        # Regular authenticated non-staff user gets 403 on enrollment creation
        c_mem = Client()
        c_mem.force_login(member)
        r_forbid = c_mem.post(
            "/api/auth/enroll/create",
            data=json.dumps({"username": "member1"}),
            content_type="application/json",
        )
        self.assertEqual(r_forbid.status_code, 403)

        # Non-integer TTL returns 400 (never 500), and malformed JSON on /api/crews/create returns 400
        c_own = Client()
        c_own.force_login(owner)
        r_bad_ttl = c_own.post(
            "/api/auth/enroll/create",
            data=json.dumps({"username": "member1", "expiresInMinutes": "not-a-number"}),
            content_type="application/json",
        )
        self.assertEqual(r_bad_ttl.status_code, 400)
        r_bad_json = c_own.post("/api/crews", data="{bad", content_type="application/json")
        self.assertEqual(r_bad_json.status_code, 400)

        # Non-integer deviceId on /api/auth/challenge returns 400
        r_bad_dev = Client().post(
            "/api/auth/challenge",
            data=json.dumps({"userPubHex": "a" * 64, "deviceId": "nope"}),
            content_type="application/json",
        )
        self.assertEqual(r_bad_dev.status_code, 400)

        # Expired enrollment token returns 404 on redeem
        expired_tok = EnrollmentToken.objects.create(
            token="expired-tok-9999",
            django_user=member,
            created_by=owner,
            expires_at=timezone.now() - datetime.timedelta(minutes=5),
        )
        root_priv = Ed25519PrivateKey.generate()
        dev_pub = Ed25519PrivateKey.generate().public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )
        cert = DeviceCert.issue(root_priv, dev_pub, device_id=0x5555)
        r_exp = Client().post(
            "/api/auth/enroll/redeem",
            data=json.dumps({"token": expired_tok.token, "deviceCertHex": cert.to_bytes().hex()}),
            content_type="application/json",
        )
        self.assertEqual(r_exp.status_code, 404)

    def test_healthz_exposes_auth_mode_and_runtime_schema(self):
        from yodel_django.models import ServerConfig

        ServerConfig.objects.create(name="Yodel Base", auth_mode="CLOUD_FEDERATED")
        resp = Client().get("/healthz")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["service"], "yodel-base")
        self.assertEqual(data["authMode"], "CLOUD_FEDERATED")
        self.assertIn("rfGateway", data)
        self.assertIn("swarmCache", data)
        self.assertIn("opus", data)
        self.assertIn("stt", data)


class OnlineCrewsRbacFederationAndNetsplitTests(TestCase):
    """Tests for Online vs Off-Grid Crew RBAC, Discord-style Invites, Cloud Federation & Detached Netsplit Sync."""

    def test_online_crew_rbac_members_and_discord_style_invites(self):
        from django.contrib.auth import get_user_model
        from yodel_django.models import Crew, CrewMembership, ServerConfig

        User = get_user_model()
        owner = User.objects.create_superuser("leeward", "l@example.com", "strong-pass-123")
        teammate = User.objects.create_user("maya", "m@example.com", "maya-pass-123")
        outsider = User.objects.create_user("stranger", "s@example.com", "stranger-pass-123")
        ServerConfig.objects.create(name="Bound Corp", owner=owner, auth_mode="CLOUD_FEDERATED")
        crew = Crew.objects.create(slug="bound-corp", name="Bound Corp", crew_type=Crew.CREW_TYPE_ONLINE, owner=owner, is_public=False)
        CrewMembership.objects.create(crew=crew, user=owner, handle="leeward", role=CrewMembership.ROLE_OWNER)

        # Outsider cannot mint invites
        c_out = Client()
        c_out.force_login(outsider)
        self.assertEqual(c_out.post("/api/crews/bound-corp/invites", data="{}", content_type="application/json").status_code, 403)

        # Owner mints a single-use MEMBER invite
        c_own = Client()
        c_own.force_login(owner)
        r_inv = c_own.post(
            "/api/crews/bound-corp/invites",
            data=json.dumps({"role": "MEMBER", "maxUses": 1, "label": "Team Invite"}),
            content_type="application/json",
        )
        self.assertEqual(r_inv.status_code, 200)
        inv = r_inv.json()
        self.assertIn("yodel://invite/v1?", inv["inviteUri"])

        # Teammate redeems invite -> becomes MEMBER & gets Online Crew config
        c_maya = Client()
        c_maya.force_login(teammate)
        r_join = c_maya.post(f"/api/invites/{inv['code']}/join", data="{}", content_type="application/json")
        self.assertEqual(r_join.status_code, 200)
        joined = r_join.json()["crew"]
        self.assertEqual(joined["slug"], "bound-corp")
        self.assertEqual(joined["crewType"], "ONLINE")
        self.assertEqual(joined["role"], "MEMBER")

        # Second user hits maxUses=1 -> 410 Gone
        r_full = c_out.post(f"/api/invites/{inv['code']}/join", data="{}", content_type="application/json")
        self.assertEqual(r_full.status_code, 410)

        # Owner promotes maya -> ADMIN, then revokes a second invite
        r_prom = c_own.post(
            "/api/crews/bound-corp/members",
            data=json.dumps({"handle": "maya", "role": "ADMIN"}),
            content_type="application/json",
        )
        self.assertEqual(r_prom.status_code, 200)
        self.assertEqual(r_prom.json()["role"], "ADMIN")

        r_inv2 = c_maya.post("/api/crews/bound-corp/invites", data="{}", content_type="application/json")
        self.assertEqual(r_inv2.status_code, 200)
        code2 = r_inv2.json()["code"]
        self.assertEqual(c_maya.post(f"/api/crews/bound-corp/invites/{code2}/revoke").status_code, 200)
        self.assertEqual(c_out.post(f"/api/invites/{code2}/join").status_code, 404)

    def test_cloud_federated_auth_verifies_device_cert_against_cloud_issuer(self):
        from unittest.mock import patch
        from yodel_django.models import Crew, CrewMembership, IdentityHandle, ServerConfig
        from yodel_django.identity_v3 import DeviceCert, verify_session_token
        from django.conf import settings as django_settings

        ServerConfig.objects.create(
            name="Bound Corp",
            auth_mode=ServerConfig.AUTH_MODE_CLOUD_FEDERATED,
            cloud_issuer_url="https://yodelchat.com",
        )
        crew = Crew.objects.create(slug="bound-corp", name="Bound Corp", crew_type=Crew.CREW_TYPE_ONLINE)
        CrewMembership.objects.create(crew=crew, handle="leeward", role=CrewMembership.ROLE_OWNER)

        root_priv = Ed25519PrivateKey.generate()
        dev_priv = Ed25519PrivateKey.generate()
        dev_pub = dev_priv.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        )
        root_pub_hex = root_priv.public_key().public_bytes(
            serialization.Encoding.Raw, serialization.PublicFormat.Raw
        ).hex()
        cert = DeviceCert.issue(root_priv, dev_pub, device_id=0x7777)
        cert_hex = cert.to_bytes().hex()

        # F-AUTH-001 regression: static public DeviceCert alone without signed AuthChallenge -> 401
        r_no_ch = Client().post(
            "/api/auth/federate",
            data=json.dumps({"handle": "leeward", "deviceCertHex": cert_hex}),
            content_type="application/json",
        )
        self.assertEqual(r_no_ch.status_code, 401)

        def _make_signed_challenge():
            rc = Client().post(
                "/api/auth/challenge",
                data=json.dumps({"deviceCertHex": cert_hex}),
                content_type="application/json",
            )
            self.assertEqual(rc.status_code, 200)
            ch_data = rc.json()
            sig_hex = dev_priv.sign(bytes.fromhex(ch_data["nonceHex"])).hex()
            return ch_data["challengeId"], sig_hex

        # Valid federated match from https://yodelchat.com with signed challenge
        ch_id, sig_hex = _make_signed_challenge()
        with patch("yodel_django.views._fetch_cloud_handle_record", return_value={"handle": "leeward", "userPubHex": root_pub_hex}):
            r_ok = Client().post(
                "/api/auth/federate",
                data=json.dumps({
                    "handle": "leeward",
                    "deviceCertHex": cert_hex,
                    "challengeId": ch_id,
                    "signatureHex": sig_hex,
                }),
                content_type="application/json",
            )
        self.assertEqual(r_ok.status_code, 200)
        body = r_ok.json()
        self.assertEqual(body["handle"], "leeward")
        self.assertEqual(body["authMode"], "CLOUD_FEDERATED")
        claims = verify_session_token(django_settings.SECRET_KEY, body["token"])
        self.assertEqual(claims["hdl"], "leeward")
        self.assertTrue(IdentityHandle.objects.filter(handle="leeward", user_pub_hex=root_pub_hex).exists())

        # Spoofed key mismatch -> 403 KEY_COLLISION
        ch_id2, sig_hex2 = _make_signed_challenge()
        other_hex = "f" * 64
        with patch("yodel_django.views._fetch_cloud_handle_record", return_value={"handle": "leeward", "userPubHex": other_hex}):
            r_spoof = Client().post(
                "/api/auth/federate",
                data=json.dumps({
                    "handle": "leeward",
                    "deviceCertHex": cert_hex,
                    "challengeId": ch_id2,
                    "signatureHex": sig_hex2,
                }),
                content_type="application/json",
            )
        self.assertEqual(r_spoof.status_code, 403)

    def test_online_crew_netsplit_sync_flags_detached_timestamps_and_deduplicates(self):
        import time
        from django.contrib.auth import get_user_model
        from yodel_django.models import Crew, CrewMembership, ServerConfig

        User = get_user_model()
        owner = User.objects.create_superuser("leeward", "l@example.com", "strong-pass-123")
        ServerConfig.objects.create(name="Bound Corp", owner=owner, auth_mode="CLOUD_FEDERATED")
        crew = Crew.objects.create(slug="bound-corp", name="Bound Corp", crew_type=Crew.CREW_TYPE_ONLINE, owner=owner)
        CrewMembership.objects.create(crew=crew, user=owner, handle="leeward", role=CrewMembership.ROLE_OWNER)

        now_ms = int(time.time() * 1000)
        two_hours_ago_ms = now_ms - (2 * 60 * 60 * 1000)

        c = Client()
        c.force_login(owner)
        payload = {
            "bridgedBy": "LEEWARD",
            "messages": [
                {
                    "roomId": 101,
                    "senderId": 0xA001,
                    "clipId": 42,
                    "senderCallsign": "AUDREY",
                    "senderHandle": "audrey",
                    "kind": "VOICE",
                    "transcript": "Detached cluster checking in from ridge",
                    "durationMs": 3200,
                    "sentAtMs": two_hours_ago_ms,
                },
                {
                    "roomId": 101,
                    "senderId": 0xB002,
                    "clipId": 43,
                    "senderCallsign": "LEEWARD",
                    "kind": "TEXT",
                    "transcript": "Live online ping",
                    "sentAtMs": now_ms - 5000,
                },
            ],
        }
        r_sync = c.post("/api/crews/bound-corp/netsplit/sync", data=json.dumps(payload), content_type="application/json")
        self.assertEqual(r_sync.status_code, 200)
        res = r_sync.json()
        self.assertEqual(res["accepted"], 2)
        self.assertEqual(res["duplicates"], 0)
        self.assertEqual(res["detachedCount"], 1)

        # Replay same batch -> cleanly deduplicated
        r_dup = c.post("/api/crews/bound-corp/netsplit/sync", data=json.dumps(payload), content_type="application/json")
        self.assertEqual(r_dup.status_code, 200)
        self.assertEqual(r_dup.json()["accepted"], 0)
        self.assertEqual(r_dup.json()["duplicates"], 2)

        # History endpoint exposes detached flag, bridgedBy, original sentAtMs & syncedAtMs
        r_hist = c.get("/api/crews/bound-corp/messages")
        self.assertEqual(r_hist.status_code, 200)
        hist = r_hist.json()
        self.assertEqual(hist["detachedTotal"], 1)
        by_clip = {m["clipId"]: m for m in hist["messages"]}
        self.assertTrue(by_clip[42]["isDetached"])
        self.assertEqual(by_clip[42]["bridgedBy"], "LEEWARD")
        self.assertEqual(by_clip[42]["sentAtMs"], two_hours_ago_ms)
        self.assertGreaterEqual(by_clip[42]["detachedDelayMs"], 7_000_000)
        self.assertFalse(by_clip[43]["isDetached"])

    def test_tx_grant_rbac_channel_acl_and_listen_only_enforcement(self):
        from django.contrib.auth import get_user_model
        from yodel_django.models import Crew, CrewMembership, ServerConfig

        User = get_user_model()
        owner = User.objects.create_superuser("leeward", "l@example.com", "strong-pass-123")
        listener = User.objects.create_user("spectator", "sp@example.com", "spec-pass-123")
        dispatch = User.objects.create_user("dispatcher", "dp@example.com", "disp-pass-123")
        ServerConfig.objects.create(name="Bound Corp", owner=owner, auth_mode="CLOUD_FEDERATED")
        crew = Crew.objects.create(slug="bound-corp", name="Bound Corp", owner=owner, require_tx_grant=True)
        CrewMembership.objects.create(crew=crew, user=owner, handle="leeward", role=CrewMembership.ROLE_OWNER)
        CrewMembership.objects.create(crew=crew, user=listener, handle="spectator", role=CrewMembership.ROLE_MEMBER, can_tx=False)
        CrewMembership.objects.create(
            crew=crew, user=dispatch, handle="dispatcher", role=CrewMembership.ROLE_MEMBER, can_tx=True, allowed_rooms_json=[101]
        )

        # Listen-only spectator is blocked from minting a TxGrant
        c_spec = Client()
        c_spec.force_login(listener)
        r_deny = c_spec.post("/api/crews/bound-corp/tx-grant", data=json.dumps({"roomId": 101}), content_type="application/json")
        self.assertEqual(r_deny.status_code, 403)

        # Dispatcher permitted on room 101, blocked on restricted room 102
        c_disp = Client()
        c_disp.force_login(dispatch)
        r_ok = c_disp.post("/api/crews/bound-corp/tx-grant", data=json.dumps({"roomId": 101, "ttlSec": 300}), content_type="application/json")
        self.assertEqual(r_ok.status_code, 200)
        grant = r_ok.json()
        self.assertIn(".", grant["txGrant"])
        self.assertEqual(grant["expiresInSec"], 300)
        self.assertTrue(grant["claims"]["canTx"])
        r_room_deny = c_disp.post("/api/crews/bound-corp/tx-grant", data=json.dumps({"roomId": 102}), content_type="application/json")
        self.assertEqual(r_room_deny.status_code, 403)

        # Server/Owner adds dispatcher to room 102 -> now room 102 TxGrant succeeds!
        c_own = Client()
        c_own.force_login(owner)
        r_add = c_own.post(
            "/api/crews/bound-corp/rooms/102/members",
            data=json.dumps({"handle": "dispatcher", "action": "add"}),
            content_type="application/json",
        )
        self.assertEqual(r_add.status_code, 200)
        self.assertEqual(r_add.json()["allowedRooms"], [101, 102])
        r_room_ok = c_disp.post("/api/crews/bound-corp/tx-grant", data=json.dumps({"roomId": 102}), content_type="application/json")
        self.assertEqual(r_room_ok.status_code, 200)

    def test_direct_messages_with_detached_netsplit_timestamps_and_dedup(self):
        import time
        from django.contrib.auth import get_user_model

        User = get_user_model()
        lee = User.objects.create_user("leeward", "l@example.com", "lee-pass-123")
        maya = User.objects.create_user("maya", "m@example.com", "maya-pass-123")

        now_ms = int(time.time() * 1000)
        old_ms = now_ms - (90 * 60 * 1000)

        c_lee = Client()
        c_lee.force_login(lee)
        r_send = c_lee.post(
            "/api/dms/maya/messages",
            data=json.dumps({
                "clientMsgId": "dm-offline-1",
                "kind": "TEXT",
                "body": "Meet at trailhead when you get signal",
                "sentAtMs": old_ms,
            }),
            content_type="application/json",
        )
        self.assertEqual(r_send.status_code, 200)
        msg = r_send.json()["message"]
        self.assertTrue(msg["isDetached"])
        self.assertEqual(msg["sentAtMs"], old_ms)
        self.assertEqual(msg["threadKey"], "leeward:maya")

        # Duplicate clientMsgId deduplicates cleanly
        r_dup = c_lee.post(
            "/api/dms/maya/messages",
            data=json.dumps({"clientMsgId": "dm-offline-1", "body": "Meet at trailhead when you get signal", "sentAtMs": old_ms}),
            content_type="application/json",
        )
        self.assertEqual(r_dup.status_code, 200)
        self.assertTrue(r_dup.json()["duplicate"])

        # Recipient sees thread in /api/dms and message in /api/dms/leeward/messages
        c_maya = Client()
        c_maya.force_login(maya)
        r_threads = c_maya.get("/api/dms")
        self.assertEqual(r_threads.status_code, 200)
        self.assertEqual(len(r_threads.json()["threads"]), 1)
        self.assertEqual(r_threads.json()["threads"][0]["peerHandle"], "leeward")
        self.assertEqual(r_threads.json()["threads"][0]["detachedCount"], 1)


class DjangoErgoBotsAndDmFirstTests(TestCase):
    def test_bot_catalog_binding_rbac_and_dm_first_scout_assistant(self):
        import time
        from django.contrib.auth import get_user_model
        from . import bots_runtime
        from .models import ChannelBotBinding, Crew, CrewMembership, CrewMessageRecord, DirectMessage

        User = get_user_model()
        owner = User.objects.create_user("leeward", "l@example.com", "owner-pass-123")
        member = User.objects.create_user("kira", "k@example.com", "member-pass-123")
        outsider = User.objects.create_user("stranger", "s@example.com", "stranger-pass-123")

        crew = Crew.objects.create(
            slug="bound-corp",
            name="Bound Corp",
            crew_type=Crew.CREW_TYPE_ONLINE,
            owner=owner,
            passphrase="secret-boundcorp-key",
            is_public=False,
        )
        crew.members.add(owner, member)
        CrewMembership.objects.create(crew=crew, user=owner, handle="leeward", role=CrewMembership.ROLE_OWNER)
        CrewMembership.objects.create(crew=crew, user=member, handle="kira", role=CrewMembership.ROLE_MEMBER)

        c_own = Client()
        c_own.force_login(owner)
        c_mem = Client()
        c_mem.force_login(member)
        c_out = Client()
        c_out.force_login(outsider)

        # 1. Catalog discovers django-ergo bot folders (@scout and @ergo)
        r_cat = c_own.get("/api/bots")
        self.assertEqual(r_cat.status_code, 200)
        names = {b["name"] for b in r_cat.json()["bots"]}
        self.assertIn("scout", names)
        self.assertIn("ergo", names)

        # 2. Non-admin member cannot bind bots (403); Owner binds @scout as DM_ONLY with pin drop
        r_deny = c_mem.post(
            "/api/crews/bound-corp/bots",
            data=json.dumps({"botName": "scout"}),
            content_type="application/json",
        )
        self.assertEqual(r_deny.status_code, 403)

        r_bind = c_own.post(
            "/api/crews/bound-corp/bots",
            data=json.dumps({"botName": "scout", "triggerMode": "DM_ONLY", "canDropPins": True}),
            content_type="application/json",
        )
        self.assertEqual(r_bind.status_code, 200)
        self.assertEqual(r_bind.json()["binding"]["triggerMode"], ChannelBotBinding.TRIGGER_DM_ONLY)
        self.assertTrue(r_bind.json()["binding"]["canDropPins"])

        # Seed a detached crew voice transcript + a GPS pin from Kira
        now_ms = int(time.time() * 1000)
        CrewMessageRecord.objects.create(
            crew=crew,
            room_id=101,
            sender_id=0xA001,
            clip_id=77,
            sender_callsign="KIRA",
            sender_handle="kira",
            kind=CrewMessageRecord.KIND_VOICE,
            transcript="Regrouping at north ridge in ten minutes",
            lat=39.3315,
            lon=-119.8810,
            sent_at_ms=now_ms - 180_000,
            synced_at_ms=now_ms,
            is_detached=True,
        )

        # 3. Owner DMs @scout "what did I miss?" -> private DM reply with detached summary
        r_catchup = c_own.post(
            "/api/dms/scout/messages",
            data=json.dumps({"body": "What did I miss?"}),
            content_type="application/json",
        )
        self.assertEqual(r_catchup.status_code, 200)
        reply = r_catchup.json()["botReply"]
        self.assertEqual(reply["senderHandle"], "scout")
        self.assertIn("Regrouping at north ridge", reply["body"])
        self.assertIn("DETACHED", reply["body"])

        # 4. Owner DMs @scout "where is kira?" with GPS -> Haversine distance + bearing
        r_loc = c_own.post(
            "/api/dms/scout/messages",
            data=json.dumps({"body": "where is kira?", "lat": 39.3280, "lon": -119.8850}),
            content_type="application/json",
        )
        self.assertEqual(r_loc.status_code, 200)
        self.assertIn("KIRA", r_loc.json()["botReply"]["body"])
        self.assertIn("NE", r_loc.json()["botReply"]["body"])

        # 5. Owner DMs @scout "weather" (mocked Open-Meteo) + "drop a Hazard pin"
        prev_weather = bots_runtime._WEATHER_FETCHER
        try:
            bots_runtime._WEATHER_FETCHER = lambda lat, lon: {
                "ok": True,
                "tempF": 34,
                "windMph": 18,
                "gustMph": 29,
                "windDir": "SW",
                "condition": "light snow",
                "lat": lat,
                "lon": lon,
            }
            r_wx = c_own.post(
                "/api/dms/scout/messages",
                data=json.dumps({"body": "what's the weather?", "lat": 39.33, "lon": -119.88}),
                content_type="application/json",
            )
            self.assertEqual(r_wx.status_code, 200)
            self.assertIn("34°F", r_wx.json()["botReply"]["body"])
            self.assertIn("18 mph SW", r_wx.json()["botReply"]["body"])
        finally:
            bots_runtime._WEATHER_FETCHER = prev_weather

        r_pin = c_own.post(
            "/api/dms/scout/messages",
            data=json.dumps({"body": "drop a Hazard pin called Icy Turn", "lat": 39.332, "lon": -119.882}),
            content_type="application/json",
        )
        self.assertEqual(r_pin.status_code, 200)
        self.assertIn("Icy Turn", r_pin.json()["botReply"]["body"])
        self.assertTrue(CrewMessageRecord.objects.filter(crew=crew, kind=CrewMessageRecord.KIND_PIN, pin_label="Icy Turn").exists())

        # 6. Outsider DMing @scout CANNOT see private Bound Corp messages!
        r_leak = c_out.post(
            "/api/dms/scout/messages",
            data=json.dumps({"body": "what did I miss?"}),
            content_type="application/json",
        )
        self.assertEqual(r_leak.status_code, 200)
        self.assertNotIn("north ridge", r_leak.json()["botReply"]["body"])
        self.assertIn("not enabled on any crew you belong to", r_leak.json()["botReply"]["body"])

        # 7. @ergo bridge denies outsiders / unbound users (F-BOT-001) and works once bound to crew
        prev_ergo = bots_runtime._ERGONAUT_CALLER
        try:
            def _fake_ergo(method, path, payload=None):
                if method == "GET" and path == "/api/v1/bots":
                    return {"ok": True, "data": {"bots": [{"name": "boundcorp", "description": "CoS"}, {"name": "kitchen", "description": "Home"}]}}
                if method == "POST" and path == "/api/v1/bots/kitchen/threads":
                    return {"ok": True, "data": {"reply": "Added oat milk to your grocery list."}}
                return {"ok": False, "error": "unexpected"}

            bots_runtime._ERGONAUT_CALLER = _fake_ergo
            r_ergo_denied = c_out.post("/api/dms/ergo/messages", data=json.dumps({"body": "list bots"}), content_type="application/json")
            self.assertEqual(r_ergo_denied.status_code, 200)
            self.assertIn("Access denied", r_ergo_denied.json()["botReply"]["body"])

            # Owner binds @ergo to bound-corp crew -> authorized members can now use @ergo
            r_bind_ergo = c_own.post(
                "/api/crews/bound-corp/bots",
                data=json.dumps({"botName": "ergo", "triggerMode": "DM_ONLY", "replyMode": "CAPTION_ONLY"}),
                content_type="application/json",
            )
            self.assertEqual(r_bind_ergo.status_code, 200)

            r_ergo_list = c_own.post("/api/dms/ergo/messages", data=json.dumps({"body": "list bots"}), content_type="application/json")
            self.assertEqual(r_ergo_list.status_code, 200)
            self.assertIn("@boundcorp", r_ergo_list.json()["botReply"]["body"])

            r_ergo_ask = c_own.post("/api/dms/ergo/messages", data=json.dumps({"body": "ask kitchen add oat milk"}), content_type="application/json")
            self.assertEqual(r_ergo_ask.status_code, 200)
            self.assertIn("Added oat milk", r_ergo_ask.json()["botReply"]["body"])
        finally:
            bots_runtime._ERGONAUT_CALLER = prev_ergo

        # 8. Owner can remove bot binding via DELETE
        r_del = c_own.delete("/api/crews/bound-corp/bots/scout")
        self.assertEqual(r_del.status_code, 200)
        self.assertEqual(DirectMessage.objects.filter(sender_handle="scout", recipient_handle="leeward").count(), 4)

    def test_online_crew_archive_persists_live_voice_text_and_pins(self):
        import yodel_base
        from django.contrib.auth import get_user_model
        from yodel_django.crew_archive import OnlineCrewArchiver
        from yodel_django.models import Crew, CrewMessageRecord

        User = get_user_model()
        owner = User.objects.create_user("leeward", "lee@example.com", "pass123456")
        online = Crew.objects.create(
            slug="bound-corp",
            name="Bound Corp",
            crew_type=Crew.CREW_TYPE_ONLINE,
            owner=owner,
            passphrase="hosted-online-secret",
        )
        offgrid = Crew.objects.create(
            slug="trail-rf",
            name="Trail RF",
            crew_type=Crew.CREW_TYPE_OFF_GRID,
            owner=owner,
            passphrase="blind-offgrid-secret",
        )
        arch = OnlineCrewArchiver()
        self.assertEqual(arch.sync_from_db(), 1)

        online_topic = yodel_base.compute_crew_topic_hex(online.passphrase)
        offgrid_topic = yodel_base.compute_crew_topic_hex(offgrid.passphrase)

        # 1. BEACON populates sender callsign
        raw_cs = b"LEEWARD"
        beacon_pl = struct.pack(">BB", 98, len(raw_cs)) + raw_cs + struct.pack(">B", 0)
        w_beacon = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_BEACON, 101, 0x1234, 0, beacon_pl, 1)
        arch.process_wire_sync(online_topic, w_beacon)

        # 2. CLIP_END -> CLIP_TRANSCRIPT merges into 1 persisted VOICE record with transcript
        end_pl = struct.pack(">BHH", yodel_base.CODEC_OPUS_8K, 25, 1500)
        w_end = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_CLIP_END, 101, 0x1234, 42, end_pl, 2)
        self.assertTrue(arch.process_wire_sync(online_topic, w_end))

        tr_bytes = b"Testing live persistence on main"
        tr_pl = struct.pack(">B", len(tr_bytes)) + tr_bytes
        w_tr = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_CLIP_TRANSCRIPT, 101, 0x1234, 42, tr_pl, 3)
        self.assertTrue(arch.process_wire_sync(online_topic, w_tr))

        # 3. Standalone TEXT clip
        txt_bytes = b"Meet at staging in 5"
        w_txt = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_CLIP_TRANSCRIPT, 101, 0x1234, 43, struct.pack(">B", len(txt_bytes)) + txt_bytes, 4)
        self.assertTrue(arch.process_wire_sync(online_topic, w_txt))

        # 4. 2x resilient PIN deduplicates cleanly
        pin_lbl = b"Base Camp"
        pin_pl = struct.pack(">iihB", int(39.53 * 1e7), int(-119.81 * 1e7), 1400, len(pin_lbl)) + pin_lbl
        w_pin1 = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_LOCATION_PIN, 101, 0x1234, 0, pin_pl, 5)
        w_pin2 = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_LOCATION_PIN, 101, 0x1234, 0, pin_pl, 6)
        self.assertTrue(arch.process_wire_sync(online_topic, w_pin1))
        self.assertFalse(arch.process_wire_sync(online_topic, w_pin2))

        # 5. Off-grid blind-relay topic is NEVER archived
        w_blind = yodel_base.seal_packet(offgrid.passphrase, yodel_base.TYPE_CLIP_TRANSCRIPT, 101, 0x9999, 7, struct.pack(">B", 5) + b"blind", 7)
        self.assertFalse(arch.process_wire_sync(offgrid_topic, w_blind))

        recs = list(CrewMessageRecord.objects.filter(crew=online).order_by("clip_id"))
        self.assertEqual(len(recs), 3)
        voice_rec = CrewMessageRecord.objects.get(crew=online, clip_id=42)
        self.assertEqual(voice_rec.kind, CrewMessageRecord.KIND_VOICE)
        self.assertEqual(voice_rec.sender_callsign, "LEEWARD")
        self.assertEqual(voice_rec.duration_ms, 1500)
        self.assertEqual(voice_rec.transcript, "Testing live persistence on main")

        text_rec = CrewMessageRecord.objects.get(crew=online, clip_id=43)
        self.assertEqual(text_rec.kind, CrewMessageRecord.KIND_TEXT)
        self.assertEqual(text_rec.transcript, "Meet at staging in 5")

        pin_rec = CrewMessageRecord.objects.get(crew=online, kind=CrewMessageRecord.KIND_PIN)
        self.assertEqual(pin_rec.pin_label, "Base Camp")
        self.assertAlmostEqual(pin_rec.lat, 39.53, places=2)
        self.assertEqual(CrewMessageRecord.objects.filter(crew=offgrid).count(), 0)

    def test_fast_openai_stt_api_and_hosted_online_crew_subscription(self):
        import io
        import math
        import wave
        import yodel_base
        from django.contrib.auth import get_user_model
        from yodel_django.background_stt import BackgroundSttBot
        from yodel_django.models import Crew

        # Generate 0.6s 440Hz tone @ 48 kHz mono int16 PCM (non-silent speech proxy)
        sr = 48000
        n_samples = int(sr * 0.6)
        pcm48k = struct.pack(
            f"<{n_samples}h",
            *[int(12000 * math.sin(2 * math.pi * 440 * i / sr)) for i in range(n_samples)],
        )

        captured = {}
        stt = yodel_base.LocalSttEngine()
        stt.api_model = "gpt-4o-mini-transcribe"

        def _fake_openai(wav_bytes: bytes, model: str) -> str:
            captured["model"] = model
            with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
                captured["channels"] = wf.getnchannels()
                captured["rate"] = wf.getframerate()
                captured["width"] = wf.getsampwidth()
            return "Copy that, rolling into staging."

        stt._api_transcriber = _fake_openai
        stt.preload()
        self.assertTrue(stt.fast_api_enabled)
        self.assertEqual(stt.status, "ready:api:gpt-4o-mini-transcribe")
        info = stt.provider_info()
        self.assertTrue(info["fast"])
        self.assertEqual(info["mode"], "api")

        res = stt.transcribe_pcm48k(pcm48k)
        self.assertIsNotNone(res)
        self.assertFalse(res["unclear"])
        self.assertEqual(res["provider"], "api")
        self.assertEqual(res["text"], "Copy that, rolling into staging.")
        self.assertEqual(captured, {"model": "gpt-4o-mini-transcribe", "channels": 1, "rate": 16000, "width": 2})

        # Verify BackgroundSttBot auto-subscribes hosted ONLINE crews when enabled, leaving OFF_GRID blind
        User = get_user_model()
        owner = User.objects.create_user("stt_owner", "stt@example.com", "pass123456")
        c_online = Crew.objects.create(slug="hosted-ops", name="Hosted Ops", crew_type=Crew.CREW_TYPE_ONLINE, owner=owner, passphrase="online-stt-key")
        c_offgrid = Crew.objects.create(slug="rf-only", name="RF Only", crew_type=Crew.CREW_TYPE_OFF_GRID, owner=owner, passphrase="offgrid-blind-key")

        bot = BackgroundSttBot(grace_sec=0.0)
        count = bot.sync_from_django_db(None, include_hosted_online=True)
        self.assertEqual(count, 1)
        self.assertTrue(bot.is_topic_active(yodel_base.compute_crew_topic_hex(c_online.passphrase)))
        self.assertFalse(bot.is_topic_active(yodel_base.compute_crew_topic_hex(c_offgrid.passphrase)))

    def test_online_crew_voice_clip_audio_archive_and_wav_replay(self):
        import io
        import math
        import wave
        import yodel_base
        from django.contrib.auth import get_user_model
        from yodel_django.crew_archive import (
            OnlineCrewArchiver,
            has_clip_audio,
            unpack_clip_audio_b64,
        )
        from yodel_django.models import Crew, CrewMembership, CrewMessageRecord, ServerConfig

        cfg, _ = ServerConfig.objects.get_or_create(pk=1)
        cfg.auth_mode = ServerConfig.AUTH_MODE_LOCAL_ACCOUNTS
        cfg.save()

        User = get_user_model()
        owner = User.objects.create_user("replay_owner", "replay@example.com", "pass123456")
        stranger = User.objects.create_user("replay_stranger", "stranger@example.com", "pass123456")
        online = Crew.objects.create(
            slug="replay-ops",
            name="Replay Ops",
            crew_type=Crew.CREW_TYPE_ONLINE,
            owner=owner,
            passphrase="replay-secret-passphrase",
            is_public=False,
        )
        CrewMembership.objects.create(crew=online, user=owner, handle="replay_owner", role=CrewMembership.ROLE_OWNER)

        arch = OnlineCrewArchiver()
        arch.sync_from_db()
        topic = yodel_base.compute_crew_topic_hex(online.passphrase)

        # Synthesize 3 x 60 ms frames (2880 samples @ 48 kHz each) and encode with real libopus if available,
        # otherwise test envelope packing directly with synthetic Opus frame bytes.
        enc = yodel_base.OPUS.new_encoder(8000)
        raw_frames = []
        for fidx in range(3):
            if enc is not None:
                pcm60 = struct.pack(
                    "<2880h",
                    *[int(10000 * math.sin(2 * math.pi * 440 * (fidx * 2880 + i) / 48000)) for i in range(2880)],
                )
                opus_bytes = yodel_base.OPUS.encode_60ms(enc, pcm60)
                self.assertTrue(len(opus_bytes) > 4)
            else:
                opus_bytes = b"\xf8\xff\xfe" + bytes([fidx]) * 24
            raw_frames.append(opus_bytes)
            frame_payload = struct.pack(">BHB", yodel_base.CODEC_OPUS_8K, fidx, 0) + opus_bytes
            w_frame = yodel_base.seal_packet(online.passphrase, yodel_base.TYPE_CLIP_FRAME, 101, 0x1234, 77, frame_payload, 10 + fidx)
            self.assertTrue(arch.process_wire_sync(topic, w_frame))
        if enc is not None:
            yodel_base.OPUS.destroy_encoder(enc)

        w_end = yodel_base.seal_packet(
            online.passphrase,
            yodel_base.TYPE_CLIP_END,
            101,
            0x1234,
            77,
            struct.pack(">BHH", yodel_base.CODEC_OPUS_8K, 3, 180),
            99,
        )
        self.assertTrue(arch.process_wire_sync(topic, w_end))

        rec = CrewMessageRecord.objects.get(crew=online, clip_id=77)
        self.assertTrue(has_clip_audio(rec.wire_b64))
        unpacked = unpack_clip_audio_b64(rec.wire_b64)
        self.assertIsNotNone(unpacked)
        self.assertEqual(unpacked[0], yodel_base.CODEC_OPUS_8K)
        self.assertEqual(unpacked[1], raw_frames)

        # Unauthenticated gets 401
        r_unauth = self.client.get(f"/api/crews/{online.slug}/messages/{rec.id}/audio")
        self.assertEqual(r_unauth.status_code, 401)

        # Non-member gets 403
        self.client.force_login(stranger)
        r_forbid = self.client.get(f"/api/crews/{online.slug}/messages/{rec.id}/audio")
        self.assertEqual(r_forbid.status_code, 403)

        # Authorized member sees hasAudio + audioUrl on message list
        self.client.force_login(owner)
        r_list = self.client.get(f"/api/crews/{online.slug}/messages")
        self.assertEqual(r_list.status_code, 200)
        msg = r_list.json()["messages"][0]
        self.assertTrue(msg["hasAudio"])
        self.assertEqual(msg["audioUrl"], f"/api/crews/{online.slug}/messages/{rec.id}/audio")

        # When libopus is installed, /audio streams valid 48 kHz mono WAV
        if yodel_base.OPUS.available:
            r_audio = self.client.get(msg["audioUrl"])
            self.assertEqual(r_audio.status_code, 200)
            self.assertEqual(r_audio["Content-Type"], "audio/wav")
            with wave.open(io.BytesIO(r_audio.content), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertEqual(wf.getsampwidth(), 2)
                self.assertEqual(wf.getframerate(), 48000)
                self.assertEqual(wf.getnframes(), 3 * 2880)
