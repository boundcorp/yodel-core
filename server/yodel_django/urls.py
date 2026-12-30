from django.contrib import admin
from django.urls import path

from . import views

urlpatterns = [
    path("admin/", admin.site.urls),
    path("login/", views.login_view, name="login"),
    path("register/", views.register_view, name="register"),
    path("logout/", views.logout_view, name="logout"),
    path("healthz", views.healthz_view, name="healthz"),
    path("api/onboarding", views.onboarding_status_view, name="api_onboarding"),
    path("api/server", views.server_info_view, name="api_server"),
    path("api/me", views.me_view, name="api_me"),
    path("api/crews", views.create_crew_view, name="api_create_crew"),
    path("api/crews/<slug:slug>/visibility", views.update_crew_visibility_view, name="api_crew_visibility"),
    path("api/crews/<slug:slug>/roster", views.crew_roster_view, name="api_crew_roster"),
    path("api/crews/<slug:slug>/members", views.crew_members_view, name="api_crew_members"),
    path("api/crews/<slug:slug>/rooms/<int:room_id>/members", views.crew_room_members_view, name="api_crew_room_members"),
    path("api/crews/<slug:slug>/invites", views.crew_invites_view, name="api_crew_invites"),
    path("api/crews/<slug:slug>/invites/<str:code>/revoke", views.crew_invite_revoke_view, name="api_crew_invite_revoke"),
    path("api/crews/<slug:slug>/netsplit/sync", views.crew_netsplit_sync_view, name="api_crew_netsplit_sync"),
    path("api/crews/<slug:slug>/messages", views.crew_messages_view, name="api_crew_messages"),
    path("api/crews/<slug:slug>/tx-grant", views.crew_tx_grant_view, name="api_crew_tx_grant"),
    path("api/invites/<str:code>/join", views.crew_invite_join_view, name="api_crew_invite_join"),
    path("api/dms", views.dm_threads_view, name="api_dm_threads"),
    path("api/dms/<str:peer_handle>/messages", views.dm_messages_view, name="api_dm_messages"),
    path("api/auth/challenge", views.auth_challenge_view, name="api_auth_challenge"),
    path("api/auth/verify", views.auth_verify_view, name="api_auth_verify"),
    path("api/auth/federate", views.auth_federate_view, name="api_auth_federate"),
    path("api/auth/enroll/create", views.enroll_create_view, name="api_auth_enroll_create"),
    path("api/auth/enroll/redeem", views.enroll_redeem_view, name="api_auth_enroll_redeem"),
    path("api/handles/<str:handle>", views.handle_lookup_view, name="api_handle_lookup"),
    path("api/pair/start", views.pair_start_view, name="api_pair_start"),
    path("api/pair/approve", views.pair_approve_view, name="api_pair_approve"),
    path("api/pair/status/<str:session_id>", views.pair_status_view, name="api_pair_status"),
    path("", views.console_view, name="console"),
]
