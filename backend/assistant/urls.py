from django.urls import path

from .views import AskAssistantView, VoiceAudioView, VoiceMemoryNoteView, VoiceMemoryView, VoiceQuestionView

urlpatterns = [
    path('ask/', AskAssistantView.as_view(), name='assistant-ask'),
    path('voix/', VoiceQuestionView.as_view(), name='assistant-voice'),
    path('voix/audio/<str:key>/', VoiceAudioView.as_view(), name='assistant-voice-audio'),
    path('voix/memoire/', VoiceMemoryView.as_view(), name='assistant-voice-memory'),
    path('voix/memoire/<str:note_id>/', VoiceMemoryNoteView.as_view(), name='assistant-voice-memory-note'),
]
