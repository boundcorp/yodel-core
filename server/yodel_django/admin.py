from django.contrib import admin
from .models import (
    ChannelBotBinding,
    Crew,
    CrewInvite,
    CrewMembership,
    CrewMessageRecord,
    CrewRosterEpoch,
    DirectMessage,
    EnrollmentToken,
    IdentityHandle,
    ServerConfig,
)


@admin.register(ServerConfig)
class ServerConfigAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "auth_mode", "cloud_issuer_url", "require_browser_auth", "allow_public_crews", "stt_model", "updated_at")


@admin.register(Crew)
class CrewAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "crew_type", "owner", "is_public", "updated_at")
    list_filter = ("crew_type", "is_public")
    search_fields = ("name", "slug", "owner__username")
    filter_horizontal = ("members",)


@admin.register(CrewMembership)
class CrewMembershipAdmin(admin.ModelAdmin):
    list_display = ("crew", "user", "handle", "role", "can_tx", "joined_at")
    list_filter = ("role", "can_tx", "crew")
    search_fields = ("handle", "user__username", "user_pub_hex")


@admin.register(DirectMessage)
class DirectMessageAdmin(admin.ModelAdmin):
    list_display = ("thread_key", "sender_handle", "recipient_handle", "kind", "is_detached", "sent_at_ms", "synced_at_ms")
    list_filter = ("is_detached", "kind")
    search_fields = ("thread_key", "sender_handle", "recipient_handle", "body")


@admin.register(CrewInvite)
class CrewInviteAdmin(admin.ModelAdmin):
    list_display = ("code", "crew", "role", "uses", "max_uses", "revoked", "expires_at", "created_at")
    list_filter = ("revoked", "role", "crew")
    search_fields = ("code", "label", "crew__slug")


@admin.register(CrewMessageRecord)
class CrewMessageRecordAdmin(admin.ModelAdmin):
    list_display = ("crew", "room_id", "sender_callsign", "kind", "is_detached", "bridged_by", "sent_at_ms", "synced_at_ms")
    list_filter = ("is_detached", "kind", "crew")
    search_fields = ("sender_callsign", "sender_handle", "transcript", "bridged_by")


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


@admin.register(ChannelBotBinding)
class ChannelBotBindingAdmin(admin.ModelAdmin):
    list_display = ("crew", "bot_name", "trigger_mode", "reply_mode", "can_drop_pins", "can_tx_channel", "enabled", "updated_at")
    list_filter = ("enabled", "trigger_mode", "reply_mode", "crew")
    search_fields = ("bot_name", "display_name", "crew__slug")
