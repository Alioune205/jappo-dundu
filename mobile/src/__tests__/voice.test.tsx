import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { createAudioPlayer } from 'expo-audio'
import { alertClips, alertVoice, eligibilityClip, eligibilityVoice, facilityClip } from '@/features/voice/messages'
import { playVoice, stopVoice } from '@/features/voice/player'
import { VoiceButton } from '@/features/voice/VoiceButton'
import type { ClipKey } from '@/features/voice/keys'
import type { NearbyRequest } from '@/types/api'

afterEach(async () => {
  await act(async () => stopVoice())
  await cleanup()
})

/** Enregistrements simulés : la « source » est le nom du morceau. */
const clips = (...keys: ClipKey[]) => Object.fromEntries(keys.map((key) => [key, key])) as Record<ClipKey, string>

const request = (urgency: NearbyRequest['urgency'], facility: string, group: NearbyRequest['blood_group']) => ({
  urgency,
  blood_group: group,
  facility: { id: 1, name: facility, city: 'Dakar', region: 'dakar' as const, latitude: null, longitude: null },
})

describe('établissement', () => {
  it('reconnaît les hôpitaux du pilote de Dakar, accents et casse compris', () => {
    expect(facilityClip('Centre Hospitalier Universitaire de Fann')).toBe('hopital_fann')
    expect(facilityClip('Hôpital Principal de Dakar')).toBe('hopital_principal')
    expect(facilityClip('HOPITAL DALAL JAMM')).toBe('hopital_dalal_jamm')
    expect(facilityClip('Hôpital Général Idrissa Pouye')).toBe('hopital_idrissa_pouye')
    expect(facilityClip('Centre Hospitalier National de Pikine')).toBe('hopital_pikine')
    expect(facilityClip('Centre National de Transfusion Sanguine (CNTS)')).toBe('cnts')
  })

  it('un centre régional ou un hôpital inconnu n’a pas d’enregistrement', () => {
    expect(facilityClip('Centre de Transfusion Sanguine de Thiès')).toBeNull()
    expect(facilityClip('Hôpital régional de Ziguinchor')).toBeNull()
  })
})

describe('message d’une alerte', () => {
  it('gravité, hôpital, groupe, puis l’action', () => {
    expect(alertClips(request('critical', 'Centre Hospitalier Universitaire de Fann', 'O-'))).toEqual([
      'critique',
      'hopital_fann',
      'groupe_O_negatif',
      'action',
    ])
  })

  it('sans enregistrement du nom de l’hôpital, le message saute ce morceau', () => {
    const all = clips('urgent', 'groupe_AB_positif', 'action')
    expect(alertVoice(request('urgent', 'Hôpital régional de Ziguinchor', 'AB+'), all)).toEqual([
      'urgent',
      'groupe_AB_positif',
      'action',
    ])
  })

  it('sans la gravité ou le groupe, pas de message (donc pas de bouton)', () => {
    expect(alertVoice(request('normal', 'Hôpital Principal de Dakar', 'B-'), clips('normal', 'action'))).toEqual([])
    expect(alertVoice(request('normal', 'Hôpital Principal de Dakar', 'B-'), clips('groupe_B_negatif'))).toEqual([])
  })
})

describe('aptitude du donneur', () => {
  const donor = (reasons: string[], extra = {}) => ({ is_eligible: false, is_available: true, ineligibility_reasons: reasons, ...extra })

  it('peut donner, ou indisponible', () => {
    expect(eligibilityClip({ is_eligible: true, is_available: true, ineligibility_reasons: [] })).toBe('peut_donner')
    expect(eligibilityClip(donor(['Vous vous êtes déclaré indisponible.'], { is_available: false }))).toBe('indisponible')
  })

  it('lit la raison principale, dans l’ordre du serveur (textes de backend/sang/eligibility.py)', () => {
    expect(eligibilityClip(donor(['Il faut avoir au moins 18 ans.']))).toBe('age_min')
    expect(eligibilityClip(donor(["L'âge maximal pour donner est de 60 ans."]))).toBe('age_max')
    expect(eligibilityClip(donor(['Il faut peser au moins 50 kg.']))).toBe('poids')
    expect(
      eligibilityClip(
        donor([
          'Délai depuis le dernier don non écoulé : prochain don possible le 24/01/2027.',
          'Nombre maximal de dons sur un an atteint (4) : prochain don possible le 02/03/2027.',
        ])
      )
    ).toBe('recuperation')
    expect(eligibilityClip(donor(['Nombre maximal de dons sur un an atteint (3) : prochain don possible le 02/03/2027.']))).toBe(
      'plafond_annuel'
    )
  })

  it('raison sans phrase (compte désactivé) : seulement l’explication, sinon rien', () => {
    expect(eligibilityClip(donor(['Le compte est désactivé.']))).toBeNull()
    expect(eligibilityVoice(donor(['Le compte est désactivé.']), clips('recuperation'))).toEqual([])
    expect(eligibilityVoice(donor(['Le compte est désactivé.']), clips('recuperation', 'explication_don'))).toEqual([
      'explication_don',
    ])
  })

  it('la phrase d’aptitude puis l’explication, chacune si elle est enregistrée', () => {
    const eligible = { is_eligible: true, is_available: true, ineligibility_reasons: [] }
    expect(eligibilityVoice(eligible, clips('peut_donner', 'explication_don'))).toEqual(['peut_donner', 'explication_don'])
    expect(eligibilityVoice(donor(['Il faut peser au moins 50 kg.']), clips('poids', 'explication_don'))).toEqual([
      'poids',
      'explication_don',
    ])
    expect(eligibilityVoice(eligible, clips('peut_donner'))).toEqual(['peut_donner'])
    expect(eligibilityVoice(eligible, clips('explication_don'))).toEqual(['explication_don'])
    expect(eligibilityVoice(eligible, clips())).toEqual([])
  })
})

describe('lecture', () => {
  const player = () => (createAudioPlayer as jest.Mock).mock.results[0].value

  it('enchaîne les morceaux puis s’arrête', async () => {
    await act(async () => playVoice('alerte', ['critique', 'groupe_O_negatif', 'action']))
    expect(player().replace).toHaveBeenLastCalledWith('critique')
    await act(async () => player().finish())
    expect(player().replace).toHaveBeenLastCalledWith('groupe_O_negatif')
    await act(async () => player().finish())
    expect(player().replace).toHaveBeenLastCalledWith('action')
    expect(player().play).toHaveBeenCalledTimes(3)
  })

  it('le bouton lance puis arrête le message ; sans enregistrement, pas de bouton', async () => {
    const { rerender } = await render(<VoiceButton id="test" sources={[]} />)
    expect(screen.queryByLabelText('Écouter en wolof')).toBeNull()

    await rerender(<VoiceButton id="test" sources={['peut_donner']} />)
    await fireEvent.press(screen.getByLabelText('Écouter en wolof'))
    expect(player().replace).toHaveBeenLastCalledWith('peut_donner')
    await fireEvent.press(screen.getByLabelText('Arrêter le message en wolof'))
    expect(screen.getByLabelText('Écouter en wolof')).toBeTruthy()

    // Fin naturelle : le bouton redevient « Écouter ».
    await fireEvent.press(screen.getByLabelText('Écouter en wolof'))
    expect(screen.getByLabelText('Arrêter le message en wolof')).toBeTruthy()
    await act(async () => player().finish())
    expect(screen.getByLabelText('Écouter en wolof')).toBeTruthy()
  })
})
