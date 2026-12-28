"""Routes du tableau de bord de l'équipe (montées sous /api/team/)."""

from django.urls import path

from .views import TeamDashboardView

app_name = 'team'

urlpatterns = [
    path('dashboard/', TeamDashboardView.as_view(), name='dashboard'),
]
