from django.conf import settings
from django.db import models


class ServerConfig(models.Model):
    """Singleton server-level configuration, owner, and sovereign Auth v2 mode."""

    AUTH_MODE_OPEN_KEYPAIR = "OPEN_KEYPAIR"
    AUTH_MODE_LOCAL_ACCOUNTS = "LOCAL_ACCOUNTS"
    AUTH_MODE_CLOUD_FEDERATED = "CLOUD_FEDERATED"
    AUTH_MODE_CHOICES = [
        (AUTH_MODE_OPEN_KEYPAIR, "Open Keypair (Home / Trail Crew Base)"),
        (AUTH_MODE_LOCAL_ACCOUNTS, "Local Django Accounts (Air-Gapped Org / Dispatch)"),
        (AUTH_MODE_CLOUD_FEDERATED, "Yodel Cloud Federated (Optional Cloud SSO)"),
    ]

    name = models.CharField(max_length=64, default="Yodel Base")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_yodel_servers",
    )
    auth_mode = models.CharField(
        max_length=24,
        choices=AUTH_MODE_CHOICES,
        default=AUTH_MODE_OPEN_KEYPAIR,
        help_text="Controls /ws access & phone enrollment policy for this server.",
    )
    cloud_issuer_url = models.CharField(
        max_length=255,
        blank=True,
        default="https://yodelchat.com",
        help_text="Trusted Yodel Cloud issuer URL when auth_mode=CLOUD_FEDERATED.",
    )
    require_browser_auth = models.BooleanField(default=True)
    allow_registration = models.BooleanField(default=False)
    allow_public_crews = models.BooleanField(default=True)
    stt_model = models.CharField(max_length=32, default="small.en")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Server Configuration"
        verbose_name_plural = "Server Configuration"

    def __str__(self) -> str:
        owner_name = self.owner.username if self.owner else "unassigned"
        return f"{self.name} (owner: {owner_name})"


class Crew(models.Model):
    """Top-level Crew hosted on this Yodel Base server with an explicit owner, type (OFF_GRID vs ONLINE) & visibility."""

    CREW_TYPE_OFF_GRID = "OFF_GRID"
    CREW_TYPE_ONLINE = "ONLINE"
    CREW_TYPE_CHOICES = [
        (CREW_TYPE_ONLINE, "Online Crew (Server-Managed Auth, RBAC & Netsplit Sync)"),
        (CREW_TYPE_OFF_GRID, "Off-Grid Crew (Key-Only RF/QR)"),
    ]

    slug = models.SlugField(max_length=48, unique=True)
    name = models.CharField(max_length=64)
    crew_type = models.CharField(
        max_length=16,
        choices=CREW_TYPE_CHOICES,
        default=CREW_TYPE_ONLINE,
        help_text="ONLINE crews use server RBAC, invites & netsplit sync; OFF_GRID crews use shared keys only.",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_yodel_crews",
    )
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        blank=True,
        related_name="yodel_crews",
    )
    passphrase = models.CharField(max_length=128, default="open-mesh")
    is_public = models.BooleanField(
        default=False,
        help_text="Private by default (crew-only). When enabled, all channels in this crew are publicly listed on this server.",
    )
    require_tx_grant = models.BooleanField(
        default=False,
        help_text="When enabled, transmitting requires an active can_tx RBAC check & short-lived signed TxGrant lease.",
    )
    rooms_json = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        vis = "PUBLIC" if self.is_public else "PRIVATE"
        owner_name = self.owner.username if self.owner else "unassigned"
        return f"{self.name} [{vis}] (owner: {owner_name})"

    def rooms_list(self) -> list:
        if isinstance(self.rooms_json, list) and self.rooms_json:
            return self.rooms_json
        return [
            {"id": 101, "name": "#MAIN"},
            {"id": 102, "name": "#SQUAD"},
            {"id": 103, "name": "#CAMP"},
            {"id": 104, "name": "#LONG-RANGE"},
        ]


class IdentityHandle(models.Model):
    """Optional server-unique @handle bound cryptographically to a userEd25519 public key (Q1/Q5)."""

    handle = models.CharField(max_length=32, unique=True)
    user_pub_hex = models.CharField(max_length=64, db_index=True)
    django_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="yodel_handles",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"@{self.handle} ({self.user_pub_hex[:8]}…)"


