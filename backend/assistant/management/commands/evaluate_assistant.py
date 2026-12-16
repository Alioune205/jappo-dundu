"""
Mesure Jappo IA sur le jeu de questions de référence.

    python manage.py evaluate_assistant            # scores et échecs
    python manage.py evaluate_assistant --verbose  # chaque question et sa réponse

Nécessite les comptes de démonstration (``seed_demo_data.py`` ou
``manage.py seed_national``). Aucune écriture en base, aucun appel externe
(la reformulation LLM est coupée pendant la mesure).
"""

import time
from statistics import median

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from assistant import engine, llm
from assistant.evaluation import GOLDEN, HOLDOUT, ROLE_USERS, check
from assistant.nlu import understand


class Command(BaseCommand):
    help = "Évalue l'assistant sur le jeu de questions de référence."

    def add_arguments(self, parser):
        parser.add_argument('--verbose', action='store_true')
        parser.add_argument('--holdout', action='store_true', help="Questions de contrôle (jamais réglées).")

    def handle(self, *args, verbose, holdout, **options):
        cases = HOLDOUT if holdout else GOLDEN
        User = get_user_model()
        users = {}
        for role, username in ROLE_USERS.items():
            try:
                users[role] = User.objects.get(username=username)
            except User.DoesNotExist as exc:
                raise CommandError(f"Compte de démonstration manquant : {username} (lancer seed_national).") from exc

        original = llm.providers
        llm.providers = lambda: []  # mesure reproductible, sans appel externe
        failures, latencies, by_kind = [], [], {}
        try:
            for case in cases:
                started = time.monotonic()
                payload = engine.respond(case['q'], users[case['role']])
                latencies.append((time.monotonic() - started) * 1000)
                u = understand(case['q'], engine.facilities())
                errors = check(case, payload, u)
                bucket = by_kind.setdefault(case.get('kind', '?'), [0, 0])
                bucket[1] += 1
                if errors:
                    failures.append((case, errors, payload))
                else:
                    bucket[0] += 1
                if verbose:
                    mark = self.style.SUCCESS('OK ') if not errors else self.style.ERROR('KO ')
                    self.stdout.write(f"{mark}[{case['role']}] {case['q']}\n    → {payload['headline']}")
                    for error in errors:
                        self.stdout.write(f"      ✗ {error}")
        finally:
            llm.providers = original

        total = len(cases)
        passed = total - len(failures)
        self.stdout.write('')
        for kind, (ok, count) in sorted(by_kind.items()):
            self.stdout.write(f"  {kind:<16} {ok:>3}/{count:<3} {round(100 * ok / count)} %")
        self.stdout.write(
            f"\nScore : {passed}/{total} ({round(100 * passed / total)} %) · "
            f"temps médian {round(median(latencies))} ms, max {round(max(latencies))} ms"
        )
        if failures and not verbose:
            self.stdout.write("\nÉchecs :")
            for case, errors, payload in failures:
                self.stdout.write(f"- [{case['role']}] {case['q']}\n    → {payload['headline']}")
                for error in errors:
                    self.stdout.write(f"      ✗ {error}")
