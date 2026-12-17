/** Données de test réalistes (formes conformes aux réponses de l'API). */
import type { BedCapacity, BloodRequest, FacilitySummary } from '@/types/api'

export const facility = (overrides: Partial<FacilitySummary> = {}): FacilitySummary =>
  ({
    id: 1,
    name: 'Hôpital Principal de Dakar',
    city: 'Dakar',
    region: 'dakar',
    facility_type: 'hospital',
    facility_type_display: 'Hôpital',
    latitude: 14.66,
    longitude: -17.43,
    phone_number: '33 839 50 50',
    ...overrides,
  }) as FacilitySummary

export const capacity = (overrides: Partial<BedCapacity> = {}): BedCapacity => {
  const total = overrides.total_beds ?? 10
  const occupied = overrides.occupied_beds ?? 6
  const reserved = overrides.reserved_beds ?? 0
  return {
    id: 1,
    facility: facility(),
    category: 'emergency',
    category_display: 'Urgences',
    total_beds: total,
    occupied_beds: occupied,
    reserved_beds: reserved,
    available_beds: total - occupied - reserved,
    occupancy_rate: occupied / total,
    expected_discharges: 0,
    confirmed_at: '2026-10-04T06:00:00Z',
    freshness: 'fresh',
    updated_at: '2026-10-04T06:00:00Z',
    ...overrides,
  } as BedCapacity
}

export const bloodRequest = (overrides: Partial<BloodRequest> = {}): BloodRequest =>
  ({
    id: 100,
    blood_group: 'O-',
    facility: facility(),
    urgency: 'critical',
    urgency_display: 'Critique',
    status: 'open',
    status_display: 'Ouverte',
    units_needed: 4,
    units_collected: 1,
    units_remaining: 3,
    search_radius_km: 25,
    notes: '',
    created_at: '2026-10-04T05:00:00Z',
    ...overrides,
  }) as BloodRequest
