/**
 * Requêtes et mutations du donneur (TanStack Query).
 *
 * Clés centralisées dans QK : une invalidation ne peut pas viser une clé mal
 * orthographiée. Les réponses aux demandes et la disponibilité sont
 * optimistes (l'écran réagit au toucher) et annulées si le serveur refuse.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
import { useEffect, useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  DonorInput,
  DonorProfile,
  FacilityType,
  MyDonation,
  MyResponse,
  NearbyFacility,
  NearbyRequest,
  GamificationProfile,
  Paginated,
  ResponseStatus,
} from '@/types/api'
import { toDonationDrive, type ApiBloodDrive } from '@/features/donor/content'
import { forgetMemory, getMemory, setMemoryActive, voiceStatus } from '@/features/assistant/voiceQuestion'
import { api, ApiError } from './api'
import { currentOrigin, moveOrigin, preciseCoords, subscribeOrigin, type Coords } from './location'

export const QK = {
  donor: ['donor'] as const,
  nearby: ['nearby'] as const,
  history: ['history'] as const,
  centers: ['centers'] as const,
  gamification: ['gamification'] as const,
  drives: ['drives'] as const,
  voice: ['assistant-voice'] as const,
  memory: ['assistant-memory'] as const,
}

/** Le compte n'a pas encore de profil donneur (404 de /donors/me/). */
export const isMissingDonor = (error: unknown) => error instanceof ApiError && error.status === 404

/** Rafraîchissement de secours quand le flux temps réel est coupé. */
const POLL_MS = 60_000
/** Déplacement à partir duquel les distances sont recalculées. */
const MOVE_KM = 0.3

export function useDonor() {
  return useQuery({
    queryKey: QK.donor,
    queryFn: () => api.get<DonorProfile>('/api/sang/donors/me/'),
    retry: (count, error) => !isMissingDonor(error) && count < 2,
  })
}

/** Points, niveau et badges du donneur (attribués côté serveur à chaque don enregistré). */
export function useGamification() {
  return useQuery({
    queryKey: QK.gamification,
    queryFn: () => api.get<GamificationProfile>('/api/sang/donors/me/gamification/'),
  })
}

export function useSaveDonor() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: DonorInput) => api.put<DonorProfile>('/api/sang/donors/me/', input),
    onSuccess: (donor) => {
      client.setQueryData(QK.donor, donor)
      client.invalidateQueries({ queryKey: QK.nearby })
    },
  })
}

/** Mise à jour partielle (disponibilité, position) ; optimiste. */
export function useUpdateDonor() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<DonorInput>) => api.patch<DonorProfile>('/api/sang/donors/me/', patch),
    onMutate: async (patch) => {
      await client.cancelQueries({ queryKey: QK.donor })
      const previous = client.getQueryData<DonorProfile>(QK.donor)
      if (previous) client.setQueryData(QK.donor, { ...previous, ...patch })
      return { previous }
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) client.setQueryData(QK.donor, context.previous)
    },
    onSuccess: (donor) => client.setQueryData(QK.donor, donor),
  })
}

/**
 * Origine des distances, la même pour tous les écrans (voir `moveOrigin`) :
 * position du téléphone si connue, sinon `null`. Quand elle change, les
 * demandes proches sont rechargées une seule fois, quel que soit l'écran
 * qui a reçu la nouvelle position.
 */
export function useSharedOrigin(coords: Coords | null) {
  const client = useQueryClient()
  useEffect(() => {
    if (coords && moveOrigin(coords, MOVE_KM)) client.invalidateQueries({ queryKey: QK.nearby })
  }, [coords, client])
  return useSyncExternalStore(subscribeOrigin, currentOrigin, currentOrigin)
}

/**
 * Demandes compatibles autour du donneur, les plus proches d'abord.
 * Position commune du téléphone si connue, sinon celle du profil (côté serveur).
 */
export function useNearby(coords: Coords | null, { enabled, live }: { enabled: boolean; live: boolean }) {
  useSharedOrigin(coords)
  return useQuery({
    queryKey: QK.nearby,
    queryFn: () => api.get<NearbyRequest[]>('/api/sang/requests/nearby/', { ...currentOrigin() }),
    enabled,
    refetchInterval: live ? false : POLL_MS,
  })
}

