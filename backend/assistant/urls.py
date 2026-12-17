from django.urls import path

from .views import AskAssistantView, VoiceAudioView, VoiceQuestionView

urlpatterns = [
    path('ask/', AskAssistantView.as_view(), name='assistant-ask'),
    path('voix/', VoiceQuestionView.as_view(), name='assistant-voice'),
    path('voix/audio/<str:key>/', VoiceAudioView.as_view(), name='assistant-voice-audio'),
]
