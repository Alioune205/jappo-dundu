from django.apps import AppConfig


class TeamConfig(AppConfig):
    """Tableau de bord de l'équipe qui a construit Jappo Dundu (super administrateur)."""

    default_auto_field = 'django.db.models.BigAutoField'
    name = 'team'
    verbose_name = "Tableau de bord de l'équipe"

    def ready(self):
        from . import signals  # noqa: F401
