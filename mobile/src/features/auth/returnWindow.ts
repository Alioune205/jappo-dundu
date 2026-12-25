import { Platform } from 'react-native'
import * as WebBrowser from 'expo-web-browser'

/** Délai laissé à l'application pour refermer la fenêtre de Google. */
const CLOSE_DELAY_MS = 2500

/** Efface ce qu'expo-web-browser garde de l'échange, dont l'adresse qui porte le jeton. */
function forgetExchange() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith('ExpoWebBrowser')) window.localStorage.removeItem(key)
  }
}

/**
 * Web : sommes-nous dans la fenêtre ouverte par « Continuer avec Google », de
 * retour de chez Google ? La réponse est rendue à l'application, qui referme
 * la fenêtre : rien à afficher ici. Si l'application a été rechargée
 * entre-temps, personne n'écoute plus : la fenêtre se referme seule, ou montre
 * la connexion si le navigateur refuse.
 */
export function finishProviderReturn(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false
  if (WebBrowser.maybeCompleteAuthSession().type !== 'success' || !window.opener) return false
  setTimeout(() => {
    forgetExchange()
    window.close()
    setTimeout(() => window.location.replace('/login'), 300)
  }, CLOSE_DELAY_MS)
  return true
}
