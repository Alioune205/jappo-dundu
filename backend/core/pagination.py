"""
Pagination par défaut de l'API.

50 éléments par page (``PAGE_SIZE``). Le client peut en demander davantage
avec ``?page_size=`` (500 au plus) pour les listes qu'il affiche en entier
(stocks par groupe, établissements, capacités) : sans ce paramètre, une
liste de plus de 50 lignes était tronquée sans que l'interface le sache.
"""

from rest_framework.pagination import PageNumberPagination


class DefaultPagination(PageNumberPagination):
    page_size_query_param = 'page_size'
    max_page_size = 500
