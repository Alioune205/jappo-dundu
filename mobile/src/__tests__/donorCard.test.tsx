import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { DonorCard } from '@/features/card/DonorCard'
import { donationStatus } from '@/features/card/status'

const now = new Date(2026, 11, 26, 10)
const donor = { is_eligible: true, next_eligible_date: null, ineligibility_reasons: [] }

describe('Ma carte : puis-je donner ?', () => {
  it('oui', () => {
    expect(donationStatus(donor, now)).toEqual({ lead: 'Vous pouvez donner', accent: 'aujourd’hui.' })
  })

  it('après un don récent, la date du prochain', () => {
    const status = donationStatus({ is_eligible: false, next_eligible_date: '2027-02-14', ineligibility_reasons: ['Délai entre deux dons'] }, now)
    expect(status).toEqual({ lead: 'Prochain don', accent: 'le 14 février 2027.' })
  })

  it('pour une autre raison, la raison et jamais une date déjà passée', () => {
    const status = donationStatus({ is_eligible: false, next_eligible_date: '2026-10-01', ineligibility_reasons: ['Poids inférieur à 50 kg'] }, now)
    expect(status).toEqual({ lead: 'Pas de don', accent: 'pour le moment.', reason: 'Poids inférieur à 50 kg' })
  })
})

describe('Ma carte : la carte', () => {
  const card = (props: Partial<React.ComponentProps<typeof DonorCard>> = {}) => (
    <DonorCard name="Awa Ndiaye" code="JD-CDKK-B3TT" group="O-" width={342} turned={false} onPress={() => {}} {...props} />
  )

  it('dit le nom et le groupe, puis le code une fois retournée', async () => {
    const view = await render(card())
    expect(screen.getByLabelText('Carte de donneur, Awa Ndiaye, groupe O négatif')).toBeTruthy()
    await view.rerender(card({ turned: true }))
    expect(screen.getByLabelText('Code de ma carte : JD-CDKK-B3TT')).toBeTruthy()
  })

  it('se retourne quand on la touche', async () => {
    const onPress = jest.fn()
    await render(card({ onPress }))
    await fireEvent.press(screen.getByRole('button'))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('groupe inconnu : « ? »', async () => {
    await render(card({ group: '' }))
    expect(screen.getByText('?')).toBeTruthy()
    expect(screen.getByLabelText('Carte de donneur, Awa Ndiaye, groupe inconnu')).toBeTruthy()
  })
})
