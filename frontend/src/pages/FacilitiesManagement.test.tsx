import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { facility } from '@/test/fixtures'
import { FacilitiesManagement } from './FacilitiesManagement'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({ ...(await importOriginal<object>()), api }))
// Panneaux annexes (demandes d'adhésion, interopérabilité, journal) : hors sujet ici.
vi.mock('@/lib/features', () => ({ FULL_FEATURES: false }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, roles: ['admin'], isAdmin: true }) }))

const principal = facility({ id: 1, name: 'Hôpital Principal de Dakar', facility_type: 'hospital' })
const cnts = facility({ id: 2, name: 'CNTS', facility_type: 'blood_bank' })

describe('Structures — comptes', () => {
  beforeEach(() => {
    api.post.mockReset()
    api.get.mockImplementation((url: string) =>
      Promise.resolve(url.startsWith('/api/users/') ? { count: 0, results: [] } : { results: [principal, cnts] })
    )
  })

  const openForm = async () => {
    renderWithProviders(<FacilitiesManagement />)
    fireEvent.click(screen.getByRole('tab', { name: /Comptes/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau compte' }))
    return within(await screen.findByRole('dialog', { name: 'Nouveau compte' }))
  }

  it('montre le personnel d’abord, sans les donneurs de l’application', async () => {
    renderWithProviders(<FacilitiesManagement />)
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith('/api/users/', expect.objectContaining({ role: 'staff' }))
    )
  })

  it('crée un compte depuis le panneau latéral, avec un établissement permis pour le rôle', async () => {
    api.post.mockResolvedValue({ id: 9, username: 'dr.fall', full_name: 'Awa Fall' })
    const form = await openForm()
    fireEvent.change(form.getByLabelText('Prénom'), { target: { value: 'Awa' } })
    fireEvent.change(form.getByLabelText('Nom'), { target: { value: 'Fall' } })
    fireEvent.change(form.getByLabelText('Identifiant'), { target: { value: 'dr.fall' } })
    fireEvent.click(form.getByRole('button', { name: 'Générer' }))
    expect((form.getByLabelText('Mot de passe initial') as HTMLInputElement).value).toHaveLength(12)

    // Un centre de transfusion n'a pas de lits : il n'est proposé qu'à l'administrateur du sang.
    await form.findByRole('option', { name: /Hôpital Principal/ })
    expect(form.queryByRole('option', { name: /CNTS/ })).not.toBeInTheDocument()
    expect(form.getByRole('button', { name: 'Créer le compte' })).toBeDisabled()
    fireEvent.click(form.getByRole('radio', { name: /Admin. du sang/ }))
    fireEvent.change(form.getByLabelText('Établissement'), { target: { value: '2' } })
    fireEvent.click(form.getByRole('button', { name: 'Créer le compte' }))

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/api/users/',
        expect.objectContaining({ first_name: 'Awa', username: 'dr.fall', role: 'blood_manager', facility_id: 2 })
      )
    )
    expect(await screen.findByText(/Le compte de Awa Fall est créé/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('ne demande pas d’établissement pour un administrateur général', async () => {
    const form = await openForm()
    fireEvent.click(form.getByRole('radio', { name: /Admin. général/ }))
    expect(form.queryByLabelText('Établissement')).not.toBeInTheDocument()
  })
})
