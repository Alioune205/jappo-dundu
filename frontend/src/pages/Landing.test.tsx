import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { Landing } from './Landing'

const auth = vi.hoisted(() => ({ isAuthenticated: false }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))

describe('Landing', () => {
  it('présente les deux modules au même niveau, et le don de sang', () => {
    auth.isAuthenticated = false
    renderWithProviders(<Landing />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /Mieux coordonner\s*les ressources\.\s*Sauver des vies\./,
    )
    for (const name of ['Jappo Sang', 'Jappo Lits']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    }
    // La coordination des ambulances est une perspective : pas de module présenté.
    expect(screen.queryByRole('heading', { name: 'Jappo Ambulance' })).not.toBeInTheDocument()
    // Parcours d'une urgence, vision, sécurité, don de sang.
    expect(screen.getByRole('heading', { name: 'Un hôpital cherche un lit' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Une solution essentielle/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Vos données, notre priorité' })).toBeInTheDocument()
    expect(screen.getByText('Avoir entre 18 et 60 ans')).toBeInTheDocument()
    // Groupes en tension publiés par le CNTS (l'alerte du téléphone illustre aussi O−).
    expect(within(screen.getByRole('list', { name: 'Groupes recherchés' })).getByText('O−')).toBeInTheDocument()
    // La source et la mention « non officiel » restent visibles.
    expect(screen.getByText(/n’est pas un service officiel du CNTS/)).toBeInTheDocument()
  })

  it('reste fidèle au prototype : sans ambulance active, avec prévisions, étapes et équipe', () => {
    auth.isAuthenticated = false
    const { container } = renderWithProviders(<Landing />)
    // Plus de bandeau SAMU ni d'appel d'urgence : la page ne promet pas le transport.
    expect(container.textContent).not.toMatch(/SAMU|1515/)
    expect(container.querySelector('a[href^="tel:"]')).toBeNull()
    // Les ambulances n'apparaissent que comme une prochaine étape.
    expect(screen.getByRole('heading', { name: /Voir venir la pénurie/ })).toBeInTheDocument()
    expect(screen.getByText('Coordination des ambulances')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Un projet de fin d’études' })).toBeInTheDocument()
    // Le sens du nom est le même que dans le rapport.
    expect(container.textContent).toContain('« Soigner ensemble »')
    expect(container.textContent).not.toContain('Connecter la vie')
    // Les fonctionnalités de chaque module sont listées.
    expect(screen.getByRole('list', { name: 'Fonctionnalités de Jappo Sang' })).toBeInTheDocument()
  })

  it("mène à la connexion, ou à l'espace du compte déjà connecté", () => {
    auth.isAuthenticated = false
    const { unmount } = renderWithProviders(<Landing />)
    expect(screen.getAllByRole('link', { name: /espace pro/i })[0]).toHaveAttribute('href', '/login')
    unmount()

    auth.isAuthenticated = true
    renderWithProviders(<Landing />)
    expect(screen.getAllByRole('link', { name: /mon espace/i })[0]).toHaveAttribute('href', '/')
  })
})