class AuthChallenge(models.Model):
    """Single-use 32-byte Ed25519 challenge nonce for passwordless client auth (Q6)."""

    challenge_id = models.CharField(max_length=36, unique=True)
    nonce_hex = models.CharField(max_length=64)
    user_pub_hex = models.CharField(max_length=64)
    device_pub_hex = models.CharField(max_length=64)
    device_id = models.IntegerField(default=0)
    expires_at = models.DateTimeField()
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class PairingSession(models.Model):
    """Ephemeral WhatsApp Web–style QR device pairing session (Q2). Server never sees plaintext crew keys."""

    session_id = models.CharField(max_length=36, unique=True)
    browser_ed25519_pub_hex = models.CharField(max_length=64)
    browser_x25519_pub_hex = models.CharField(max_length=64)
    browser_label = models.CharField(max_length=64, default="Browser")
    status = models.CharField(max_length=16, default="PENDING")  # PENDING | APPROVED | CONSUMED
    user_pub_hex = models.CharField(max_length=64, blank=True, default="")
    device_id = models.IntegerField(default=0)
    device_cert_hex = models.TextField(blank=True, default="")
    sealed_crew_bundle_b64 = models.TextField(blank=True, default="")
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)


class CrewRosterEpoch(models.Model):
    """
    MLS-lite epoch-rotated Crew Roster signed by the Crew Owner's Ed25519 key (Q3/Q4).
    Server stays blind by default; `bot_stt_invited` is True ONLY when the server's
    `botEd25519` key appears as role=BOT_STT (and unrevoked) in the verified signed roster.
    """

    crew = models.OneToOneField(Crew, on_delete=models.CASCADE, related_name="roster_state")
    owner_pub_hex = models.CharField(max_length=64)
    key_epoch = models.PositiveIntegerField(default=1)
    roster_json = models.JSONField(default=dict)
    owner_sig_hex = models.CharField(max_length=128)
    sealed_epoch_keys_json = models.JSONField(default=dict)
    bot_stt_invited = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        bot_tag = " [BOT_STT ON]" if self.bot_stt_invited else " [BLIND]"
        return f"{self.crew.slug} epoch={self.key_epoch}{bot_tag}"


class EnrollmentToken(models.Model):
    """
    One-time admin-issued enrollment token binding a phone's userEd25519 root key
    to a local Django User on air-gapped LOCAL_ACCOUNTS servers (zero Cloud sync).
    """

    token = models.CharField(max_length=64, unique=True)
    django_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="yodel_enrollment_tokens",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_yodel_enrollment_tokens",
    )
    label = models.CharField(max_length=64, blank=True, default="")
    expires_at = models.DateTimeField()
    used = models.BooleanField(default=False)
    bound_user_pub_hex = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        state = "USED" if self.used else "ACTIVE"
        return f"Enroll({self.django_user.username}) [{state}]"


class CrewMembership(models.Model):
    """Discord-style server-managed RBAC membership for Online Crews (supports local & Cloud-federated identities)."""

    ROLE_OWNER = "OWNER"
    ROLE_ADMIN = "ADMIN"
    ROLE_MEMBER = "MEMBER"
    ROLE_CHOICES = [
        (ROLE_OWNER, "Crew Owner"),
        (ROLE_ADMIN, "Admin / Moderator"),
        (ROLE_MEMBER, "Member"),
    ]

    crew = models.ForeignKey(Crew, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="crew_memberships",
    )
    handle = models.CharField(max_length=32, blank=True, default="", db_index=True)
    user_pub_hex = models.CharField(max_length=64, blank=True, default="", db_index=True)
    role = models.CharField(max_length=16, choices=ROLE_CHOICES, default=ROLE_MEMBER)
    can_tx = models.BooleanField(
        default=True,
        help_text="When False, member is listen-only (spectator / stage listener) and blocked from TX grants.",
    )
    allowed_rooms_json = models.JSONField(
        default=list,
        blank=True,
        help_text="Empty list = access to all rooms in crew; non-empty = explicit list of permitted room IDs.",
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="issued_crew_memberships",
    )
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["crew", "role", "joined_at"]

    def __str__(self) -> str:
        who = f"@{self.handle}" if self.handle else (self.user.username if self.user else self.user_pub_hex[:8])
        return f"{self.crew.slug}: {who} [{self.role}]"


