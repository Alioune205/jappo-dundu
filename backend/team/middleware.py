"""Présence : retient les comptes qui viennent d'appeler l'API (voir usage.online_count)."""

from django.contrib.auth import get_user_model
from django.utils.deprecation import MiddlewareMixin

from .usage import mark_online


class PresenceMiddleware(MiddlewareMixin):
    def process_response(self, request, response):
        # DRF reporte le compte du jeton JWT sur la requête Django. Une clé d'API
        # hospitalière (sih) n'est pas un compte : elle n'est pas comptée.
        user = getattr(request, 'user', None)
        if request.path.startswith('/api/') and isinstance(user, get_user_model()) and user.is_active:
            mark_online(user.pk)
        return response