/** Collectes à venir publiées par les centres (l'accueil les présente). */
export function useBloodDrives() {
  return useQuery({
    queryKey: QK.drives,
    queryFn: async () =>
      (await api.get<Paginated<ApiBloodDrive>>('/api/sang/drives/')).results.map(toDonationDrive),
    staleTime: 10 * 60_000,
  })
}

/**
 * « Je suis en route » : l'hôpital voit l'heure d'arrivée estimée. La position
 * précise ne sert qu'au calcul du trajet, elle n'est pas conservée.
 */
export function useOnMyWay() {
  return useMutation({
    mutationFn: async (id: number) => {
      const coords = await preciseCoords()
      return api.post<MyResponse & { eta_at: string | null }>(`/api/sang/requests/${id}/on-my-way/`, coords)
    },
  })
}

export function useRespond() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: Extract<ResponseStatus, 'accepted' | 'declined' | 'cancelled'> }) =>
      api.post<MyResponse>(`/api/sang/requests/${id}/respond/`, { status }),
    onMutate: async ({ id, status }) => {
      await client.cancelQueries({ queryKey: QK.nearby })
      const previous = client.getQueryData<NearbyRequest[]>(QK.nearby)
      client.setQueryData<NearbyRequest[]>(QK.nearby, (list) => list?.map((r) => (r.id === id ? { ...r, my_response: status } : r)))
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) client.setQueryData(QK.nearby, context.previous)
    },
    onSettled: () => {
      client.invalidateQueries({ queryKey: QK.nearby })
      client.invalidateQueries({ queryKey: QK.history })
    },
  })
}

/** Toutes les pages d'une liste paginée (bornées : un donneur a rarement plus de quelques dizaines d'entrées). */
async function fetchAll<T>(path: string, maxPages = 5): Promise<T[]> {
  const items: T[] = []
  for (let page = 1; page <= maxPages; page++) {
    const data = await api.get<Paginated<T>>(path, { page })
    items.push(...data.results)
    if (!data.next) break
  }
  return items
}

export interface History {
  donations: MyDonation[]
  responses: MyResponse[]
}

export function useHistory() {
  return useQuery({
    queryKey: QK.history,
    queryFn: async (): Promise<History> => {
      const [donations, responses] = await Promise.all([
        fetchAll<MyDonation>('/api/sang/donors/me/donations/'),
        fetchAll<MyResponse>('/api/sang/donors/me/responses/'),
      ])
      return { donations, responses }
    },
  })
}

/** Rayon de recherche des centres : toute la région, et au-delà pour les zones peu équipées. */
const CENTERS_RADIUS_KM = 150

/** Établissements autour d'un point, les plus proches d'abord (écran Centres). */
export function useNearbyCenters(origin: Coords | null, facilityType: FacilityType | null) {
  return useQuery({
    // Même précision que la position envoyée (roundCoords, 3 décimales) : une clé plus
    // grossière resservirait des distances calculées depuis une autre origine (profil
    // puis GPS), et l'écran Centres ne donnerait pas les mêmes distances que l'accueil.
    queryKey: [...QK.centers, facilityType ?? 'all', origin ? `${origin.latitude.toFixed(3)},${origin.longitude.toFixed(3)}` : 'none'],
    queryFn: () =>
      api.get<NearbyFacility[]>('/api/facilities/nearest/', {
        ...origin,
        radius_km: CENTERS_RADIUS_KM,
        limit: 50,
        ...(facilityType ? { facility_type: facilityType } : {}),
      }),
    enabled: origin !== null,
    staleTime: 5 * 60_000,
  })
}

/** Ce que l'assistant retient du donneur (écran « Ce que l'assistant retient »). */
export function useAssistantMemory() {
  return useQuery({ queryKey: QK.memory, queryFn: getMemory })
}

/** Couper ou rallumer la mémoire, effacer un souvenir (`forget: id`) ou tous (`forget: null`). */
export function useChangeMemory() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: { actif: boolean } | { forget: string | null }) =>
      'actif' in change ? setMemoryActive(change.actif) : forgetMemory(change.forget ?? undefined),
    onSuccess: (memory) => client.setQueryData(QK.memory, memory),
  })
}

/** Micro de l'assistant : affiché seulement si le serveur peut transcrire (clé ElevenLabs présente). */
export function useVoiceAssistant() {
  return useQuery({
    queryKey: QK.voice,
    queryFn: voiceStatus,
    staleTime: 10 * 60_000,
    retry: false,
  })
}
