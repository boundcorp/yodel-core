import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("yodel_django", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="AuthChallenge",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("challenge_id", models.CharField(max_length=36, unique=True)),
                ("nonce_hex", models.CharField(max_length=64)),
                ("user_pub_hex", models.CharField(max_length=64)),
                ("device_pub_hex", models.CharField(max_length=64)),
                ("device_id", models.IntegerField(default=0)),
                ("expires_at", models.DateTimeField()),
                ("used", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
        ),
        migrations.CreateModel(
            name="PairingSession",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("session_id", models.CharField(max_length=36, unique=True)),
                ("browser_ed25519_pub_hex", models.CharField(max_length=64)),
                ("browser_x25519_pub_hex", models.CharField(max_length=64)),
                ("browser_label", models.CharField(default="Browser", max_length=64)),
                ("status", models.CharField(default="PENDING", max_length=16)),
                ("user_pub_hex", models.CharField(blank=True, default="", max_length=64)),
                ("device_id", models.IntegerField(default=0)),
                ("device_cert_hex", models.TextField(blank=True, default="")),
                ("sealed_crew_bundle_b64", models.TextField(blank=True, default="")),
                ("expires_at", models.DateTimeField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
        ),
        migrations.CreateModel(
            name="IdentityHandle",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("handle", models.CharField(max_length=32, unique=True)),
                ("user_pub_hex", models.CharField(db_index=True, max_length=64)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "django_user",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="yodel_handles",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
        migrations.CreateModel(
            name="CrewRosterEpoch",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("owner_pub_hex", models.CharField(max_length=64)),
                ("key_epoch", models.PositiveIntegerField(default=1)),
                ("roster_json", models.JSONField(default=dict)),
                ("owner_sig_hex", models.CharField(max_length=128)),
                ("sealed_epoch_keys_json", models.JSONField(default=dict)),
                ("bot_stt_invited", models.BooleanField(default=False)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "crew",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="roster_state",
                        to="yodel_django.crew",
                    ),
                ),
            ],
        ),
    ]
