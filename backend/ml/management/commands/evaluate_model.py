"""
Commande Django : évaluation reproductible du modèle, sans rien enregistrer.

Usage :
    python manage.py evaluate_model                        # évaluation de référence
    python manage.py evaluate_model --end-date 2026-12-01 --seed 42
    python manage.py evaluate_model --from-db              # historique en base

Par défaut, l'historique est simulé en mémoire jusqu'au REFERENCE_END_DATE,
avec la graine 42 : les chiffres sont les mêmes à chaque exécution, quel que
soit le jour (ce sont ceux du mémoire). ``train_model``, lui, entraîne sur
l'historique en base, qui se termine aujourd'hui : ses chiffres varient
légèrement d'un jour à l'autre.

Rien n'est écrit : ni en base, ni dans le dossier des modèles.

Auteur : El Hadji Massogui Diop
"""

from datetime import date

from django.core.management.base import BaseCommand, CommandError

from ml.services.data_generator import BloodDataGenerator
from ml.services.trainer import BloodShortageTrainer

from .train_model import format_report

REFERENCE_END_DATE = date(2026, 12, 1)


class Command(BaseCommand):
    help = "Évalue le modèle sur un historique figé, sans rien enregistrer."

    def add_arguments(self, parser):
        parser.add_argument(
            '--end-date',
            type=date.fromisoformat,
            default=REFERENCE_END_DATE,
            help=f"Dernier jour simulé, AAAA-MM-JJ (défaut : {REFERENCE_END_DATE}).",
        )
        parser.add_argument('--days', type=int, default=730, help="Profondeur simulée (défaut : 730).")
        parser.add_argument('--seed', type=int, default=42, help="Graine des données et du modèle.")
        parser.add_argument('--max-iter', type=int, default=300)
        parser.add_argument(
            '--from-db',
            action='store_true',
            help="Évaluer sur l'historique en base au lieu de la simulation.",
        )

    def handle(self, *args, **options):
        trainer = BloodShortageTrainer(max_iter=options['max_iter'], seed=options['seed'])
        try:
            if options['from_db']:
                df = trainer.load_data_from_db()
                origin = "historique en base"
            else:
                df = BloodDataGenerator(seed=options['seed']).generate(
                    end_date=options['end_date'], days=options['days']
                )
                origin = f"simulation jusqu'au {options['end_date']} (graine {options['seed']})"
            self.stdout.write(f"  Évaluation sur : {origin}, {len(df)} lignes...")
            metrics = trainer.train(df, final=False)
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(format_report(metrics))
        self.stdout.write(f"  Séries : {metrics['series']} ; données du {metrics['data_start']} au {metrics['data_end']}.")
