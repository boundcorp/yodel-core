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
