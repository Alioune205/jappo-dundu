/**
 * Liens qui ouvrent l'application. Le retour de Google sur Android
 * (« sn.jappodundu.donneurs:/oauthredirect ») est lu par expo-web-browser : ce
 * n'est pas un écran, la navigation ne doit donc pas bouger (sinon « page
 * introuvable » par-dessus la connexion).
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!path.includes('oauthredirect')) return path
  return initial ? '/' : null
}
