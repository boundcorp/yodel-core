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
    path("api/auth/challenge", views.auth_challenge_view, name="api_auth_challenge"),
    path("api/auth/verify", views.auth_verify_view, name="api_auth_verify"),
    path("api/auth/enroll/create", views.enroll_create_view, name="api_auth_enroll_create"),
    path("api/auth/enroll/redeem", views.enroll_redeem_view, name="api_auth_enroll_redeem"),
    path("api/handles/<str:handle>", views.handle_lookup_view, name="api_handle_lookup"),
    path("api/pair/start", views.pair_start_view, name="api_pair_start"),
    path("api/pair/approve", views.pair_approve_view, name="api_pair_approve"),
    path("api/pair/status/<str:session_id>", views.pair_status_view, name="api_pair_status"),
    path("", views.console_view, name="console"),
]
