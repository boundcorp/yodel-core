from django.contrib import admin
from django.urls import path

from . import views

urlpatterns = [
    path("admin/", admin.site.urls),
    path("login/", views.login_view, name="login"),
    path("register/", views.register_view, name="register"),
    path("logout/", views.logout_view, name="logout"),
    path("healthz", views.healthz_view, name="healthz"),
    path("api/server", views.server_info_view, name="api_server"),
    path("api/me", views.me_view, name="api_me"),
    path("api/crews", views.create_crew_view, name="api_create_crew"),
    path("api/crews/<slug:slug>/visibility", views.update_crew_visibility_view, name="api_crew_visibility"),
    path("", views.console_view, name="console"),
]
