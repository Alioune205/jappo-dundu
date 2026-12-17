import { api, type QueryParams } from './api'
import type { Paginated } from '@/types/api'

/**
 * Taille de page demandée pour une liste affichée en entier. L'API pagine par
 * 50 et accepte jusqu'à 500 (`?page_size=`, backend/core/pagination.py).
 */
export const FULL_PAGE_SIZE = 500

/**
 * Toutes les lignes d'une liste paginée : stocks, établissements, capacités,
 * demandes ouvertes… Lire seulement `.results` tronquait ces listes à leurs
 * 50 premières lignes sans que l'écran le sache (totaux nationaux faux).
 *
 * Pages de 500, en suivant `next`, au plus `maxPages` pages pour ne jamais
 * charger une table entière par erreur. Accepte aussi une réponse non
 * paginée (tableau).
 */
export async function fetchAllPages<T>(
  path: string,
  params: QueryParams = {},
  { maxPages = 20, signal }: { maxPages?: number; signal?: AbortSignal } = {}
): Promise<T[]> {
  const items: T[] = []
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await api.get<Paginated<T> | T[] | undefined>(
      path,
      { ...params, page_size: FULL_PAGE_SIZE, ...(page > 1 ? { page } : {}) },
      signal
    )
    if (Array.isArray(data)) return data
    items.push(...(data?.results ?? []))
    if (!data?.next) break
  }
  return items
}
