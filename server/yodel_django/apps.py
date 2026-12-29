from django.apps import AppConfig


class YodelBaseConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "yodel_django"
    verbose_name = "Yodel Base"
