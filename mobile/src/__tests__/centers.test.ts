import { facilityDistrict, shortFacilityName } from '@/features/alerts/format'
import { buildMarkers, mapHtml, matches } from '@/features/centers/map'
import type { DonationDrive } from '@/features/donor/content'
import type { NearbyFacility } from '@/types/api'

const facility = (id: number, type: NearbyFacility['facility_type'], latitude: number | null = 14.69): NearbyFacility =>
  ({
    id,
    name: type === 'blood_bank' ? 'Centre National de Transfusion Sanguine (CNTS)' : 'Hôpital Principal de Dakar',
    city: 'Dakar',
    address: 'Avenue Cheikh Anta Diop, Fann',
    facility_type: type,
    latitude,
    longitude: -17.45,
    distance_km: 1.6,
  }) as unknown as NearbyFacility

const drive = (id: string, latitude: number | null): DonationDrive => ({
  id,
  title: 'Collecte au Grand Théâtre',
  date: 'Jeudi 24 décembre',
  shortDate: '24 déc.',
  time: 'De 10:00 à 16:00',
  location: 'Grand Théâtre national, corniche Ouest',
  city: 'Dakar',
  latitude,
  longitude: latitude === null ? null : -17.46,
  target: '',
  organizer: 'Organisé par le CNTS',
  tag: 'Collecte',
})

describe('carte des centres', () => {
  it('place les établissements et les collectes qui ont une position', () => {
    const markers = buildMarkers([facility(2, 'blood_bank'), facility(1, 'hospital'), facility(9, 'clinic', null)], [drive('3', 14.68), drive('4', null)])
    expect(markers.map((m) => [m.id, m.kind])).toEqual([
      ['f-2', 'blood_bank'],
      ['f-1', 'facility'],
      ['d-3', 'drive'],
    ])
  })

  it('cherche sans tenir compte des accents ni des majuscules', () => {
    expect(matches('fann', 'Centre', 'Avenue Cheikh Anta Diop, Fann')).toBe(true)
    expect(matches('THEATRE', 'Collecte au Grand Théâtre')).toBe(true)
    expect(matches('pikine', 'Hôpital Principal de Dakar', 'Dakar')).toBe(false)
    expect(matches('  ', 'tout passe')).toBe(true)
  })

  it('charge MapLibre en version figée, avec son empreinte, et le fond OpenFreeMap', () => {
    const html = mapHtml('light', '#E4151E', '#FBF8F3')
    expect(html).toContain('maplibre-gl@5.24.2/dist/maplibre-gl.js')
    expect(html).toMatch(/integrity="sha384-[A-Za-z0-9+/=]{64}"/)
    expect(html).toContain('tiles.openfreemap.org/styles/liberty')
    expect(mapHtml('dark', '#F04438', '#0A0C0F')).toContain('tiles.openfreemap.org/styles/dark')
    // Mention des sources (OpenStreetMap) au-dessus de la fiche qui recouvre le bas de la carte.
    expect(mapHtml('light', '#E4151E', '#FBF8F3', 28)).toContain('.maplibregl-ctrl-bottom-right{bottom:28px}')
  })

  it('fiche : nom court et quartier du centre', () => {
    const cnts = facility(2, 'blood_bank')
    expect(shortFacilityName(cnts)).toBe('CNTS de Dakar')
    expect(facilityDistrict(cnts)).toBe('Fann')
    expect(facilityDistrict({ address: '', city: 'Pikine' })).toBe('Pikine')
  })
})
