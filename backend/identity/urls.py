"""
Routes de l'application Identity (montées sous /api/auth/).

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

from django.urls import path

from .views import PasswordResetConfirmView, PasswordResetRequestView, SocialLinkView, SocialLoginView

app_name = 'identity'

urlpatterns = [
    path('password-reset/', PasswordResetRequestView.as_view(), name='password-reset'),
    path('password-reset/confirm/', PasswordResetConfirmView.as_view(), name='password-reset-confirm'),
    path('social/link/', SocialLinkView.as_view(), name='social-link'),
    path('social/<str:provider>/', SocialLoginView.as_view(), name='social-login'),
]
