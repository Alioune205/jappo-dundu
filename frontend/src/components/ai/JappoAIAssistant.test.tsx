import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { bloodRequest, capacity } from '@/test/fixtures'
import { JappoAIAssistant } from './JappoAIAssistant'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({ api, API_BASE_URL: '', ApiError: class extends Error {} }))

const auth = vi.hoisted(() => ({
  user: { id: 1, username: 'admin', first_name: 'Moussa', full_name: 'Moussa Diop' },
  roles: ['admin'] as string[],
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, roles: auth.roles }),
}))

const RESPONSES: Record<string, unknown> = {
  '/api/lits/capacities/summary/': [
    capacity({ id: 1, category_display: 'Réanimation', total_beds: 10, occupied_beds: 9, available_beds: 1 }),
    capacity({ id: 2, category: 'surgery', category_display: 'Chirurgie', total_beds: 10, occupied_beds: 4, available_beds: 6 }),
  ],
  '/api/sang/requests/': {
    results: [bloodRequest({ id: 1, urgency: 'critical', blood_group: 'O-', units_remaining: 4 })],
  },
  '/api/ml/predictions/summary/': [{ region: 'dakar', critical_count: 2, warning_count: 1, normal_count: 3 }],
}

describe('JappoAIAssistant', () => {
  beforeEach(() => {
    auth.roles = ['admin']
    api.get.mockClear()
    api.post.mockReset().mockRejectedValue(new Error('Assistant IA indisponible'))
    api.get.mockImplementation(async (path: string) => RESPONSES[path])
  })

  it('n’affiche rien quand isOpen vaut false', () => {
    renderWithProviders(<JappoAIAssistant isOpen={false} onClose={() => {}} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('ouvre le tiroir, présente les suggestions rapides et synthétise les données réelles', async () => {
    const onClose = vi.fn()
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={onClose} />)

    expect(screen.getByRole('dialog', { name: /Jappo IA/i })).toBeInTheDocument()
    const bedPrompt = await screen.findByRole('button', { name: /Lits & services hospitaliers en tension/i }, { timeout: 2000 })
    expect(screen.getByText(/Bonjour Moussa/i)).toBeInTheDocument()

    fireEvent.click(bedPrompt)

    expect(await screen.findByText(/7 lits libres sur 20/i, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByText('Réanimation')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  const ask = async (question: string) => {
    const input = await screen.findByLabelText('Question pour l’assistant IA', {}, { timeout: 2000 })
    fireEvent.change(input, { target: { value: question } })
    fireEvent.keyDown(input, { key: 'Enter' })
  }

  it('répond en wolof à une question en wolof, même sans modèle de langage', async () => {
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await ask('Ñaata lal ñoo libre ?')
    expect(await screen.findByText(/Léegi, am na 7 lit yu libre ci 20/i, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText(/7 lits libres sur 20/i)).toBeInTheDocument()
  })

  it('affiche la réponse wolof du modèle, sa traduction et la lit à la demande', async () => {
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    api.post.mockResolvedValue({
      answer: 'Fann moo gëna fees.',
      provider: 'gemini',
      language: 'wo',
      translation: 'Fann est le plus plein.',
      transcript: null,
      audio: '/api/assistant/voix/audio/abc/',
    })
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await ask('Ban hôpital moo gëna fees ?')
    expect(await screen.findByText('Fann moo gëna fees.', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText('Fann est le plus plein.')).toBeInTheDocument()
    // Question écrite : la voix ne part que si on la demande.
    expect(play).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Écouter' }))
    expect(play).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Arrêter' })).toBeInTheDocument()
  })

  it('n’affiche pas de micro quand le serveur ne sait pas transcrire', async () => {
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await screen.findByLabelText('Question pour l’assistant IA')
    expect(screen.queryByRole('button', { name: /micro/i })).not.toBeInTheDocument()
  })

  it.each([
    ['bed_manager', 'Combien de lits libres ?', 'Qui a besoin de sang ?'],
    ['blood_manager', 'Qui a besoin de sang ?', 'Combien de lits libres ?'],
  ])('donne le micro et l’IA au rôle %s, avec les suggestions de son domaine', async (role, shown, hidden) => {
    auth.roles = [role]
    vi.stubGlobal('MediaRecorder', class {})
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
    api.get.mockImplementation(async (path: string) =>
      path === '/api/assistant/ask/' ? { ia: true, micro: true, voix: true } : RESPONSES[path]
    )
    try {
      renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
      expect(await screen.findByRole('button', { name: /micro/i }, { timeout: 2000 })).toBeInTheDocument()
      expect(screen.getByText(shown)).toBeInTheDocument()
      expect(screen.queryByText(hidden)).not.toBeInTheDocument()
      await ask('Que dois-je surveiller ?')
      expect(api.post).toHaveBeenCalledWith('/api/assistant/ask/', expect.objectContaining({ question: 'Que dois-je surveiller ?' }))
    } finally {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(navigator, 'mediaDevices')
    }
  })

  it('répond que les ambulances sont une perspective, sans rien inventer', async () => {
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    const input = await screen.findByLabelText('Question pour l’assistant IA', {}, { timeout: 2000 })
    fireEvent.change(input, { target: { value: 'Combien d’ambulances sont disponibles ?' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText(/prévue dans les perspectives du projet/i, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('ambulances'), expect.anything())
  })
})

