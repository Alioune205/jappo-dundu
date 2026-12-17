"""
Essai de l'assistant vocal du donneur sur des enregistrements ou des phrases.

    python manage.py tester_assistant_vocal chemin/vers/vocaux/   # dossier ou fichiers audio
    python manage.py tester_assistant_vocal --texte "Fan laa mën a joxe deret ?"

Pour chaque enregistrement : ce qu'ElevenLabs a entendu, la réponse fréquente
reconnue (réponse rapide, mots-clés de faq.py), sinon la question de base
reconnue et les points de chaque question (mots-clés de voice.py), en
précisant si elle est dite assez simplement pour se passer de l'IA, et ce
que reçoit le donneur si l'IA est en panne.
L'option --texte teste seulement la reconnaissance, sans appel à ElevenLabs.
"""

import mimetypes
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from assistant.faq import match_base, match_frequent
from assistant.voice import TranscriptionUnavailable, match_question, question_scores, transcribe, voice_enabled

AUDIO_EXTENSIONS = {'.mp3', '.m4a', '.mp4', '.aac', '.ogg', '.opus', '.oga', '.wav', '.webm', '.flac'}
LABELS = {
    'where': 'Où donner ?',
    'eligibility': 'Puis-je donner ?',
    'prepare': 'Me préparer',
    'alerts': 'Alertes',
    None: 'non comprise',
}


class Command(BaseCommand):
    help = "Teste l'assistant vocal (transcription ElevenLabs + reconnaissance) sur des vocaux ou des phrases."

    def add_arguments(self, parser):
        parser.add_argument('chemins', nargs='*', help="Fichiers audio ou dossiers qui en contiennent.")
        parser.add_argument('--texte', action='append', default=[], help="Phrase à reconnaître (sans audio).")

    def handle(self, *args, chemins, texte, **options):
        if not chemins and not texte:
            raise CommandError("Indiquez des fichiers audio, un dossier, ou --texte \"…\".")
        for phrase in texte:
            self.report(phrase, phrase)
        files = self.audio_files(chemins)
        if files and not voice_enabled():
            raise CommandError("ELEVENLABS_API_KEY est vide dans backend/.env.")
        for path in files:
            content_type = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
            try:
                transcript = transcribe(path.read_bytes(), filename=f"question{path.suffix.lower()}", content_type=content_type)
            except TranscriptionUnavailable:
                self.stdout.write(self.style.ERROR(f"{path.name} : transcription impossible (voir le journal)."))
                continue
            self.report(path.name, transcript)

    def audio_files(self, chemins):
        files = []
        for chemin in chemins:
            path = Path(chemin)
            if path.is_dir():
                files += sorted(p for p in path.iterdir() if p.suffix.lower() in AUDIO_EXTENSIONS)
            elif path.is_file():
                files.append(path)
            else:
                raise CommandError(f"Introuvable : {chemin}")
        return files

    def report(self, name, transcript):
        frequent = match_frequent(transcript)
        question = match_question(transcript)
        scores = ', '.join(f"{key} {score}" for key, score in question_scores(transcript).items())
        style = self.style.SUCCESS if question else self.style.WARNING
        self.stdout.write(f"\n{name}")
        self.stdout.write(f"  entendu  : {transcript or '(rien)'}")
        if frequent:
            label = self.style.SUCCESS(f"  rapide   : {frequent.clip}")
            self.stdout.write(f"{label}  (réponse enregistrée, sans l'IA)")
            return
        self.stdout.write(style(f"  question : {LABELS[question]}") + f"  ({scores})")
        if question and match_base(transcript):
            self.stdout.write(self.style.SUCCESS("  rapide   : réponse enregistrée de l'application, sans l'IA"))
        elif question:
            fallback = 'sa carte' if match_base(transcript, french=True) else '« pas compris »'
            self.stdout.write(f"  IA       : pas une question de base wolof dite simplement (IA en panne : {fallback})")
