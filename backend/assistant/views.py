"""
POST /api/assistant/ask/ — question de l'administrateur général à Jappo IA.

Réservé à l'administrateur général (supervision nationale, lecture seule) :
la question part vers Gemini (Grok en secours) avec la photographie agrégée
du réseau. 503 si aucun fournisseur n'est configuré ou joignable : le site
web répond alors avec son assistant local.

GET/POST /api/assistant/voix/ — assistant vocal du donneur (application
mobile) : question parlée en wolof ou en français (transcrite par ElevenLabs),
écrite, ou suggestion touchée ; l'IA répond avec les données du donneur, dans
sa langue (voir donor_assistant.py ; « langue » = 'fr' : le donneur a choisi
le français dans l'application), sinon la question est reconnue par
mots-clés parmi les quatre questions de l'application (voice.py). Les questions
fréquentes (faq.py) reçoivent aussitôt leur réponse enregistrée, sans l'IA.

GET /api/assistant/voix/audio/<id>/ — voix générée d'une réponse (speech.py).

GET/PATCH/DELETE /api/assistant/voix/memoire/ — ce que l'assistant retient du
donneur (memory.py) ; DELETE …/memoire/<id>/ efface un souvenir.
"""

from pathlib import Path

from asgiref.sync import sync_to_async
from django.core.handlers.asgi import ASGIRequest
from django.http import FileResponse, StreamingHttpResponse
from django.urls import reverse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from geo.serializers import validate_finite
from sang.views import current_donor
from security.permissions import IsAdmin, role_permission
from security.roles import Role

from . import memory, speech
from .donor_assistant import ai_enabled, locate, reply
from .providers import AssistantUnavailable, ask
from .snapshot import network_snapshot
from .voice import QUESTIONS, TranscriptionUnavailable, transcribe, voice_enabled


class TurnSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=['user', 'assistant'])
    content = serializers.CharField(max_length=4000, allow_blank=True, trim_whitespace=True)


class QuestionSerializer(serializers.Serializer):
    question = serializers.CharField(max_length=500, trim_whitespace=True)
    # Derniers échanges de la conversation, pour les questions de suivi (« et à Fann ? »).
    history = TurnSerializer(many=True, required=False, max_length=8)


