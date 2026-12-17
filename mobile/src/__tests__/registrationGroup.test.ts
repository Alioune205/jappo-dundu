import { forgetRegistrationGroup, registrationGroup, rememberRegistrationGroup } from '@/features/auth/registrationGroup'

describe('groupe choisi à l’inscription', () => {
  afterEach(() => forgetRegistrationGroup())

  it('est gardé jusqu’au profil donneur, puis oublié', () => {
    expect(registrationGroup()).toBeNull()
    rememberRegistrationGroup('O+')
    expect(registrationGroup()).toBe('O+')
    // Relu sans être consommé : un second rendu de la page le retrouve.
    expect(registrationGroup()).toBe('O+')
    forgetRegistrationGroup()
    expect(registrationGroup()).toBeNull()
  })

  it('distingue « Je ne sais pas » (vide) d’aucun choix (null)', () => {
    rememberRegistrationGroup('')
    expect(registrationGroup()).toBe('')
    rememberRegistrationGroup(null)
    expect(registrationGroup()).toBeNull()
  })
})