class CrewInvite(models.Model):
    """Server-managed revocable & expiring invite code for Online Crews (Discord-style RBAC)."""

    code = models.CharField(max_length=32, unique=True, db_index=True)
    crew = models.ForeignKey(Crew, on_delete=models.CASCADE, related_name="invites")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_crew_invites",
    )
    role = models.CharField(
        max_length=16,
        choices=CrewMembership.ROLE_CHOICES,
        default=CrewMembership.ROLE_MEMBER,
    )
    label = models.CharField(max_length=64, blank=True, default="")
    max_uses = models.PositiveIntegerField(default=0, help_text="0 = unlimited uses until revoked/expired.")
    uses = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(null=True, blank=True)
    revoked = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Invite({self.code} -> {self.crew.slug}, uses={self.uses}/{self.max_uses or '∞'})"


class CrewMessageRecord(models.Model):
    """
    Persistent message & netsplit reconciliation record for Online Crews.
    Preserves both original send time (`sent_at_ms`) and server sync time (`synced_at_ms`)
    so detached RF clusters merge visibly with `DETACHED · Sent X -> Synced Y` provenance.
    """

    KIND_VOICE = "VOICE"
    KIND_TEXT = "TEXT"
    KIND_PIN = "PIN"
    KIND_CHOICES = [
        (KIND_VOICE, "Voice Clip"),
        (KIND_TEXT, "Text Message"),
        (KIND_PIN, "Rally Pin"),
    ]

    crew = models.ForeignKey(Crew, on_delete=models.CASCADE, related_name="messages")
    room_id = models.PositiveIntegerField(default=101)
    sender_id = models.PositiveIntegerField(default=0)
    clip_id = models.PositiveIntegerField(default=0)
    sender_callsign = models.CharField(max_length=32, default="CREW")
    sender_handle = models.CharField(max_length=32, blank=True, default="")
    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default=KIND_VOICE)
    transcript = models.TextField(blank=True, default="")
    duration_ms = models.PositiveIntegerField(default=0)
    lat = models.FloatField(null=True, blank=True)
    lon = models.FloatField(null=True, blank=True)
    pin_label = models.CharField(max_length=64, blank=True, default="")
    wire_b64 = models.TextField(blank=True, default="")
    sent_at_ms = models.BigIntegerField(db_index=True)
    synced_at_ms = models.BigIntegerField(db_index=True)
    is_detached = models.BooleanField(default=False, db_index=True)
    bridged_by = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-sent_at_ms"]
        unique_together = [("crew", "room_id", "sender_id", "clip_id")]

    def to_dict(self) -> dict:
        has_audio = bool(self.wire_b64 and self.wire_b64.startswith("WUNBMQ"))
        return {
            "id": self.id,
            "crewSlug": self.crew.slug,
            "roomId": self.room_id,
            "senderId": self.sender_id,
            "clipId": self.clip_id,
            "senderCallsign": self.sender_callsign,
            "senderHandle": self.sender_handle or None,
            "kind": self.kind,
            "transcript": self.transcript,
            "durationMs": self.duration_ms,
            "hasAudio": has_audio,
            "audioUrl": f"/api/crews/{self.crew.slug}/messages/{self.id}/audio" if has_audio else None,
            "lat": self.lat,
            "lon": self.lon,
            "pinLabel": self.pin_label or None,
            "sentAtMs": self.sent_at_ms,
            "syncedAtMs": self.synced_at_ms,
            "isDetached": self.is_detached,
            "detachedDelayMs": max(0, self.synced_at_ms - self.sent_at_ms),
            "bridgedBy": self.bridged_by or None,
        }


class DirectMessage(models.Model):
    """
    1:1 Direct Message (DM) between two authenticated handles, with first-class Detached Netsplit timestamps.
    """

    KIND_VOICE = "VOICE"
    KIND_TEXT = "TEXT"
    KIND_PIN = "PIN"
    KIND_CHOICES = [
        (KIND_VOICE, "Voice DM"),
        (KIND_TEXT, "Text DM"),
        (KIND_PIN, "Location Pin DM"),
    ]

    thread_key = models.CharField(max_length=80, db_index=True)
    sender_handle = models.CharField(max_length=32, db_index=True)
    recipient_handle = models.CharField(max_length=32, db_index=True)
    sender_callsign = models.CharField(max_length=32, default="USER")
    client_msg_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default=KIND_TEXT)
    body = models.TextField(blank=True, default="")
    duration_ms = models.PositiveIntegerField(default=0)
    wire_b64 = models.TextField(blank=True, default="")
    sent_at_ms = models.BigIntegerField(db_index=True)
    synced_at_ms = models.BigIntegerField(db_index=True)
    is_detached = models.BooleanField(default=False, db_index=True)
    bridged_by = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-sent_at_ms"]

    @staticmethod
    def make_thread_key(handle_a: str, handle_b: str) -> str:
        a = handle_a.strip().lower().lstrip("@")
        b = handle_b.strip().lower().lstrip("@")
        return ":".join(sorted([a, b]))

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "threadKey": self.thread_key,
            "senderHandle": self.sender_handle,
            "recipientHandle": self.recipient_handle,
            "senderCallsign": self.sender_callsign,
            "clientMsgId": self.client_msg_id or None,
            "kind": self.kind,
            "body": self.body,
            "durationMs": self.duration_ms,
            "sentAtMs": self.sent_at_ms,
            "syncedAtMs": self.synced_at_ms,
            "isDetached": self.is_detached,
            "detachedDelayMs": max(0, self.synced_at_ms - self.sent_at_ms),
            "bridgedBy": self.bridged_by or None,
        }


