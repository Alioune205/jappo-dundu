/**
 * Questions en wolof de l'assistant local (sans modèle de langage).
 *
 * 1. `isWolof` reconnaît une question en wolof, même mêlée de français ;
 * 2. `withFrenchHints` lui ajoute les mots français équivalents : les moteurs
 *    existants (assistantEngine, networkAnswers) la comprennent alors sans
 *    règles en double. Le texte affiché reste celui de l'utilisateur.
 *
 * Avec une clé Gemini ou Grok sur le serveur, c'est le modèle qui répond en
 * wolof ; ce module prend le relais sans clé ou sans réseau.
 */

/** Minuscules sans accents : « Léegi » → « leegi », « ñaata » → « naata ». */
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')

/** Mots qui ne se confondent avec aucun mot français : un seul suffit. */
const STRONG =
  /\b(deret|leegi|legui|naata|nyaata|ndax|naka|nakala|lopitaan|soxla|soxlaa|nanga|jamm|mooy|noo|amul|lan(?:a|la)|laa|yow|wax|waxma|won|wonma|gena|gen a|xew|tey|fees|feesna|feebar|defa|dafa|lu bees|nu ngi|mu ngi|sama|naa|na nga def|salaam|salaamaalekum|jerejef)\b/

/** Petits mots courants : il en faut deux (« yi », « ci »… peuvent apparaître en français). */
const WEAK = /\b(yi|bi|ci|gi|ji|li|ak|am|na|moo|fan|lan|ban|kan|lu|nga|la|def)\b/g
/** Homographes français des mots faibles : ils ne comptent pas à eux seuls. */
const FRENCH_TOO = new Set(['la', 'ban', 'na'])

export function isWolof(question: string): boolean {
  const q = plain(question)
  if (STRONG.test(q)) return true
  const weak = new Set(q.match(WEAK) ?? [])
  return weak.size >= 2 && [...weak].some((word) => !FRENCH_TOO.has(word)) && [...weak].filter((w) => !FRENCH_TOO.has(w)).length >= 2
}

const HINTS: [RegExp, string][] = [
  [/\bderet\b/, 'sang'],
  [/\b(lal|lit yi|palaas|place yi)\b/, 'lits'],
  [/\b(lopitaan|loppitaan|hopital yi|hopital bi)\b/, 'hopital'],
  [/\b(fees|feesna)\b/, 'sature hopitaux'],
  [/\b(ambulans|ambilaans)\b/, 'ambulance'],
  [/\b(xale|liir)\b/, 'pediatrie'],
  [/\b(wosin|matarnite)\b/, 'maternite'],
]

/** Question suivie des mots français que les moteurs de réponse reconnaissent. */
export function withFrenchHints(question: string): string {
  const q = plain(question)
  const hints = HINTS.filter(([pattern]) => pattern.test(q)).map(([, french]) => french)
  return hints.length ? `${question} ${hints.join(' ')}` : question
}

/** Nom d'un établissement comme on le dit en wolof : « hôpital Fann », et non le nom officiel. */
export function spokenName(name: string): string {
  if (/transfusion/i.test(name)) return 'CNTS bi'
  const short = name.replace(/^(centre hospitalier (universitaire|national|régional)|chu|chr|hôpital( général)?)( de)? /i, '').replace(/ de Dakar$/i, '')
  return `hôpital ${short}`
}

/** Majuscule en début de phrase. */
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Suggestions de l'accueil, dans les deux langues (tournures des enregistrements de l'équipe). */
export const STARTERS = [
  { fr: 'Quelle est la situation en ce moment ?', wo: 'Lan mooy xew léegi ?', domain: null },
  { fr: 'Combien de lits sont libres ?', wo: 'Ñaata lit ñoo des ?', domain: 'beds' },
  { fr: 'Quel hôpital est le plus plein ?', wo: 'Ban hôpital moo gën a fees ?', domain: 'beds' },
  { fr: 'Qui a besoin de sang ?', wo: 'Ndax am na ku soxla deret ?', domain: 'blood' },
] as const
