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
        default="https://cloud.yodelchat.com",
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
    """Top-level Crew hosted on this Yodel Base server with an explicit owner & Private/Public visibility."""

    slug = models.SlugField(max_length=48, unique=True)
    name = models.CharField(max_length=64)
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
