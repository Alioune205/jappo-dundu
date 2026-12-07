/**
 * Droits sur les réservations de lits — miroir de lits/views.py
 * (can_reserve_at, can_fulfill, can_cancel). Le backend reste la vraie
 * protection : ces règles ne servent qu'à afficher les bons boutons.
 * L'administrateur général (supervision) consulte les réservations sans agir.
 */
import { canManage } from '@/lib/access'
import type { Account, BedReservation, FacilitySummary, Role } from '@/types/api'

export interface ReservationViewer {
  user: Account | null
  roles: Role[]
  isAdmin: boolean
}

/** Réserver dans cet établissement : l'hôpital lui-même (jamais l'administrateur général). */
export function canReserveAt({ user, roles, isAdmin }: ReservationViewer, facility: FacilitySummary | null | undefined) {
  if (!facility || isAdmin) return false
  return canManage(roles, 'beds') && user?.facility?.id === facility.id
}

/** Admettre le patient attendu : l'hôpital qui l'accueille. */
export function canFulfill({ user, roles, isAdmin }: ReservationViewer, reservation: BedReservation) {
  return !isAdmin && canManage(roles, 'beds') && user?.facility?.id === reservation.facility.id
}

export function canCancel(viewer: ReservationViewer, reservation: BedReservation) {
  if (viewer.isAdmin) return false
  return (
    reservation.created_by?.id === viewer.user?.id ||
    canFulfill(viewer, reservation) ||
    canReserveAt(viewer, reservation.facility)
  )
}

/** Libellé du temps restant avant expiration (« 32 min », « expirée »). */
export function remainingLabel(expiresAt: string, now: number): string {
  const minutes = Math.ceil((new Date(expiresAt).getTime() - now) / 60_000)
  if (minutes <= 0) return 'expirée'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest.toString().padStart(2, '0')}` : `${hours} h`
}
