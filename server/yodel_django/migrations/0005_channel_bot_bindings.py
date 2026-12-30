from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("yodel_django", "0004_online_crews_rbac_invites_netsplit_dms"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="ChannelBotBinding",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("bot_name", models.CharField(db_index=True, max_length=32)),
                ("display_name", models.CharField(default="Yodel Bot", max_length=64)),
                (
                    "trigger_mode",
                    models.CharField(
                        choices=[
                            ("DM_ONLY", "1:1 DM Only (Passive Crew Context)"),
                            ("WAKE_MENTION", "Channel Wake / Mention"),
                            ("DEDICATED_ROOM", "Dedicated Bot Room"),
                            ("PASSIVE_WATCH", "Passive Watch & Scheduled Alerts"),
                        ],
                        default="DM_ONLY",
                        max_length=24,
                    ),
                ),
                (
                    "reply_mode",
                    models.CharField(
                        choices=[
                            ("VOICE_AND_CAPTION", "Short Voice + Caption"),
                            ("CAPTION_ONLY", "Caption & Pins Only"),
                            ("SILENT", "Silent Logging Only"),
                        ],
                        default="CAPTION_ONLY",
                        max_length=24,
                    ),
                ),
                ("wake_phrase", models.CharField(blank=True, default="", max_length=64)),
                (
                    "allowed_rooms_json",
                    models.JSONField(
                        blank=True,
                        default=list,
                        help_text="Empty list = read context from all rooms in this crew; non-empty = restricted room IDs.",
                    ),
                ),
                ("can_drop_pins", models.BooleanField(default=False)),
                ("can_tx_channel", models.BooleanField(default=False)),
                ("can_tx_lora", models.BooleanField(default=False)),
                ("enabled", models.BooleanField(default=True)),
                ("config_json", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "added_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="added_yodel_bot_bindings",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "crew",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="bot_bindings",
                        to="yodel_django.crew",
                    ),
                ),
            ],
            options={
                "ordering": ["crew", "bot_name"],
                "unique_together": {("crew", "bot_name")},
            },
        ),
    ]
