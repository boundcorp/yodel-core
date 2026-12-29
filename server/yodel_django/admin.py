from django.contrib import admin
from .models import Crew, ServerConfig


@admin.register(ServerConfig)
class ServerConfigAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "require_browser_auth", "allow_public_crews", "stt_model", "updated_at")


@admin.register(Crew)
class CrewAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "owner", "is_public", "updated_at")
    list_filter = ("is_public",)
    search_fields = ("name", "slug", "owner__username")
    filter_horizontal = ("members",)
