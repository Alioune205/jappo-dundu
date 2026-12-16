/**
 * Configuration dynamique : complète app.json.
 *
 * Retour de la connexion Google (Android) : « sn.jappodundu.donneurs:/oauthredirect ».
 * Le schéma est le nom du package ; il est inscrit dans l'app au build.
 */
import type { ConfigContext, ExpoConfig } from 'expo/config'

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = Array.isArray(config.scheme) ? config.scheme : config.scheme ? [config.scheme] : []
  const extra = [config.android?.package]
  const schemes = [...base, ...extra.filter((s): s is string => !!s && !base.includes(s))]
  return {
    ...config,
    name: config.name ?? 'Jappo Dundu',
    slug: config.slug ?? 'jappo-dundu',
    scheme: schemes.length > 1 ? schemes : schemes[0],
  }
}
