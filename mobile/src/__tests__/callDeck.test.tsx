import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { CallDeck } from '@/features/alerts/CallDeck'
import { sortRequests } from '@/features/alerts/format'
import { api } from '@/lib/api'
import { QK } from '@/lib/queries'
import type { DonorProfile, NearbyRequest } from '@/types/api'

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api')
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() } }
})
jest.setTimeout(20_000)

afterEach(async () => {
  await cleanup()
  jest.clearAllMocks()
})

const donor = { id: 1, blood_group: 'O+', is_available: true, is_eligible: true, next_eligible_date: null, ineligibility_reasons: [] } as unknown as DonorProfile
const call = (id: number, name: string, extra: Partial<NearbyRequest> = {}): NearbyRequest => ({
  id,
  facility: { id, name, city: 'Dakar', region: 'dakar', latitude: 14.69, longitude: -17.46 },
  blood_group: 'O+',
  blood_group_display: 'O+',
  units_remaining: 2,
  urgency: 'urgent',
  urgency_display: 'Urgente',
  needed_by: null,
  created_at: new Date().toISOString(),
  distance_km: 2.1,
  my_response: null,
  ...extra,
})

const onOpen = jest.fn()
beforeEach(() => jest.mocked(Haptics.notificationAsync).mockResolvedValue(undefined))
/** Comme l'écran : la pile relit le cache, que les réponses mettent à jour. */
function Screen({ profile, now }: { profile: DonorProfile; now: number }) {
  const { data } = useQuery<NearbyRequest[]>({ queryKey: QK.nearby, queryFn: () => new Promise(() => {}), staleTime: Infinity })
  return <CallDeck requests={sortRequests(data ?? [])} donor={profile} now={now} onOpen={onOpen} />
}
async function setup(list: NearbyRequest[], profile = donor) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } })
  client.setQueryData(QK.nearby, list)
  await render(
    <QueryClientProvider client={client}>
      <Screen profile={profile} now={Date.now()} />
    </QueryClientProvider>
  )
  // Les cartes attendent la taille de la pile.
  const deck = screen.getByTestId('call-deck')
  await fireEvent(deck, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 500 } } })
  return client
}
const top = () => screen.getByRole('button', { name: /groupe/ })

describe('Pile des appels', () => {
  it('« J’y vais » accepte, puis propose l’itinéraire et l’annulation en deux touchers', async () => {
    ;(api.post as jest.Mock).mockResolvedValue({})
    await setup([call(1, 'CHU de Fann'), call(2, 'Hôpital Dalal Jamm')])
    expect(top().props.accessibilityLabel).toMatch(/Urgent, groupe O positif, CHU de Fann, 2,1 km · 2 poches/)

    await fireEvent.press(screen.getByLabelText('J’y vais'))
    expect(api.post).toHaveBeenCalledWith('/api/sang/requests/1/respond/', { status: 'accepted' })
    expect(await screen.findByText('Itinéraire')).toBeTruthy()
    expect(top().props.accessibilityLabel).toMatch(/^On vous attend/)

    await fireEvent.press(screen.getByText('Annuler'))
    expect(api.post).toHaveBeenCalledTimes(1)
    await fireEvent.press(screen.getByText('Confirmer'))
    expect(api.post).toHaveBeenLastCalledWith('/api/sang/requests/1/respond/', { status: 'cancelled' })
  })

  it('la croix décline et passe au suivant ; à la fin, on peut revoir les appels', async () => {
    ;(api.post as jest.Mock).mockResolvedValue({})
    await setup([call(1, 'CHU de Fann'), call(2, 'Hôpital Dalal Jamm', { blood_group: 'A+' })])
    await fireEvent.press(screen.getByLabelText('Pas cette fois'))
    await waitFor(() => expect(top().props.accessibilityLabel).toMatch(/Dalal Jamm.*Votre groupe O\+ convient/))
    expect(api.post).toHaveBeenCalledWith('/api/sang/requests/1/respond/', { status: 'declined' })

    await waitFor(() => expect(screen.getByLabelText('Pas cette fois')).toBeEnabled())
    await fireEvent.press(screen.getByLabelText('Pas cette fois'))
    expect(await screen.findByText('Plus aucun appel.')).toBeTruthy()
    await fireEvent.press(screen.getByText('Revoir les appels'))
    expect(screen.getByTestId('call-deck')).toBeTruthy()
  })

  it('refus du serveur : la carte revient avec la raison', async () => {
    const { ApiError } = jest.requireActual('@/lib/api')
    ;(api.post as jest.Mock).mockRejectedValue(new ApiError(409, 'Cette demande est clôturée.'))
    await setup([call(1, 'CHU de Fann'), call(2, 'Hôpital Dalal Jamm')])
    await fireEvent.press(screen.getByLabelText('Pas cette fois'))
    expect(await screen.findByText('Cette demande est clôturée.')).toBeTruthy()
    await waitFor(() => expect(top().props.accessibilityLabel).toMatch(/CHU de Fann/))
  })

  it('donneur pas encore éligible : la date du prochain don à la place du bouton', async () => {
    await setup([call(1, 'CHU de Fann')], { ...donor, is_eligible: false, next_eligible_date: '2027-03-06' })
    expect(screen.queryByLabelText('J’y vais')).toBeNull()
    expect(screen.getByText('Don possible le 6 mars 2027')).toBeTruthy()
  })

  it('toucher la carte ouvre le détail', async () => {
    await setup([call(7, 'CHU de Fann')])
    await act(async () => fireEvent.press(top()))
    expect(onOpen).toHaveBeenCalledWith(7)
  })
})
