"""
Administration Django pour le module SIH.
"""

from django.contrib import admin

from core.admin import ReadOnlyAdmin

from .models import HospitalApiKey, HospitalSyncLog


@admin.register(HospitalApiKey)
class HospitalApiKeyAdmin(admin.ModelAdmin):
    """Clés en consultation, à l'activation près : l'établissement les crée lui-même par l'API."""

    list_display = ['name', 'facility', 'key_prefix', 'allow_beds', 'allow_blood', 'is_active', 'created_at', 'last_used_at']
    list_filter = ['is_active', 'allow_beds', 'allow_blood', 'facility__region']
    search_fields = ['name', 'facility__name', 'key_prefix']
    readonly_fields = ['name', 'facility', 'allow_beds', 'allow_blood', 'key_prefix', 'created_at', 'last_used_at']

    def has_add_permission(self, request):
        return False


@admin.register(HospitalSyncLog)
class HospitalSyncLogAdmin(ReadOnlyAdmin):
    list_display = ['created_at', 'facility', 'sync_type', 'status', 'items_count', 'duration_ms', 'ip_address']
    list_filter = ['sync_type', 'status', 'facility__region']
    search_fields = ['facility__name', 'error_message']
    readonly_fields = [
        'facility',
        'api_key',
        'sync_type',
        'status',
        'items_count',
        'details',
        'error_message',
        'ip_address',
        'duration_ms',
        'created_at',
    ]
