import React, { Suspense } from 'react'
import { Navigate, Outlet } from 'react-router'
import { useAuth } from '@/context/AuthContext'
import { Spinner } from '@/components/ui/Spinner'

/**
 * Attente du code d'un module : la silhouette d'un écran (titre, tuiles,
 * deux cartes) au lieu d'un texte « Chargement… ». Elle n'apparaît qu'après
 * 350 ms : un module déjà en cache s'affiche sans aucun clignotement.
 */
const PageLoader: React.FC = () => (
  <div className="page-loader" role="status">
    <span className="sr-only">Chargement…</span>
    <div className="skeleton h-9 w-72 rounded-xl" />
    <div className="skeleton mt-3 h-4 w-96 max-w-full" />
    <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skeleton h-[9.5rem] rounded-[1.25rem]" />
      ))}
    </div>
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
      <div className="skeleton h-80 rounded-[1.25rem]" />
      <div className="skeleton h-80 rounded-[1.25rem]" />
    </div>
  </div>
)

/** `bare` : pages publiques (accueil, connexion), qui n'ont pas la silhouette d'un tableau de bord. */
export const SuspenseWrapper: React.FC<{ children: React.ReactNode; bare?: boolean }> = ({ children, bare = false }) => (
  <Suspense fallback={bare ? <div className="h-full bg-canvas" /> : <PageLoader />}>{children}</Suspense>
)

/** Équipe Jappo Dundu (super administrateur) ; le serveur refuse de toute façon les autres comptes. */
export const RequireTeam: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth()
  return user?.is_team ? children : <Navigate to="/" replace />
}

export const RequireAuth: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas">
        <Spinner label="Ouverture de la session…" />
      </div>
    )
  }

  if (!isAuthenticated) {
    // Visiteur non connecté : la page d'accueil publique (lien vers la connexion).
    return <Navigate to="/bienvenue" replace />
  }

  return <Outlet />
}