class AskAssistantView(APIView):
    permission_classes = [IsAdmin]
    throttle_scope = 'assistant'
    throttle_classes = [ScopedRateThrottle]

    @extend_schema(
        summary="Poser une question à Jappo IA (administrateur général)",
        request=QuestionSerializer,
        responses={
            200: inline_serializer(
                'AssistantAnswer',
                fields={
                    'answer': serializers.CharField(),
                    'provider': serializers.CharField(help_text="Fournisseur qui a répondu."),
                },
            ),
            503: inline_serializer('AssistantUnavailable', fields={'detail': serializers.CharField()}),
        },
    )
    def post(self, request):
        serializer = QuestionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            answer, provider = ask(
                serializer.validated_data['question'],
                network_snapshot(),
                history=serializer.validated_data.get('history', []),
                first_name=request.user.first_name,
            )
        except AssistantUnavailable:
            return Response(
                {'detail': "Assistant IA indisponible : aucune clé valide ou service injoignable."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response({'answer': answer, 'provider': provider})


# Une question dure quelques secondes : 3 Mo laissent de la marge (≈ 3 min en AAC 128 kb/s).
MAX_VOICE_BYTES = 3 * 1024 * 1024
MAX_QUESTION_CHARS = 300
MAX_EXCHANGES = 6
VOICE_UNAVAILABLE = "Assistant vocal indisponible pour le moment. Touchez une image pour poser votre question."
IsDonor = role_permission(Role.DONOR, message="Assistant vocal réservé aux donneurs.")


class DonorQuestionSerializer(serializers.Serializer):
    audio = serializers.FileField(
        required=False, help_text="Question parlée (m4a, webm, mp3, wav, ogg…). Sinon : texte."
    )
    texte = serializers.CharField(
        required=False, max_length=MAX_QUESTION_CHARS, help_text="Question écrite (tapée ou suggestion touchée)."
    )
    langue = serializers.ChoiceField(
        choices=['wo', 'fr'],
        required=False,
        help_text="Langue choisie dans l'application. 'fr' : le micro écoute en français et la réponse est en "
        "français. Sinon : micro en wolof, réponse dans la langue de la question.",
    )
    historique = serializers.JSONField(
        required=False,
        help_text="Derniers échanges, du plus ancien au plus récent : [{question, reponse}] "
        "(en multipart : chaîne JSON). Gardés par le téléphone, jamais par le serveur.",
    )
    latitude = serializers.FloatField(min_value=-90, max_value=90, required=False, validators=[validate_finite])
    longitude = serializers.FloatField(min_value=-180, max_value=180, required=False, validators=[validate_finite])

    def validate_historique(self, value):
        if not isinstance(value, list) or not all(isinstance(item, dict) for item in value):
            raise serializers.ValidationError("Liste d'échanges {question, reponse} attendue.")
        exchanges = []
        for item in value[-MAX_EXCHANGES:]:
            question, answer = item.get('question'), item.get('reponse')
            if isinstance(question, str) and isinstance(answer, str) and question.strip() and answer.strip():
                exchanges.append({'question': question.strip()[:MAX_QUESTION_CHARS], 'reponse': answer.strip()[:1200]})
        return exchanges

    def validate(self, attrs):
        if ('audio' in attrs) == ('texte' in attrs):
            raise serializers.ValidationError("Envoyez soit l'enregistrement (audio), soit la question écrite (texte).")
        if ('latitude' in attrs) != ('longitude' in attrs):
            raise serializers.ValidationError("La latitude et la longitude se renseignent ensemble.")
        return attrs


DonorAnswerSerializer = inline_serializer(
    'DonorAssistantAnswer',
    fields={
        'transcript': serializers.CharField(
            allow_null=True, help_text="Ce qu'ElevenLabs a entendu (null pour une question écrite)."
        ),
        'carte': serializers.ChoiceField(
            choices=QUESTIONS, allow_null=True, help_text="Carte de l'application à afficher sous la réponse."
        ),
        'enregistree': serializers.BooleanField(
            help_text="Vrai : lire la réponse enregistrée de la carte (question de base posée en wolof)."
        ),
        'reponse': inline_serializer(
            'DonorAssistantReply',
            allow_null=True,
            fields={
                'langue': serializers.ChoiceField(choices=['wo', 'fr']),
                'wolof': serializers.CharField(),
                'francais': serializers.CharField(),
                'audio': serializers.URLField(allow_null=True, help_text="Voix de la réponse (MP3), si disponible."),
                'clip': serializers.CharField(
                    allow_null=True,
                    help_text="Réponse fréquente : son enregistrement wolof dans l'application "
                    "(assets/audio/wo/<clip>.mp3), à lire à la place de « audio ».",
                ),
            },
        ),
        'suggestions': inline_serializer(
            'DonorAssistantSuggestion',
            many=True,
            fields={'fr': serializers.CharField(), 'wo': serializers.CharField()},
            help_text="Questions à proposer ensuite (à renvoyer en texte si le donneur en touche une).",
        ),
        'centre': serializers.IntegerField(
            allow_null=True,
            help_text="Avec la carte « where » : id de l'établissement dont parle la réponse (sinon le plus proche).",
        ),
        'source': serializers.ChoiceField(choices=['gemini', 'grok', 'mots-cles', 'frequente']),
        'retenu': serializers.ListField(
            child=serializers.CharField(), help_text="Ce que l'assistant vient de retenir (à montrer au donneur)."
        ),
    },
)


class VoiceQuestionView(APIView):
    """Assistant du donneur. L'enregistrement n'est jamais conservé : lu en mémoire, envoyé à ElevenLabs, puis oublié."""

    permission_classes = [IsDonor]
    parser_classes = [MultiPartParser, JSONParser]

    def get_throttles(self):
        # Seule une question est facturée ; la vérification (GET) ne compte pas.
        throttles = super().get_throttles()
        if self.request.method == 'POST':
            self.throttle_scope = 'assistant_voice'
            throttles.append(ScopedRateThrottle())
        return throttles

    @extend_schema(
        summary="Ce que l'assistant du donneur sait faire",
        responses=inline_serializer(
            'VoiceAssistantStatus',
            fields={
                'enabled': serializers.BooleanField(help_text="Micro disponible (transcription ElevenLabs)."),
                'ia': serializers.BooleanField(help_text="Réponses de l'IA (sinon : quatre questions de base)."),
                'voix': serializers.BooleanField(help_text="Réponses de l'IA dites à voix haute."),
            },
        ),
    )
    def get(self, request):
        return Response({'enabled': voice_enabled(), 'ia': ai_enabled(), 'voix': speech.speech_enabled()})

    @extend_schema(
        summary="Poser une question à l'assistant du donneur (parlée ou écrite)",
        request={'multipart/form-data': DonorQuestionSerializer, 'application/json': DonorQuestionSerializer},
        responses={
            200: DonorAnswerSerializer,
            503: inline_serializer('VoiceAssistantUnavailable', fields={'detail': serializers.CharField()}),
        },
    )
    def post(self, request):
        serializer = DonorQuestionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        donor = current_donor(request.user)
        language = data.get('langue')
        transcript = None
        if 'audio' in data:
            if not voice_enabled():
                return Response({'detail': VOICE_UNAVAILABLE}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
            audio = data['audio']
            if audio.size > MAX_VOICE_BYTES:
                return Response({'audio': ["Enregistrement trop long."]}, status=status.HTTP_400_BAD_REQUEST)
            try:
                transcript = transcribe(
                    audio.read(),
                    filename=_safe_filename(audio.name),
                    content_type=(audio.content_type or 'application/octet-stream').split(';')[0],
                    language=language,
                )
            except TranscriptionUnavailable:
                return Response({'detail': VOICE_UNAVAILABLE}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
            question = transcript
        else:
            question = data['texte']
        if not question.strip():
            # Rien entendu : l'application le dit, sans appeler l'IA.
            answer = {'carte': None, 'centre': None, 'enregistree': False, 'reponse': None, 'suggestions': [], 'source': 'mots-cles'}
            proposed = []
        else:
            point, position = locate(donor, data.get('latitude'), data.get('longitude'))
            answer = reply(
                donor,
                question[:MAX_QUESTION_CHARS],
                history=data.get('historique', []),
                point=point,
                position=position,
                memories=memory.remembered(request.user),
                language=language,
            )
            proposed = answer.pop('a_retenir')
        answer['retenu'] = memory.remember(request.user, proposed) if proposed else []
        said = answer['reponse']
        if said is not None:
            key = speech.prepare(said['wolof'] if said['langue'] == 'wo' else said['francais'], said['langue'])
            said['audio'] = request.build_absolute_uri(reverse('assistant-voice-audio', args=[key])) if key else None
        return Response({'transcript': transcript, **answer})


class MemorySerializer(serializers.Serializer):
    actif = serializers.BooleanField(help_text="Faux : l'assistant ne retient plus rien (et tout est effacé).")


MemoryState = inline_serializer(
    'DonorAssistantMemory',
    fields={
        'actif': serializers.BooleanField(),
        'souvenirs': inline_serializer(
            'DonorAssistantMemoryNote',
            many=True,
            fields={'id': serializers.CharField(), 'texte': serializers.CharField(), 'date': serializers.DateField()},
        ),
    },
)


def _memory_state(user):
    state = memory.memory_of(user)
    return {'actif': state.enabled, 'souvenirs': state.notes}


class VoiceMemoryView(APIView):
    """Ce que l'assistant retient du donneur : le voir, l'effacer, couper la mémoire."""

    permission_classes = [IsDonor]

    @extend_schema(summary="Ce que l'assistant retient du donneur", responses=MemoryState)
    def get(self, request):
        return Response(_memory_state(request.user))

    @extend_schema(summary="Activer ou couper la mémoire de l'assistant", request=MemorySerializer, responses=MemoryState)
    def patch(self, request):
        serializer = MemorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        memory.set_enabled(request.user, serializer.validated_data['actif'])
        return Response(_memory_state(request.user))

    @extend_schema(summary="Effacer tout ce que l'assistant retient", responses=MemoryState)
    def delete(self, request):
        memory.forget(request.user)
        return Response(_memory_state(request.user))


class VoiceMemoryNoteView(APIView):
    permission_classes = [IsDonor]

    @extend_schema(
        summary="Effacer un souvenir de l'assistant",
        operation_id='assistant_voix_memoire_souvenir_destroy',
        responses={200: MemoryState, 404: None},
    )
    def delete(self, request, note_id):
        if not memory.forget(request.user, note_id):
            return Response({'detail': "Souvenir introuvable."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_memory_state(request.user))


class VoiceAudioView(APIView):
    """MP3 d'une réponse. L'identifiant (empreinte signée, impossible à deviner) tient lieu de jeton :
    le lecteur audio du téléphone n'envoie pas d'en-tête de connexion."""

    permission_classes = [AllowAny]
    authentication_classes = []
    # Le fichier n'est généré (et facturé) qu'une fois, puis lu depuis le disque.
    throttle_classes = []

    @extend_schema(
        summary="Voix d'une réponse de l'assistant du donneur (MP3)",
        responses={(200, 'audio/mpeg'): OpenApiTypes.BINARY, 404: None, 503: None},
    )
    def get(self, request, key):
        try:
            voice = speech.audio(key)
        except LookupError:
            return Response({'detail': "Voix introuvable ou expirée."}, status=status.HTTP_404_NOT_FOUND)
        except speech.SpeechUnavailable:
            return Response({'detail': "Voix indisponible pour le moment."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if isinstance(voice, Path):
            response = FileResponse(voice.open('rb'), content_type='audio/mpeg')
        else:
            # Première écoute : la voix part au fur et à mesure qu'ElevenLabs la dit.
            asgi = isinstance(request._request, ASGIRequest)
            response = StreamingHttpResponse(_async_chunks(voice) if asgi else voice, content_type='audio/mpeg')
            # Pas de mise en mémoire par un proxy (nginx) : chaque morceau part aussitôt.
            response['X-Accel-Buffering'] = 'no'
        response['Cache-Control'] = 'private, max-age=3600'
        return response


async def _async_chunks(voice):
    """Sous ASGI (daphne), Django ne relaie au fil de l'eau qu'un itérateur asynchrone :
    un itérateur ordinaire serait lu en entier avant d'envoyer le premier morceau."""
    chunks = iter(voice)
    try:
        while (chunk := await sync_to_async(next, thread_sensitive=False)(chunks, None)) is not None:
            yield chunk
    finally:
        await sync_to_async(voice.close, thread_sensitive=False)()


def _safe_filename(name):
    """Nom neutre envoyé à ElevenLabs : seule l'extension (format audio) est gardée."""
    extension = (name or '').rsplit('.', 1)[-1].lower() if '.' in (name or '') else ''
    return f"question.{extension}" if extension.isalnum() and len(extension) <= 5 else 'question'
