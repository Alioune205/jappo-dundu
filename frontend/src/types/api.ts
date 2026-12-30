/**
 * Contrat de l'API REST Jappo Dundu, calqué sur les sérialiseurs DRF du backend
 * (users, sang, lits, ml, security). Toute évolution d'un
 * sérialiseur doit être répercutée ici.
 */

export type Role =
  | 'admin'
  | 'bed_manager'
  | 'blood_manager'
  | 'hospital_staff'
  | 'donor'
/** Plateforme limitée à la région de Dakar (décision de l'équipe). */
export type RegionCode = 'dakar'
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-'
export type Urgency = 'critical' | 'urgent' | 'normal'
export type FacilityType = 'hospital' | 'health_center' | 'clinic' | 'blood_bank'

export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface PersonRef {
  id: number
  full_name: string
}

// ---------------------------------------------------------------- Comptes

export interface TokenUser {
  id: number
  username: string
  email: string
  full_name: string
  role: Role | null
  roles: Role[]
  groups: string[]
}

export interface TokenPair {
  access: string
  refresh: string
}

export interface LoginResponse extends TokenPair {
  user: TokenUser
}

export interface FacilitySummary {
  id: number
  name: string
  facility_type: FacilityType
  facility_type_display: string
  region: RegionCode
  region_display: string
  city: string
  phone_number: string | null
  /** Ligne de garde joignable 24 h/24 par les autres établissements. */
  on_call_phone?: string
  /** Plateau technique (codes de CAPABILITIES). */
  capabilities?: Capability[]
  latitude: number | null
  longitude: number | null
}

export type Capability =
  | 'ventilator'
  | 'operating_room'
  | 'ct_scan'
  | 'dialysis'
  | 'incubator'
  | 'obstetrics'
  | 'trauma'
  | 'neurosurgery'
  | 'cardiology'
  | 'burns'
  | 'pediatric_icu'
  | 'transfusion'