class ChannelBotBinding(models.Model):
    """
    Explicit opt-in binding of a django-ergo bot (e.g. @scout, @ergo) to a Yodel Crew.
    Defaults to DM_ONLY so personal queries ('weather', 'where is Dad', 'what did I miss')
    stay in private 1:1 DMs without clogging shared radio channels.
    """

    TRIGGER_DM_ONLY = "DM_ONLY"
    TRIGGER_WAKE_MENTION = "WAKE_MENTION"
    TRIGGER_DEDICATED_ROOM = "DEDICATED_ROOM"
    TRIGGER_PASSIVE_WATCH = "PASSIVE_WATCH"
    TRIGGER_CHOICES = [
        (TRIGGER_DM_ONLY, "1:1 DM Only (Passive Crew Context)"),
        (TRIGGER_WAKE_MENTION, "Channel Wake / Mention"),
        (TRIGGER_DEDICATED_ROOM, "Dedicated Bot Room"),
        (TRIGGER_PASSIVE_WATCH, "Passive Watch & Scheduled Alerts"),
    ]

    REPLY_VOICE_AND_CAPTION = "VOICE_AND_CAPTION"
    REPLY_CAPTION_ONLY = "CAPTION_ONLY"
    REPLY_SILENT = "SILENT"
    REPLY_CHOICES = [
        (REPLY_VOICE_AND_CAPTION, "Short Voice + Caption"),
        (REPLY_CAPTION_ONLY, "Caption & Pins Only"),
        (REPLY_SILENT, "Silent Logging Only"),
    ]

    crew = models.ForeignKey(Crew, on_delete=models.CASCADE, related_name="bot_bindings")
    bot_name = models.CharField(max_length=32, db_index=True)
    display_name = models.CharField(max_length=64, default="Yodel Bot")
    trigger_mode = models.CharField(max_length=24, choices=TRIGGER_CHOICES, default=TRIGGER_DM_ONLY)
    reply_mode = models.CharField(max_length=24, choices=REPLY_CHOICES, default=REPLY_CAPTION_ONLY)
    wake_phrase = models.CharField(max_length=64, blank=True, default="")
    allowed_rooms_json = models.JSONField(
        default=list,
        blank=True,
        help_text="Empty list = read context from all rooms in this crew; non-empty = restricted room IDs.",
    )
    can_drop_pins = models.BooleanField(default=False)
    can_tx_channel = models.BooleanField(default=False)
    can_tx_lora = models.BooleanField(default=False)
    enabled = models.BooleanField(default=True)
    config_json = models.JSONField(default=dict, blank=True)
    added_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="added_yodel_bot_bindings",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["crew", "bot_name"]
        unique_together = [("crew", "bot_name")]

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "crewSlug": self.crew.slug,
            "botName": self.bot_name,
            "handle": f"@{self.bot_name}",
            "displayName": self.display_name,
            "triggerMode": self.trigger_mode,
            "replyMode": self.reply_mode,
            "wakePhrase": self.wake_phrase or f"Hey {self.bot_name.title()}",
            "allowedRooms": list(self.allowed_rooms_json or []),
            "canDropPins": self.can_drop_pins,
            "canTxChannel": self.can_tx_channel,
            "canTxLora": self.can_tx_lora,
            "enabled": self.enabled,
            "config": dict(self.config_json or {}),
        }

    def __str__(self) -> str:
        state = "ON" if self.enabled else "OFF"
        return f"@{self.bot_name} -> {self.crew.slug} [{self.trigger_mode}/{state}]"
