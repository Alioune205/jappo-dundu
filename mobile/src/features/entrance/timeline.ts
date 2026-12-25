/**
 * Partition de l'animation d'entrée. Tout dérive d'une seule horloge `t` (en
 * millisecondes, sur le thread UI) : chaque fonction donne la position d'une
 * pièce du logo à l'instant t. À END, toutes les pièces sont exactement à leur
 * place : l'image est le logo, au point près.
 *
 * 1. La goutte tombe et touche l'eau : trois ondes s'élargissent.
 * 2. Elle remonte ; deux personnes viennent l'une vers l'autre et forment un cœur.
 * 3. Une main les porte, le pouls se dessine.
 * 4. Le cœur bat, le nom et la devise apparaissent.
 */
export const IMPACT = 520
export const BEAT = 2140
/** Anneau du battement : éteint avant la fin, sinon sa trace resterait à l'écran. */
export const BEAT_RING_MS = 740
export const END = 2900

/** Départ du logo vers sa place, une fois l'écran prêt. */
export const LEAVE = 820

/**
 * Temps ajouté à l'horloge à chaque image. Un téléphone qui rame au démarrage
 * ralentit l'animation, il n'en saute jamais un morceau.
 */
export function tick(elapsed: number | null): number {
  'worklet'
  return Math.min(elapsed ?? 16, 34)
}

/** Avancement de 0 à 1 entre deux instants. */
export function seg(t: number, from: number, to: number): number {
  'worklet'
  return Math.min(1, Math.max(0, (t - from) / (to - from)))
}

export function outCubic(k: number): number {
  'worklet'
  return 1 - (1 - k) ** 3
}

export function inOutCubic(k: number): number {
  'worklet'
  return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2
}

/** Vol du logo vers sa place : départ doux, arrivée très freinée. */
export function glide(k: number): number {
  'worklet'
  return 1 - (1 - k * k * (3 - 2 * k)) ** 2.2
}

/** Dépasse légèrement sa place, puis s'y pose. */
export function outBack(k: number, overshoot: number): number {
  'worklet'
  return 1 + (overshoot + 1) * (k - 1) ** 3 + overshoot * (k - 1) ** 2
}

/**
 * Goutte. `drop` : 0 au point de départ, 1 au point d'impact ; `rise` : 0 à
 * l'impact, 1 à sa place dans le logo. `falling` : elle arrive d'en haut (web) ;
 * sinon elle est déjà là (écran de démarrage du téléphone) et prend son élan.
 */
export function dropAt(t: number, falling: boolean) {
  'worklet'
  const speed = seg(t, falling ? 0 : 280, IMPACT)
  const wind = falling ? 0 : Math.sin(Math.PI * 0.5 * outCubic(seg(t, 0, 280))) * (1 - speed ** 2)
  // Après l'impact, elle s'écrase puis ondule, de moins en moins.
  const since = seg(t, IMPACT, IMPACT + 520)
  const wobble = t < IMPACT ? 0 : Math.exp(-4.2 * since) * Math.cos(since * Math.PI * 3) * (1 - since)
  const stretch = t < IMPACT ? 0.16 * speed * speed : 0
  return {
    fall: falling ? speed * speed : 1,
    wind,
    rise: outBack(inOutCubic(seg(t, 940, 1560)), 0.9),
    scaleX: 1 + 0.2 * wobble - stretch * 0.6,
    scaleY: 1 - 0.24 * wobble + stretch,
  }
}

/** Onde à la surface : `delay` après l'impact. */
export function rippleAt(t: number, start: number, duration: number, from: number) {
  'worklet'
  const k = seg(t, start, start + duration)
  return { scale: from + (1 - from) * outCubic(k), opacity: k <= 0 || k >= 1 ? 0 : (1 - k) ** 1.6 }
}

/** Gouttelettes projetées par l'impact : elles montent, retombent et disparaissent dans l'eau. */
export const SPLASHES = [
  { x: -78, up: 44, size: 7 },
  { x: -50, up: 76, size: 5 },
  { x: -34, up: 40, size: 4 },
  { x: 30, up: 58, size: 4.5 },
  { x: 56, up: 84, size: 6 },
  { x: 84, up: 38, size: 5 },
]

export function splashAt(t: number, index: number) {
  'worklet'
  const { x, up } = SPLASHES[index]
  const k = seg(t, IMPACT + 10, IMPACT + 430 + up * 3)
  // Elles partent du bord de la goutte, pas de son centre.
  return { x: Math.sign(x) * 14 + x * k, y: -4 * up * k * (1 - k), opacity: k <= 0 || k >= 1 ? 0 : Math.min(1, (1 - k) * 5) }
}

/** Une personne : 0 à l'écart, penchée ; 1 à sa place dans le cœur. */
export function personAt(t: number, delay: number) {
  'worklet'
  const k = seg(t, 900 + delay, 1700 + delay)
  return { place: outBack(k, 0.7), opacity: seg(t, 900 + delay, 1180 + delay) }
}

/** La main, qui monte porter le cœur. */
export function handAt(t: number) {
  'worklet'
  return { place: outBack(outCubic(seg(t, 1360, 1960)), 1), opacity: seg(t, 1360, 1580) }
}

/** Part du pouls déjà tracée, de gauche à droite. */
export function pulseAt(t: number): number {
  'worklet'
  return inOutCubic(seg(t, 1620, 2140))
}

/** Battement de cœur en deux temps (« poum-poum »), à partir de t = 0. */
export function beatScale(t: number): number {
  'worklet'
  return 1 + 0.075 * Math.sin(Math.PI * seg(t, 0, 240)) + 0.045 * Math.sin(Math.PI * seg(t, 250, 520))
}

/** Une lettre du nom : 0 cachée sous la ligne, 1 en place. */
export function letterAt(t: number, index: number): number {
  'worklet'
  return outCubic(seg(t, 1920 + index * 36, 2380 + index * 36))
}

/** Un mot de la devise. */
export function mottoAt(t: number, index: number): number {
  'worklet'
  return outCubic(seg(t, 2280 + index * 130, 2640 + index * 130))
}
