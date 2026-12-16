"""
API de Jappo IA (montée sous /api/assistant/).

POST /api/assistant/ask/        {"question": "..."}  → réponse structurée (voir engine.py)
GET  /api/assistant/suggestions/                      → questions de départ selon le rôle
POST /api/assistant/feedback/   {"exchange_id", "helpful", "comment"}
GET  /api/assistant/health/                           → mode (règles ou LLM), taille du corpus
"""

import logging

from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import engine, llm, rag
from .models import AssistantExchange
from .tools import Access

logger = logging.getLogger('jappo_dundu.assistant')


class AskSerializer(serializers.Serializer):
    question = serializers.CharField(max_length=500, trim_whitespace=True)


class FeedbackSerializer(serializers.Serializer):
    exchange_id = serializers.IntegerField()
    helpful = serializers.BooleanField()
    comment = serializers.CharField(max_length=500, required=False, allow_blank=True)


class AskView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'assistant'

    def post(self, request):
        serializer = AskSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        question = serializer.validated_data['question']
        try:
            payload = engine.respond(question, request.user)
        except Exception:  # noqa: BLE001 — jamais d'erreur technique brute à l'écran
            logger.exception("Assistant : échec de réponse")
            payload = {
                'kind': 'error',
                'headline': "Je n'arrive pas à consulter les données pour le moment. Réessayez dans un instant.",
                'blocks': [], 'sources': [], 'actions': [], 'follow_ups': [], 'notice': None,
                'generated_by': 'rules', 'latency_ms': 0, '_meta': {},
            }
        meta = payload.pop('_meta', {})
        exchange = AssistantExchange.objects.create(
            user=request.user,
            question=question,
            kind=payload['kind'],
            topics=meta.get('topics', []),
            sources=[f"{s['label']} · {s.get('detail') or ''}".strip(' ·') for s in payload['sources']],
            generated_by=payload['generated_by'],
            latency_ms=payload.get('latency_ms', 0),
        )
        return Response({'id': exchange.pk, 'question': question, **payload, 'understood': meta.get('entities', {})})


class SuggestionsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({'suggestions': engine.suggestions(Access.of(request.user))})


class FeedbackView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = FeedbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated = AssistantExchange.objects.filter(pk=data['exchange_id'], user=request.user).update(
            helpful=data['helpful'], feedback=data.get('comment', '')
        )
        if not updated:
            return Response({'detail': "Échange introuvable."}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class HealthView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        index = rag.index()
        return Response({
            **llm.status(),
            'documents': len({p.doc_id for p in index.passages}),
            'passages': len(index.passages),
        })
