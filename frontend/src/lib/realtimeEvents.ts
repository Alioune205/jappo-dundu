/**
 * Noms des événements temps réel émis par le backend (champ `data.event`,
 * ou type du message à défaut). Source : lits/services.py, sang/notifications.py, realtime/broadcast.py.
 */
export const RealtimeEvent = {
  bedCapacityUpdated: 'bed_capacity_updated',
  bedCapacitySaturated: 'bed_capacity_saturated',
  bedCapacityRestored: 'bed_capacity_restored',
  bloodRequestCreated: 'blood_request_created',
  bloodRequestUpdated: 'blood_request_updated',
  bloodRequestClosed: 'blood_request_closed',
  bloodResponseUpdated: 'blood_response_updated',
  bloodStockUpdated: 'blood_stock_updated',
  /** Relevé de stock de l'historique ML (ml/views.py), lu par les tableaux de bord. */
  mlStockUpdated: 'ml_stock_updated',
  bloodOrderCreated: 'blood_order_created',
  bloodOrderUpdated: 'blood_order_updated',
  predictionUpdate: 'prediction_update',
} as const

export const BED_EVENTS = [
  RealtimeEvent.bedCapacityUpdated,
  RealtimeEvent.bedCapacitySaturated,
  RealtimeEvent.bedCapacityRestored,
]

export const BLOOD_REQUEST_EVENTS = [
  RealtimeEvent.bloodRequestCreated,
  RealtimeEvent.bloodRequestUpdated,
  RealtimeEvent.bloodRequestClosed,
]
