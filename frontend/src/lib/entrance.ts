/**
 * Entrée dans l'interface juste après la connexion.
 *
 * La page de connexion pose un drapeau de session avant de rediriger ;
 * AppLayout le lit pour jouer une seule fois l'arrivée en cascade
 * (menu, en-tête, contenu), puis l'efface. Les changements de module
 * suivants gardent l'entrée de page habituelle, plus discrète.
 */
const KEY = 'jd:entrance'

export const markEntrance = () => {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    /* stockage indisponible : pas d'animation d'arrivée, rien de grave */
  }
}

export const hasEntrance = () => {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export const clearEntrance = () => {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* rien à effacer */
  }
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
