from django.conf import settings
from django.db import models


class ServerConfig(models.Model):
    """Singleton server-level configuration & owner."""

    name = models.CharField(max_length=64, default="Yodel Base")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_yodel_servers",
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
