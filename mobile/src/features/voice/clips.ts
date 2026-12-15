/**
 * Enregistrements wolof présents dans assets/audio/wo/.
 *
 * Fichier GÉNÉRÉ par `npm run audio:wolof` (scripts/wolof-audio-manifest.mjs) :
 * ne pas le modifier à la main. Un morceau absent est simplement sauté ; sans
 * la gravité ou le groupe, le bouton d'écoute ne s'affiche pas.
 */
import type { AudioSource } from 'expo-audio'
import type { ClipKey } from './keys'

export const WOLOF_CLIPS: Partial<Record<ClipKey, AudioSource>> = {
  action: require('../../../assets/audio/wo/action.mp3'),
  age_max: require('../../../assets/audio/wo/age_max.mp3'),
  age_min: require('../../../assets/audio/wo/age_min.mp3'),
  cnts: require('../../../assets/audio/wo/cnts.mp3'),
  critique: require('../../../assets/audio/wo/critique.mp3'),
  explication_don: require('../../../assets/audio/wo/explication_don.mp3'),
  groupe_AB_negatif: require('../../../assets/audio/wo/groupe_AB_negatif.mp3'),
  groupe_AB_positif: require('../../../assets/audio/wo/groupe_AB_positif.mp3'),
  groupe_A_negatif: require('../../../assets/audio/wo/groupe_A_negatif.mp3'),
  groupe_A_positif: require('../../../assets/audio/wo/groupe_A_positif.mp3'),
  groupe_B_negatif: require('../../../assets/audio/wo/groupe_B_negatif.mp3'),
  groupe_B_positif: require('../../../assets/audio/wo/groupe_B_positif.mp3'),
  groupe_O_negatif: require('../../../assets/audio/wo/groupe_O_negatif.mp3'),
  groupe_O_positif: require('../../../assets/audio/wo/groupe_O_positif.mp3'),
  hopital_dalal_jamm: require('../../../assets/audio/wo/hopital_dalal_jamm.mp3'),
  hopital_fann: require('../../../assets/audio/wo/hopital_fann.mp3'),
  hopital_idrissa_pouye: require('../../../assets/audio/wo/hopital_idrissa_pouye.mp3'),
  hopital_pikine: require('../../../assets/audio/wo/hopital_pikine.mp3'),
  hopital_principal: require('../../../assets/audio/wo/hopital_principal.mp3'),
  indisponible: require('../../../assets/audio/wo/indisponible.mp3'),
  normal: require('../../../assets/audio/wo/normal.mp3'),
  peut_donner: require('../../../assets/audio/wo/peut_donner.mp3'),
  plafond_annuel: require('../../../assets/audio/wo/plafond_annuel.mp3'),
  poids: require('../../../assets/audio/wo/poids.mp3'),
  recuperation: require('../../../assets/audio/wo/recuperation.mp3'),
  urgent: require('../../../assets/audio/wo/urgent.mp3'),
}
