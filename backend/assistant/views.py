"""
POST /api/assistant/ask/ — question de l'administrateur général à Jappo IA.

Réservé à l'administrateur général (supervision nationale, lecture seule) :
la question part vers Gemini (Grok en secours) avec la photographie agrégée
du réseau. 503 si aucun fournisseur n'est configuré ou joignable : le site
web répond alors avec son assistant local.

GET/POST /api/assistant/voix/ — assistant vocal du donneur (application
mobile) : question parlée en wolof ou en français, transcrite par ElevenLabs
puis reconnue parmi les quatre questions de l'application (voir voice.py).
"""

from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from security.permissions import IsAdmin, role_permission
from security.roles import Role

from .providers import AssistantUnavailable, ask
from .snapshot import network_snapshot
from .voice import QUESTIONS, TranscriptionUnavailable, match_question, transcribe, voice_enabled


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
VOICE_UNAVAILABLE = "Assistant vocal indisponible pour le moment. Touchez une image pour poser votre question."
IsDonor = role_permission(Role.DONOR, message="Assistant vocal réservé aux donneurs.")


class VoiceQuestionSerializer(serializers.Serializer):
    audio = serializers.FileField(help_text="Enregistrement de la question (m4a, webm, mp3, wav, ogg…).")


class VoiceQuestionView(APIView):
    """L'enregistrement n'est jamais conservé : lu en mémoire, envoyé à ElevenLabs, puis oublié."""

    permission_classes = [IsDonor]
    parser_classes = [MultiPartParser]

    def get_throttles(self):
        # Seul l'envoi d'une question est facturé ; la vérification (GET) ne compte pas.
        throttles = super().get_throttles()
        if self.request.method == 'POST':
            self.throttle_scope = 'assistant_voice'
            throttles.append(ScopedRateThrottle())
        return throttles

    @extend_schema(
        summary="L'assistant vocal du donneur est-il disponible ?",
        responses=inline_serializer('VoiceAssistantStatus', fields={'enabled': serializers.BooleanField()}),
    )
    def get(self, request):
        return Response({'enabled': voice_enabled()})

    @extend_schema(
        summary="Poser une question parlée à l'assistant du donneur",
        request={'multipart/form-data': VoiceQuestionSerializer},
        responses={
            200: inline_serializer(
                'VoiceQuestionAnswer',
                fields={
                    'question': serializers.ChoiceField(
                        choices=QUESTIONS, allow_null=True, help_text="Question reconnue, ou null si elle ne l'est pas."
                    ),
                    'transcript': serializers.CharField(help_text="Ce que le donneur a dit."),
                },
            ),
            503: inline_serializer('VoiceAssistantUnavailable', fields={'detail': serializers.CharField()}),
        },
    )
    def post(self, request):
        if not voice_enabled():
            return Response({'detail': VOICE_UNAVAILABLE}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        serializer = VoiceQuestionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        audio = serializer.validated_data['audio']
        if audio.size > MAX_VOICE_BYTES:
            return Response({'audio': ["Enregistrement trop long."]}, status=status.HTTP_400_BAD_REQUEST)
        try:
            transcript = transcribe(
                audio.read(),
                filename=_safe_filename(audio.name),
                content_type=(audio.content_type or 'application/octet-stream').split(';')[0],
            )
        except TranscriptionUnavailable:
            return Response({'detail': VOICE_UNAVAILABLE}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({'question': match_question(transcript), 'transcript': transcript})


def _safe_filename(name):
    """Nom neutre envoyé à ElevenLabs : seule l'extension (format audio) est gardée."""
    extension = (name or '').rsplit('.', 1)[-1].lower() if '.' in (name or '') else ''
    return f"question.{extension}" if extension.isalnum() and len(extension) <= 5 else 'question'
