/**
 * Petits utilitaires partagés par les tableaux de bord : libellés, accords,
 * délais. Aucun calcul métier ici : seulement de la présentation.
 */
import { BED_CATEGORIES } from '@/lib/constants'
import type { BedCategory, BloodGroup } from '@/types/api'

/** « O- » → « O− » (vrai signe moins, aligné avec le « + »). */
export const groupLabel = (group: BloodGroup | string) => group.replace('-', '−')

/** « 1 vitale », « 2 vitales ». */
export const plural = (n: number, word: string, pluralWord = `${word}s`) => `${n} ${n > 1 ? pluralWord : word}`

/** Services vitaux : leur saturation est toujours critique. */
export const VITAL_CATEGORIES: ReadonlySet<BedCategory> = new Set(
  BED_CATEGORIES.filter((c) => c.vital).map((c) => c.value)
)

/** Libellés courts des services, pour les axes et capsules. */
const SHORT_CATEGORY: Partial<Record<BedCategory, string>> = {
  intensive_care: 'Réanimation',
}
export const shortCategory = (category: BedCategory, display: string) => SHORT_CATEGORY[category] ?? display
