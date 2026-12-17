from django.urls import path

from .views import AskAssistantView, VoiceQuestionView

urlpatterns = [
    path('ask/', AskAssistantView.as_view(), name='assistant-ask'),
    path('voix/', VoiceQuestionView.as_view(), name='assistant-voice'),
]