export interface Facility extends FacilitySummary {
  address: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Account {
  id: number
  username: string
  email: string
  first_name: string
  last_name: string
  full_name: string
  phone_number: string | null
  region: RegionCode | null
  region_display: string | null
  role: Role | null
  roles: Role[]
  /** Équipe Jappo Dundu (super administrateur) : tableau de bord /equipe. */
  is_team?: boolean
  facility: FacilitySummary | null
  date_joined: string
  last_login: string | null
}

export interface AdminUser extends Account {
  is_active: boolean
}

export interface AdminUserInput {
  username?: string
  password?: string
  role?: Role
  facility_id?: number | null
  first_name?: string
  last_name?: string
  email?: string
  phone_number?: string
  region?: RegionCode | ''
  is_active?: boolean
}

export interface FacilityInput {
  name: string
  facility_type: FacilityType
  region: RegionCode
  city: string
  address: string
  phone_number: string
  latitude: number | null
  longitude: number | null
  is_active: boolean
}

// ---------------------------------------------------------------- Sang

export type BloodRequestStatus = 'open' | 'fulfilled' | 'cancelled'
export type DonorResponseStatus = 'accepted' | 'declined' | 'cancelled' | 'donated' | 'no_show'

export interface BloodRequest {
  id: number
  facility: FacilitySummary
  blood_group: BloodGroup
  blood_group_display: string
  units_needed: number
  units_collected: number
  units_remaining: number
  urgency: Urgency
  urgency_display: string
  status: BloodRequestStatus
  status_display: string
  notes: string
  needed_by: string | null
  search_radius_km: number
  created_by: PersonRef | null
  response_counts: { accepted: number; declined: number; donated: number } | null
  component: BloodComponent
  component_display: string
  /** Phénotype rare requis : seuls les donneurs du registre, dans tout le pays. */
  rare_phenotype?: RarePhenotype | ''
  /** Vagues d'alerte déjà envoyées aux donneurs (les plus proches d'abord). */
  alert_wave: number
  last_alert_at: string | null
  created_at: string
  updated_at: string
  closed_at: string | null
}

export interface BloodRequestInput {
  blood_group?: BloodGroup
  component?: BloodComponent
  rare_phenotype?: RarePhenotype | ''
  units_needed: number
  urgency: Urgency
  notes: string
  needed_by: string | null
  search_radius_km: number
  facility_id?: number
}

export interface DonorResponse {
  id: number
  status: DonorResponseStatus
  status_display: string
  donor: {
    id: number
    blood_group: BloodGroup
    full_name?: string
    phone_number?: string | null
  }
  /** Donneur engagé parti vers l'établissement, et son arrivée estimée. */
  on_the_way_at: string | null
  eta_at: string | null
  /** Accueilli au centre. */
  arrived_at: string | null
  created_at: string
  updated_at: string
}

export interface DonorMatch {
  blood_group: BloodGroup
  blood_group_display: string
  is_exact_match: boolean
  distance_km: number | null
}

export interface DonorLookup {
  id: number
  full_name: string
  blood_group: BloodGroup
  blood_group_display: string
  last_donation_date: string | null
  next_eligible_date: string | null
  is_eligible: boolean
}

export interface Donation {
  id: number
  donor: PersonRef & { blood_group: BloodGroup }
  facility: FacilitySummary
  donated_on: string
  blood_request: number | null
  recorded_by: PersonRef | null
  created_at: string
}

// ---------------------------------------------------------------- Lits

export type BedCategory =
  | 'emergency'
  | 'intensive_care'
  | 'surgery'
  | 'internal_medicine'
  | 'maternity'
  | 'pediatrics'
  | 'neonatology'

export interface BedCapacity {
  id: number
  facility: FacilitySummary
  category: BedCategory
  category_display: string
  total_beds: number
  occupied_beds: number
  /** Lits bloqués pour des patients attendus (déduits des lits libres). */
  reserved_beds: number
  available_beds: number
  occupancy_rate: number
  /** Patients dont la sortie est prévue dans les prochaines heures. */
  expected_discharges: number
  /** Dernière confirmation des chiffres par le personnel ou le SIH. */
  confirmed_at: string
  freshness: BedFreshness
  updated_at: string
  updated_by: PersonRef | null
}

/** Fraîcheur des chiffres d'un service : récents, à reconfirmer, périmés. */
export type BedFreshness = 'fresh' | 'aging' | 'stale'

export type BedReservationStatus = 'active' | 'fulfilled' | 'cancelled' | 'expired'

export interface BedReservation {
  id: number
  capacity: { id: number; category: BedCategory; category_display: string }
  facility: FacilitySummary
  reference: string
  notes: string
  status: BedReservationStatus
  status_display: string
  expires_at: string
  created_at: string
  created_by: PersonRef | null
  closed_at: string | null
  closed_by: PersonRef | null
  closing_reason: string
}

export interface BedReservationInput {
  capacity_id: number
  reference: string
  notes: string
  hold_minutes: number
}

export interface BedSummaryRow {
  region: RegionCode
  region_display: string
  category: BedCategory
  category_display: string
  total_beds: number
  occupied_beds: number
  reserved_beds: number
  available_beds: number
  occupancy_rate: number | null
}

/** Établissement proche avec des lits libres (GET /api/lits/capacities/nearest/). */
export interface NearbyBedFacility extends FacilitySummary {
  distance_km: number | null
  available_beds: number
  expected_discharges: number | null
  confirmed_at: string | null
  freshness: BedFreshness
}

// ---------------------------------------------------------------- Prévisions (ML)

export type RiskLevel = 'CRITICAL' | 'WARNING' | 'NORMAL'

export interface Prediction {
  id: number
  center_name: string
  region: RegionCode
  region_display: string
  blood_group: BloodGroup
  blood_group_display: string
  prediction_date: string
  predicted_units: number
  lower_bound: number | null
  upper_bound: number | null
  days_of_supply: number | null
  risk_level: RiskLevel
  risk_level_display: string
  confidence_score: number | null
  created_at: string
  model_version: string
}

/** Origine d'un relevé de l'historique de stock (backend : ml.BloodStockRecord.Source). */
export type StockSource = 'synthetic' | 'import' | 'manual' | 'sih' | 'inventory'

export interface BloodStockRecord {
  id: number
  center_name: string
  region: RegionCode
  region_display: string
  blood_group: BloodGroup
  blood_group_display: string
  date: string
  units_available: number
  units_donated: number
  units_used: number
  units_expired: number
  source: StockSource
}

export interface PredictionSummaryRow {
  region: RegionCode
  region_display: string
  total_reserves: number
  critical_count: number
  warning_count: number
  normal_count: number
}

export interface ModelMetadata {
  id: number
  version: string
  algorithm: string
  trained_at: string
  training_samples: number
  mae: number | null
  rmse: number | null
  r2_score: number | null
  metrics: Record<string, unknown>
  is_active: boolean
  notes: string
}

export interface ModelInfo {
  status: string
  model: ModelMetadata
  /** Répartition de l'historique de stock par origine (simulation, import, saisie). */
  training_data?: {
    records_by_source: Partial<Record<StockSource, number>>
    /** Part simulée (0 à 1) ; null sans historique. */
    synthetic_share: number | null
  }
}

export type PredictionJobStatus = 'pending' | 'running' | 'succeeded' | 'failed'

/**
 * Prédiction à la demande, exécutée en arrière-plan (POST /api/ml/predict/ → 202).
 * Les champs de résultat ne sont présents qu'une fois la tâche réussie.
 */
export interface PredictionJob {
  job_id: string
  status: PredictionJobStatus
  status_url: string
  filters: { region: RegionCode | null; blood_group: BloodGroup | null; days_ahead: number }
  created_at: string
  finished_at: string | null
  message?: string
  predictions_count?: number
  risk_summary?: Partial<Record<RiskLevel, number>>
  skipped_series?: number | unknown[]
  model_version?: string
}

export interface StockRecord {
  id: number
  center_name: string
  region: RegionCode
  region_display: string
  blood_group: BloodGroup
  blood_group_display: string
  date: string
  units_available: number
  units_donated: number | null
  units_used: number | null
  units_expired: number | null
  source: StockSource
}

// ---------------------------------------------------------------- Supervision

export interface DependencyCheck {
  status: 'up' | 'down'
  latency_ms?: number
  error?: string
  [key: string]: unknown
}

export interface SystemStatus {
  status: 'healthy' | 'degraded'
  service: string
  checks: Record<'database' | 'channel_layer' | 'ml_model', DependencyCheck>
}

export type RarePhenotype = 'bombay' | 'rh_null' | 'kell_null' | 'duffy_null' | 'u_negative' | 'other'

/** Produit sanguin d'une demande, d'un stock ou d'une commande. */
export type BloodComponent = 'red_cells' | 'plasma' | 'platelets' | 'whole_blood'

/** Ligne de stock (groupe × produit) d'un établissement. */
export interface BloodStock {
  id: number
  facility: FacilitySummary
  blood_group: BloodGroup
  component: BloodComponent
  component_display: string
  units_available: number
  /** Poches périmant sous 72 h : à utiliser ou transférer en priorité. */
  units_expiring_soon: number
  updated_at: string
}

/** Établissement ayant des poches compatibles en stock (GET /api/sang/stocks/nearby/). */
export interface NearbyStockFacility extends FacilitySummary {
  distance_km: number | null
  stock_lines: { blood_group: BloodGroup; units_available: number; units_expiring_soon: number }[]
  total_units: number
}

export type SupplyOrderStatus = 'requested' | 'accepted' | 'dispatched' | 'delivered' | 'refused' | 'cancelled'

/** Commande de poches d'un établissement à un centre de transfusion. */
export interface SupplyOrder {
  id: number
  requester: FacilitySummary
  supplier: FacilitySummary
  blood_request: number | null
  blood_group: BloodGroup
  component: BloodComponent
  component_display: string
  units: number
  urgency: Urgency
  urgency_display: string
  status: SupplyOrderStatus
  status_display: string
  note: string
  answer_note: string
  created_at: string
  accepted_at: string | null
  dispatched_at: string | null
  delivered_at: string | null
  closed_at: string | null
}

// ---------------------------------------------------------------- Équipe

export type TeamPeriod = '7' | '30' | 'all'

/** Une mesure, sa courbe et la période d'avant. */
export interface TeamMetric {
  total: number
  /** Écart avec la période d'avant ; null si elle n'a pas été mesurée en entier. */
  change: number | null
  unit: 'day' | 'month'
  /** `parts` : donneurs et personnel, ou sang et lits. */
  points: { date: string; value: number; parts?: [number, number] }[]
  /** Valeurs de la période d'avant, point par point. */
  previous: number[] | null
}

export type TeamActivityKey = 'responses' | 'requests' | 'orders' | 'donations' | 'reservations' | 'signups'

export interface TeamOpenRequest {
  id: number
  facility: number
  facility_name: string
  blood_group: string
  urgency: 'critical' | 'urgent' | 'normal'
  since: string
  needed: number
  collected: number
}

/** GET /api/team/dashboard/ : totaux d'utilisation, sans donnée personnelle. */
export interface TeamDashboard {
  period: TeamPeriod
  /** Établissement affiché ; null pour tout le réseau. */
  facility: number | null
  today: string
  online: number
  hours: { hour: number; value: number; parts: [number, number] }[]
  users: TeamMetric
  active: TeamMetric
  sessions: TeamMetric
  actions: TeamMetric
  activity: Record<TeamActivityKey, TeamMetric>
  requests: { fulfilled: number; open: number; cancelled: number }
  /** Toutes les demandes encore ouvertes, quelle que soit la période. */
  open_requests: TeamOpenRequest[]
  facilities: {
    id: number
    name: string
    latitude: number
    longitude: number
    sessions: number
    last_seen: string | null
    accounts: number
  }[]
  accounts: { role: Role | 'other'; total: number; active: number }[]
}
