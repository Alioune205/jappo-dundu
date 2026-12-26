import React from 'react'
import { Linking } from 'react-native'
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import BadgesScreen from '@/app/(app)/(tabs)/badges'
import InviteScreen from '@/app/(app)/(tabs)/invite'
import { inviteMessage } from '@/lib/share'
import { QK } from '@/lib/queries'
import type { DonorProfile, GamificationBadge, GamificationProfile } from '@/types/api'

const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate, back: jest.fn(), canGoBack: () => true }) }))
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }))
jest.setTimeout(20_000)

const LINK = 'https://exemple.sn'
beforeEach(() => {
  process.env.EXPO_PUBLIC_APP_LINK = LINK
})
afterEach(async () => {
  await cleanup()
  jest.clearAllMocks()
})

const SAFE_AREA = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const donor = { id: 1, card_code: 'JD-CDKK-B3TT', blood_group: 'O+', sex: 'F', last_donation_date: '2026-08-20', is_eligible: true } as unknown as DonorProfile
const badge = (id: number, code: string, name: string, required: number, awarded?: string): GamificationBadge => ({
  id,
  code,
  name,
  description: `Description ${name}.`,
  icon: 'award',
  points_bonus: 100,
  category: required ? 'milestone' : 'solidarity',
  required_donations: required,
  awarded_at: awarded,
  unlocked: !!awarded,
})
const profile: GamificationProfile = {
  points: 550,
  donation_points: 300,
  badge_points: 250,
  donations_count: 3,
  level: 3,
  title: 'Gardien de Vie',
  progress_percent: 83,
  next_level_points: 600,
  points_to_next_level: 50,
  earned_badges_count: 2,
  badges: [badge(2, 'regular_donor', 'Donneur Régulier', 3, '2026-08-20T10:00:00Z'), badge(1, 'first_donation', 'Premier Pas', 1, '2025-12-02T10:00:00Z')],
  locked_badges: [badge(3, 'bronze_donor', 'Donneur de Bronze', 5), badge(7, 'life_saver', 'Sauveur en Détresse', 0)],
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } })
  client.setQueryData(QK.donor, donor)
  client.setQueryData(QK.gamification, profile)
  client.setQueryData(QK.history, { donations: [], responses: [] })
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SafeAreaProvider>
  )
}

describe('Mes badges', () => {
  it('dit le rang, ce qui manque pour le suivant et l’avancement de chaque badge', async () => {
    await show(<BadgesScreen />)
    expect(screen.getByText('Gardien de Vie')).toBeTruthy()
    expect(screen.getByText('Encore 50 points pour Héros de Dakar')).toBeTruthy()
    expect(screen.getByText('9')).toBeTruthy()
    expect(screen.getByLabelText('Premier Pas, Obtenu le 2 décembre 2025')).toBeTruthy()
    expect(screen.getByLabelText('Donneur de Bronze, Encore 2 dons, 3 sur 5')).toBeTruthy()
    expect(screen.getByLabelText('Sauveur en Détresse, Donner pour un appel critique')).toBeTruthy()
  })

  it('un badge à gagner mène aux centres, celui des urgences aux alertes', async () => {
    await show(<BadgesScreen />)
    await fireEvent.press(screen.getByLabelText(/^Donneur de Bronze/))
    expect(screen.getByText(/Il se gagne à 5 dons\. Encore 2 dons, au plus tôt en/)).toBeTruthy()
    await fireEvent.press(screen.getByText('Trouver un centre'))
    expect(mockNavigate).toHaveBeenLastCalledWith('/centers')

    await fireEvent.press(screen.getByLabelText(/^Sauveur en Détresse/))
    await fireEvent.press(screen.getByText('Voir les alertes'))
    expect(mockNavigate).toHaveBeenLastCalledWith('/alerts')
  })
})

describe('Inviter un proche', () => {
  it('ouvre WhatsApp avec le message et le lien', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    await show(<InviteScreen />)
    await fireEvent.press(screen.getByText('Envoyer sur WhatsApp'))
    const url = open.mock.calls[0][0]
    expect(url.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(url)).toContain(inviteMessage(donor.card_code, LINK))
    expect(decodeURIComponent(url)).toContain(LINK)
  })

  it('copie le lien et montre le code à scanner', async () => {
    await show(<InviteScreen />)
    await fireEvent.press(screen.getByText('Copier le lien'))
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(LINK)
    expect(await screen.findByText('Lien copié')).toBeTruthy()
    await fireEvent.press(screen.getByText('Montrer le code à scanner'))
    expect(screen.getByLabelText('Code du lien de l’application')).toBeTruthy()
  })
})
