"""
Installation complète de la démonstration, en une commande.

    python manage.py setup_demo            # tout (environ 5 minutes, ML compris)
    python manage.py setup_demo --skip-ml  # sans régénérer l'historique ni réentraîner

Étapes : migrations, rôles, données de référence (users/demo.py), donneurs,
historique simulé et modèle ML, stock réel aligné sur l'historique, activité
des 90 derniers jours (users/demo_activity.py), collectes, prévisions.
Idempotent : relancer remet la démonstration d'aplomb (dates de l'activité et
des collectes, stock, prévisions du jour) sans toucher aux saisies réelles.

Pour repartir d'une base vide en SQLite : supprimer le fichier de la base
(DB_NAME, par défaut backend/jappo_db) puis relancer cette commande.
"""

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from ml.models import BloodStockRecord, MLModelMetadata
from users.demo import DEMO_ACCOUNTS, seed_blood_drives, seed_operational_stock, seed_reference_data
from users.demo_activity import seed_activity


class Command(BaseCommand):
    help = "Installe la démonstration complète : comptes, donneurs, historique et modèle ML, stock, activité."

    def add_arguments(self, parser):
        parser.add_argument(
            '--skip-ml',
            action='store_true',
            help="Garder l'historique et le modèle ML existants (installation rapide).",
        )
        parser.add_argument('--donors', type=int, default=150, help="Nombre de donneurs de démonstration (150).")
        parser.add_argument(
            '--allow-production',
            action='store_true',
            help="Autorise l'exécution hors DEBUG (instance de démonstration uniquement).",
        )

    def step(self, title):
        self.stdout.write(self.style.MIGRATE_HEADING(f"\n» {title}"))

    def handle(self, *args, skip_ml, donors, allow_production, **options):
        if not settings.DEBUG and not allow_production:
            raise CommandError(
                "Refusé : DEBUG=False. La démonstration crée des comptes au mot de passe public, dont "
                "l'administrateur général « admin ». Instance de démonstration uniquement : relancez avec --allow-production."
            )
        quiet = {'stdout': self.stdout, 'verbosity': 0}

        self.step("Base de données")
        call_command('migrate', interactive=False, **quiet)
        self.stdout.write(f"   {settings.DATABASES['default']['NAME']}")

        self.step("Comptes, établissements, lits et demandes")
        seed_reference_data(log=self.stdout.write)

        self.step("Donneurs")
        call_command('seed_donors', count=donors, allow_production=allow_production, stdout=self.stdout)

        if skip_ml:
            self.step("Historique et modèle ML conservés (--skip-ml)")
        else:
            # --clear : l'historique simulé repart du catalogue actuel des centres
            # (noms identiques aux établissements de la plateforme).
            self.step("Historique de stock simulé (2 ans)")
            call_command('generate_training_data', clear=True, stdout=self.stdout)
            self.step("Entraînement du modèle de prévision (quelques minutes)")
            call_command('train_model', stdout=self.stdout)

        if not BloodStockRecord.objects.exists():
            raise CommandError("Aucun historique de stock : relancez sans --skip-ml.")

        self.step("Stock réel des banques de sang")
        seed_operational_stock(log=self.stdout.write)

        self.step("Activité des 90 derniers jours")
        seed_activity(log=self.stdout.write)

        self.step("Collectes")
        seed_blood_drives(log=self.stdout.write)

        if MLModelMetadata.objects.filter(is_active=True).exists():
            self.step("Prévisions à 7 jours")
            call_command('predict_shortages', no_notify=True, stdout=self.stdout)
        else:
            self.stdout.write(self.style.WARNING("   Aucun modèle actif : prévisions ignorées (relancez sans --skip-ml)."))

        self.step("Démonstration prête — mot de passe commun : Password123!")
        for username, role in DEMO_ACCOUNTS:
            self.stdout.write(f"   {username:<20} {role}")
