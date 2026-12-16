from django.urls import path

from .views import AskView, FeedbackView, HealthView, SuggestionsView

app_name = 'assistant'

urlpatterns = [
    path('ask/', AskView.as_view(), name='ask'),
    path('suggestions/', SuggestionsView.as_view(), name='suggestions'),
    path('feedback/', FeedbackView.as_view(), name='feedback'),
    path('health/', HealthView.as_view(), name='health'),
]
