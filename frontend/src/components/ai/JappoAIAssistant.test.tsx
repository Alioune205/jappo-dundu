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
    const bedPrompt = await screen.findByRole('button', { name: /Combien de lits sont libres/i }, { timeout: 2000 })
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
    fireEvent.click(screen.getByRole('button', { name: 'Voir en français' }))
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
    fireEvent.click(screen.getByRole('button', { name: 'Voir en français' }))
    expect(screen.getByText('Fann est le plus plein.')).toBeInTheDocument()
    // Le modèle n'a demandé aucun tableau : la phrase suffit.
    expect(screen.queryByText('Lits libres')).not.toBeInTheDocument()
    // Question écrite : la voix ne part que si on la demande.
    expect(play).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Écouter' }))
    expect(play).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Arrêter' })).toBeInTheDocument()
  })

  it('répond à une salutation sans donner de chiffres', async () => {
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await ask('Salam aleykoum')
    expect(await screen.findByText(/En quoi puis-je vous aider|Lan laa la mëna jàppale/, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.queryByText('Lits libres')).not.toBeInTheDocument()
    expect(screen.queryByText(/Données lues/)).not.toBeInTheDocument()
  })

  it('montre le tableau choisi par le modèle et propose la suite', async () => {
    api.post.mockResolvedValue({ answer: 'Il y a **7** lits libres.', provider: 'gemini', display: 'lits', suggestions: ['Et en réanimation ?'] })
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await ask('Combien de lits ?')
    expect(await screen.findByText('Lits libres', {}, { timeout: 3000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Et en réanimation ?' }))
    expect(api.post).toHaveBeenLastCalledWith('/api/assistant/ask/', {
      question: 'Et en réanimation ?',
      history: [
        { role: 'user', content: 'Combien de lits ?' },
        { role: 'assistant', content: 'Il y a **7** lits libres.' },
      ],
    })
  })

  it('montre l’attente à la place de la réponse, même si les données du site tardent', async () => {
    let answer: (value: unknown) => void = () => {}
    api.post.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    api.get.mockReturnValue(new Promise(() => {}))
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await ask('Ñaata lit ñoo libre ci Fann ?')
    expect(screen.getByText('Je réfléchis…')).toBeInTheDocument()
    answer({ answer: 'Ci Fann, am na 17 lit yu libre.', provider: 'gemini', display: null })
    expect(await screen.findByText('Ci Fann, am na 17 lit yu libre.')).toBeInTheDocument()
    expect(screen.queryByText('Je réfléchis…')).not.toBeInTheDocument()
  })

  it('n’affiche pas de micro quand le serveur ne sait pas transcrire', async () => {
    renderWithProviders(<JappoAIAssistant isOpen={true} onClose={() => {}} />)
    await screen.findByLabelText('Question pour l’assistant IA')
    expect(screen.queryByRole('button', { name: /micro/i })).not.toBeInTheDocument()
  })

  it.each([
    ['bed_manager', 'Combien de lits sont libres ?', 'Qui a besoin de sang ?'],
    ['blood_manager', 'Qui a besoin de sang ?', 'Combien de lits sont libres ?'],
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

