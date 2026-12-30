from django.contrib import admin
from .models import Crew, CrewRosterEpoch, EnrollmentToken, IdentityHandle, ServerConfig


@admin.register(ServerConfig)
class ServerConfigAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "auth_mode", "require_browser_auth", "allow_public_crews", "stt_model", "updated_at")


@admin.register(Crew)
class CrewAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "owner", "is_public", "updated_at")
    list_filter = ("is_public",)
    search_fields = ("name", "slug", "owner__username")
    filter_horizontal = ("members",)


@admin.register(IdentityHandle)
class IdentityHandleAdmin(admin.ModelAdmin):
    list_display = ("handle", "user_pub_hex", "django_user", "updated_at")
    search_fields = ("handle", "user_pub_hex")


@admin.register(CrewRosterEpoch)
class CrewRosterEpochAdmin(admin.ModelAdmin):
    list_display = ("crew", "key_epoch", "bot_stt_invited", "owner_pub_hex", "updated_at")
    list_filter = ("bot_stt_invited",)


@admin.register(EnrollmentToken)
class EnrollmentTokenAdmin(admin.ModelAdmin):
    list_display = ("django_user", "label", "used", "expires_at", "bound_user_pub_hex", "created_at")
    list_filter = ("used",)
    search_fields = ("django_user__username", "label", "bound_user_pub_hex")
