import { welcomeVoice, consentVoice } from '@/features/assistant/answers'
import { audioFileName, forgetVoiceConsent, giveVoiceConsent, hasVoiceConsent, voiceForm } from '@/features/assistant/voiceQuestion'
import { api } from '@/lib/api'
import type { ClipKey } from '@/features/voice/keys'

jest.mock('@/lib/session', () => ({ session: { getAccess: () => 'jeton', getRefresh: () => null } }))

const clips = (...keys: ClipKey[]) => Object.fromEntries(keys.map((key) => [key, key])) as Record<ClipKey, string>

describe('question parlée', () => {
  it('nomme le fichier selon le format enregistré', () => {
    expect(audioFileName('audio/webm;codecs=opus')).toBe('question.webm')
    expect(audioFileName('audio/mp4')).toBe('question.m4a')
    expect(audioFileName('audio/ogg')).toBe('question.ogg')
    expect(audioFileName('')).toBe('question.m4a')
  })

  it('sur téléphone, envoie le fichier local sous le champ « audio »', async () => {
    // FormData de React Native (celui de Node ne connaît pas les fichiers { uri }).
    const original = globalThis.FormData
    class NativeForm {
      parts: unknown[][] = []
      append(...args: unknown[]) {
        this.parts.push(args)
      }
    }
    globalThis.FormData = NativeForm as unknown as typeof FormData
    try {
      const form = (await voiceForm('file:///cache/question.m4a', 'android')) as unknown as NativeForm
      expect(form.parts).toEqual([['audio', { uri: 'file:///cache/question.m4a', name: 'question.m4a', type: 'audio/mp4' }]])
    } finally {
      globalThis.FormData = original
    }
  })

  it('envoie le formulaire tel quel, avec le jeton, sans en-tête JSON', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, text: async () => '{"question":"where","transcript":"Fan ?"}' }))
    globalThis.fetch = fetchMock as unknown as typeof fetch
    const form = new FormData()
    await expect(api.upload('/api/assistant/voix/', form)).resolves.toEqual({ question: 'where', transcript: 'Fan ?' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.body).toBe(form)
    expect(init.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer jeton' })
  })

  it('l’accord est gardé sur le téléphone jusqu’à la déconnexion', async () => {
    expect(await hasVoiceConsent()).toBe(false)
    await giveVoiceConsent()
    expect(await hasVoiceConsent()).toBe(true)
    await forgetVoiceConsent()
    expect(await hasVoiceConsent()).toBe(false)
  })
})

describe('voix du micro', () => {
  it('accueil « micro » seulement si le micro est là et son enregistrement aussi', () => {
    expect(welcomeVoice(clips('assistant_accueil', 'assistant_accueil_micro'), true)).toEqual(['assistant_accueil_micro'])
    expect(welcomeVoice(clips('assistant_accueil', 'assistant_accueil_micro'), false)).toEqual(['assistant_accueil'])
    expect(welcomeVoice(clips('assistant_accueil'), true)).toEqual(['assistant_accueil'])
  })

  it('pas de demande d’accord lue tant qu’elle n’est pas enregistrée', () => {
    expect(consentVoice(clips())).toEqual([])
    expect(consentVoice(clips('assistant_consentement'))).toEqual(['assistant_consentement'])
  })
})
