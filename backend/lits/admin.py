"""
Administration Django de l'application Lits.

Auteur : Ibrahima Khalilou Diallo
"""

from django.contrib import admin

from core.admin import ReadOnlyAdmin

from .models import BedCapacity, BedReservation


@admin.register(BedCapacity)
class BedCapacityAdmin(ReadOnlyAdmin):
    list_display = [
        'facility',
        'category',
        'total_beds',
        'occupied_beds',
        'reserved_beds',
        'available_beds',
        'updated_at',
    ]
    list_filter = ['category', 'facility__region']
    search_fields = ['facility__name']
    readonly_fields = ['reserved_beds', 'updated_at']
    list_select_related = ['facility']
    list_per_page = 50

    @admin.display(description="Lits disponibles")
    def available_beds(self, obj):
        return obj.available_beds


@admin.register(BedReservation)
class BedReservationAdmin(ReadOnlyAdmin):
    list_display = ['capacity', 'status', 'reference', 'expires_at', 'created_by', 'created_at']
    list_filter = ['status', 'capacity__category', 'capacity__facility__region']
    search_fields = ['capacity__facility__name', 'reference']
    list_select_related = ['capacity__facility', 'created_by']
