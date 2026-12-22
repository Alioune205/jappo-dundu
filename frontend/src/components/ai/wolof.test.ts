import { describe, expect, it } from 'vitest'
import { detectIntent } from './assistantEngine'
import { answerNetworkQuestion } from './networkAnswers'
import { STARTERS, isWolof, spokenName, withFrenchHints } from './wolof'

describe('questions en wolof', () => {
  it('reconnaît le wolof, même mêlé de français', () => {
    for (const { wo } of STARTERS) expect(isWolof(wo), wo).toBe(true)
    for (const q of ['Ban hôpital moo gëna fees ?', 'Fann nag, naka la ?', 'Am na lit ci réanimation ?']) {
      expect(isWolof(q), q).toBe(true)
    }
  })

  it('ne prend pas du français pour du wolof', () => {
    for (const q of [
      'Quelles sont les urgences prioritaires et tensions actuelles ?',
      'Quel est l’état des lits disponibles et des services en tension ?',
      'Analyse les demandes de sang ouvertes et les pénuries prévues à 7 jours.',
      'Combien de lits libres à Fann ?',
      'Où en est la situation de la banque de sang ?',
      'Combien d’ambulances sont disponibles ?',
      'La liste de ce que l’on a en stock, ci-dessous',
    ]) {
      expect(isWolof(q), q).toBe(false)
    }
  })

  it('rattache la question au bon domaine', () => {
    expect(detectIntent(withFrenchHints('Ñaata lal ñoo libre ?'))).toBe('beds')
    expect(detectIntent(withFrenchHints('Ñaata lit ñoo libre ?'))).toBe('beds')
    expect(detectIntent(withFrenchHints('Ndax am na ku soxla deret ?'))).toBe('blood')
    expect(detectIntent(withFrenchHints('Ana ambulans yi ?'))).toBe('future')
    expect(detectIntent(withFrenchHints('Lan mooy xew léegi ?'))).toBe('general')
  })

  it.each([
    ['Centre Hospitalier Universitaire de Fann', 'hôpital Fann'],
    ['Centre Hospitalier National de Pikine', 'hôpital Pikine'],
    ['Hôpital Principal de Dakar', 'hôpital Principal'],
    ['Hôpital Général Idrissa Pouye', 'hôpital Idrissa Pouye'],
    ['Hôpital Dalal Jamm', 'hôpital Dalal Jamm'],
    ['Centre National de Transfusion Sanguine (CNTS)', 'CNTS bi'],
  ])('dit %s comme on le dit en wolof', (official, said) => {
    expect(spokenName(official)).toBe(said)
  })

  it('répond en wolof à une question précise', () => {
    const empty = { facilities: [], capacities: [], bloodRequests: [] }
    const answer = answerNetworkQuestion(withFrenchHints('Ndax am na ku soxla deret O- ?'), empty)
    expect(answer?.wolof).toBe('Léegi, kenn soxlawul deret groupe O-.')
  })
})
