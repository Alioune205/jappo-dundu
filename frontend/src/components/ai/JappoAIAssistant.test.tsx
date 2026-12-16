import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { JappoAIAssistant } from './JappoAIAssistant'
import type { AssistantAnswer } from './assistantApi'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({ api }))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, username: 'admin', first_name: 'Moussa', full_name: 'Moussa Diop' }, roles: ['admin'] }),
}))

const answer: AssistantAnswer = {
  id: 7,
  question: 'Combien de lits de réanimation sont libres ?',
  kind: 'data',
  headline: 'Réanimation : 13 lits libres sur 100 au niveau national (87 % d’occupation).',
  blocks: [
    { type: 'figures', items: [{ label: 'Lits libres', value: '13', unit: 'sur 100' }, { label: 'Occupation', value: '87 %', tone: 'warning' }] },
    {
      type: 'table',
      title: 'Services les plus occupés',
      columns: ['Service', 'Établissement', 'Lits libres', 'Occupation'],
      rows: [['Réanimation', 'Hôpital Général Idrissa Pouye', '0 / 14', '100 %']],
      tones: ['critical'],
    },
  ],
  sources: [{ kind: 'data', label: 'Lits · capacités déclarées', detail: 'national', updated_at: new Date().toISOString(), stale: false }],
  actions: [{ label: 'Ouvrir la page Lits', to: '/beds' }],
  follow_ups: ['Quels services de réanimation sont pleins ?'],
  notice: '2 services n’ont pas confirmé leurs chiffres depuis plus de 12 h.',
  generated_by: 'rules',
}

describe('JappoAIAssistant', () => {
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    api.get.mockResolvedValue({ suggestions: ['Fais le point de la situation', 'Combien de lits de réanimation sont libres ?'] })
  })

  it('n’affiche rien quand le panneau est fermé', () => {
    renderWithProviders(<JappoAIAssistant isOpen={false} onClose={() => {}} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('accueille par le prénom et propose les questions du rôle', async () => {
    renderWithProviders(<JappoAIAssistant isOpen onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: /Jappo IA/i })).toBeInTheDocument()
    expect(screen.getByText('Bonjour Moussa.')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Fais le point de la situation/i })).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/api/assistant/suggestions/')
  })

  it('pose la question au serveur et affiche la réponse structurée avec ses sources', async () => {
    api.post.mockResolvedValue(answer)
    const onClose = vi.fn()
    renderWithProviders(<JappoAIAssistant isOpen onClose={onClose} />)

    fireEvent.click(await screen.findByRole('button', { name: /lits de réanimation sont libres/i }))

    expect(await screen.findByText(/13 lits libres sur 100/)).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledWith('/api/assistant/ask/', { question: 'Combien de lits de réanimation sont libres ?' })
    expect(screen.getByText('Hôpital Général Idrissa Pouye')).toBeInTheDocument()
    expect(screen.getByText('Lits · capacités déclarées')).toBeInTheDocument()
    expect(screen.getByText(/pas confirmé leurs chiffres/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ouvrir la page Lits/ })).toHaveAttribute('href', '/beds')
    expect(screen.getByRole('button', { name: 'Quels services de réanimation sont pleins ?' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Oui, réponse utile/ }))
    expect(api.post).toHaveBeenCalledWith('/api/assistant/feedback/', { exchange_id: 7, helpful: true })

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('propose de réessayer quand le serveur est injoignable', async () => {
    api.post.mockRejectedValueOnce(new Error('réseau')).mockResolvedValueOnce(answer)
    renderWithProviders(<JappoAIAssistant isOpen onClose={() => {}} />)

    const input = screen.getByRole('textbox', { name: /Votre question/ })
    fireEvent.change(input, { target: { value: 'lits de réa' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    fireEvent.click(await screen.findByRole('button', { name: /Réessayer/ }))
    expect(await screen.findByText(/13 lits libres sur 100/)).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledTimes(2)
  })
})
