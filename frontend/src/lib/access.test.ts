import { describe, expect, it } from 'vitest'
import { canManage, canOpen, canUseWeb, canView, isSupervisor, primaryRoleLabel, rolesOf } from './access'
import type { Role } from '@/types/api'

const PAGES = ['/', '/beds', '/blood', '/ml', '/facilities', '/profile']

const openable = (roles: Role[]) => PAGES.filter((page) => canOpen(roles, page))

describe('droits par rôle (miroir de security/roles.py)', () => {
  it("l'administrateur général ouvre tout", () => {
    expect(openable(['admin'])).toEqual(PAGES)
  })

  it("l'administrateur général supervise : il consulte tous les domaines sans en opérer aucun", () => {
    for (const domain of ['beds', 'blood'] as const) {
      expect(canView(['admin'], domain)).toBe(true)
      expect(canManage(['admin'], domain)).toBe(false)
    }
    expect(isSupervisor(['admin'])).toBe(true)
    // Même cumulé avec un rôle métier, il reste en lecture seule (comme le backend).
    expect(canManage(['admin', 'blood_manager'], 'blood')).toBe(false)
  })

  it("l'administrateur des lits n'ouvre que les lits", () => {
    expect(openable(['bed_manager'])).toEqual(['/', '/beds', '/profile'])
    expect(canManage(['bed_manager'], 'beds')).toBe(true)
    expect(canManage(['bed_manager'], 'blood')).toBe(false)
  })

  it("l'administrateur du sang ouvre le sang et les prévisions", () => {
    expect(openable(['blood_manager'])).toEqual(['/', '/blood', '/ml', '/profile'])
  })

  it("l'administrateur des lits consulte les lits sans voir le sang", () => {
    expect(canView(['bed_manager'], 'beds')).toBe(true)
    expect(canView(['bed_manager'], 'blood')).toBe(false)
  })

  it('le rôle historique garde ses deux domaines, sans les structures', () => {
    expect(openable(['hospital_staff'])).toEqual(['/', '/beds', '/blood', '/ml', '/profile'])
  })

  it("aucune page d'ambulances : le module est une perspective", () => {
    expect(canOpen(['admin'], '/ambulances')).toBe(true) // page inconnue : NotFound
    expect(PAGES).not.toContain('/ambulances')
  })

  it('les rôles se cumulent', () => {
    expect(openable(['bed_manager', 'blood_manager'])).toEqual(['/', '/beds', '/blood', '/ml', '/profile'])
  })

  it('libellé du rôle principal et fusion role / roles', () => {
    expect(primaryRoleLabel(['bed_manager'])).toBe('Administrateur des lits')
    expect(primaryRoleLabel(['admin', 'donor'])).toBe('Administrateur général')
    expect(rolesOf({ role: 'blood_manager', roles: ['blood_manager', 'donor'] })).toEqual(['blood_manager', 'donor'])
    expect(rolesOf(null)).toEqual([])
  })
})

describe("accès à l'interface web", () => {
  it('refuse les comptes uniquement mobiles', () => {
    expect(canUseWeb(['donor'])).toBe(false)
    expect(canUseWeb([])).toBe(false)
  })

  it('accepte les rôles du tableau de bord, même cumulés avec donneur', () => {
    expect(canUseWeb(['bed_manager', 'donor'])).toBe(true)
    expect(canUseWeb(['hospital_staff'])).toBe(true)
  })
})
