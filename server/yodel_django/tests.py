"""End-to-end Django tests for Yodel Auth & Identity v3 (`docs/auth-and-identity.md`)."""

from __future__ import annotations

import base64
import json
import os
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from django.test import Client, TestCase, override_settings

from . import views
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
        self.override = override_settings(DATA_DIR=self.data_dir)
        self.override.enable()
        self.client = Client()
        self.crew = Crew.objects.create(slug="alpha-crew", name="Alpha Crew", passphrase="open-mesh")

    def tearDown(self):
        self.override.disable()
        views._BOT_IDENTITY = None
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
