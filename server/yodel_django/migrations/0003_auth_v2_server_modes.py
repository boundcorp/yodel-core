from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("yodel_django", "0002_auth_identity_v3"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="serverconfig",
            name="auth_mode",
            field=models.CharField(
                choices=[
                    ("OPEN_KEYPAIR", "Open Keypair (Home / Trail Crew Base)"),
                    ("LOCAL_ACCOUNTS", "Local Django Accounts (Air-Gapped Org / Dispatch)"),
                    ("CLOUD_FEDERATED", "Yodel Cloud Federated (Optional Cloud SSO)"),
                ],
                default="OPEN_KEYPAIR",
                help_text="Controls /ws access & phone enrollment policy for this server.",
                max_length=24,
            ),
        ),
        migrations.AddField(
            model_name="serverconfig",
            name="cloud_issuer_url",
            field=models.CharField(
                blank=True,
                default="https://cloud.yodelchat.com",
                help_text="Trusted Yodel Cloud issuer URL when auth_mode=CLOUD_FEDERATED.",
                max_length=255,
            ),
        ),
        migrations.CreateModel(
            name="EnrollmentToken",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("token", models.CharField(max_length=64, unique=True)),
                ("label", models.CharField(blank=True, default="", max_length=64)),
                ("expires_at", models.DateTimeField()),
                ("used", models.BooleanField(default=False)),
                ("bound_user_pub_hex", models.CharField(blank=True, default="", max_length=64)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="created_yodel_enrollment_tokens",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "django_user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="yodel_enrollment_tokens",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
    ]
