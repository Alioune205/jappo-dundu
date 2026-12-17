// Régénère src/features/voice/clips.ts d'après les enregistrements déposés
// dans assets/audio/wo/ (un fichier par morceau, nommé comme dans
// TEXTES_A_ENREGISTRER.md : critique.mp3, groupe_O_negatif.m4a...).
//
// Usage : npm run audio:wolof
// Un nom inconnu est signalé ici, puis refusé par la vérification des types.

import { readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const folder = join(root, 'assets', 'audio', 'wo')
const target = join(root, 'src', 'features', 'voice', 'clips.ts')
const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.wav'])

const clips = new Map()
for (const file of readdirSync(folder).sort()) {
  const extension = extname(file).toLowerCase()
  if (!AUDIO.has(extension)) continue
  const key = basename(file, extname(file))
  if (!/^[A-Za-z_]+$/.test(key)) {
    console.error(`Nom refusé : « ${file} » (lettres et _ seulement, ex. groupe_O_negatif.mp3).`)
    process.exitCode = 1
    continue
  }
  if (clips.has(key)) {
    console.error(`Deux fichiers pour « ${key} » : ${clips.get(key)} et ${file}. Gardez-en un seul.`)
    process.exitCode = 1
    continue
  }
  clips.set(key, file)
}

const entries = [...clips].map(([key, file]) => `  ${key}: require('../../../assets/audio/wo/${file}'),`)
const body = entries.length ? `{\n${entries.join('\n')}\n}` : '{}'

writeFileSync(
  target,
  `/**
 * Enregistrements wolof présents dans assets/audio/wo/.
 *
 * Fichier GÉNÉRÉ par \`npm run audio:wolof\` (scripts/wolof-audio-manifest.mjs) :
 * ne pas le modifier à la main. Un morceau absent est simplement sauté ; sans
 * la gravité ou le groupe, le bouton d'écoute ne s'affiche pas.
 */
import type { AudioSource } from 'expo-audio'
import type { ClipKey } from './keys'

export const WOLOF_CLIPS: Partial<Record<ClipKey, AudioSource>> = ${body}
`
)
console.log(`${clips.size} enregistrement(s) wolof référencé(s) dans src/features/voice/clips.ts.`)
