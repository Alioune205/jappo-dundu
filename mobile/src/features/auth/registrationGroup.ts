/**
 * Groupe sanguin choisi à l'étape 2 de l'inscription, gardé jusqu'au profil
 * donneur (« donor-setup »).
 *
 * L'ouverture de la session suffit à mener au profil donneur : la connexion
 * renvoie vers l'accueil, qui renvoie vers « donor-setup » tant que le profil
 * n'existe pas. Si l'inscription y menait aussi elle-même (groupe passé dans
 * l'adresse), la page s'ouvrait deux fois, la seconde sans le groupe : le
 * donneur devait le choisir à nouveau.
 *
 * Gardé en mémoire seulement : si l'application est fermée entre-temps, le
 * profil donneur redemande simplement le groupe.
 */
import type { DonorGroup } from '@/types/api'

let chosen: DonorGroup | null = null

/** À appeler juste avant de créer le compte ('' : « Je ne sais pas »). */
export function rememberRegistrationGroup(group: DonorGroup | null) {
  chosen = group
}

/** Groupe choisi à l'inscription, ou null s'il n'y en a pas. */
export function registrationGroup(): DonorGroup | null {
  return chosen
}

/** Après l'enregistrement du profil donneur, ou si l'inscription échoue. */
export function forgetRegistrationGroup() {
  chosen = null
}
