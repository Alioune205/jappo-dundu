import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, apiRequest, ApiError, onSessionExpired, refreshTokens } from '@/lib/api'
import { session } from '@/lib/session'
import { canUseWeb, rolesOf } from '@/lib/access'
import type { Account, LoginResponse, Role } from '@/types/api'

interface AuthContextType {
  user: Account | null
  tokenUser: LoginResponse['user'] | null
  isAuthenticated: boolean
  isLoading: boolean
  error: string | null
  /** Renvoie le compte connecté (null si son profil n'a pas pu être lu). */
  login: (username: string, password: string, otp?: string) => Promise<Account | null>
  logout: () => Promise<void>
  refreshProfile: () => Promise<unknown>
  hasRole: (...roles: Role[]) => boolean
  isAdmin: boolean
  isHospitalStaff: boolean
  /** Tous les rôles de l'utilisateur (rôle principal compris). */
  roles: Role[]
}

export const MOBILE_ONLY_MESSAGE =
  "Ce compte n'a pas accès à l'interface web : utilisez l'application mobile Jappo Dundu."

/** Nouvelles tentatives du chargement du profil sur erreur passagère (0,4 s, 0,8 s, 1,6 s). */
const PROFILE_RETRIES = 3

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<Account | null>(null)
  const [tokenUser, setTokenUser] = useState<LoginResponse['user'] | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  /**
   * Ferme la session sur ce poste. Les postes sont partagés : les données déjà
   * chargées partent avec elle, sinon le compte suivant les verrait.
   */
  const endSession = useCallback(() => {
    session.clear()
    setUser(null)
    setTokenUser(null)
    queryClient.clear()
  }, [queryClient])

  const fetchProfile = useCallback(async () => {
    const generation = session.getGeneration()
    for (let attempt = 0; ; attempt++) {
      try {
        const account = await api.get<Account>('/api/users/me/')
        // Session fermée pendant l'attente : ce profil n'est plus celui du poste.
        if (session.getGeneration() !== generation) return false
        if (!canUseWeb(rolesOf(account))) {
          // Donneur : le serveur refuserait chaque module, la
          // session web n'est pas ouverte (et son refresh token est révoqué).
          const refresh = session.getRefresh()
          if (refresh) await api.post('/api/auth/logout/', { refresh }).catch(() => undefined)
          endSession()
          setError(MOBILE_ONLY_MESSAGE)
          return false
        }
        setUser(account)
        setError(null)
        return account
      } catch (err) {
        if (session.getGeneration() !== generation) return false
        const status = err instanceof ApiError ? err.status : 0
        // Seul un refus d'authentification invalide la session. Une erreur
        // passagère (429 limitation de débit, 5xx, réseau) ne doit jamais
        // déconnecter un responsable de garde : on réessaie, puis on garde la session.
        if (status === 401 || status === 403) {
          endSession()
          return false
        }
        if (attempt >= PROFILE_RETRIES) {
          setError(err instanceof Error ? err.message : 'Profil indisponible.')
          return false
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt))
      }
    }
  }, [endSession])

  useEffect(() => {
    const initAuth = async () => {
      const generation = session.getGeneration()
      if (session.getRefresh()) {
        // Rafraîchissement mutualisé (refreshTokens) : le backend fait tourner
        // le refresh token et révoque l'ancien. Deux appels parallèles — effet
        // exécuté deux fois (StrictMode), requête concurrente — présenteraient
        // le même jeton : le second serait refusé et déconnecterait l'utilisateur.
        if (await refreshTokens()) await fetchProfile()
        else if (session.getGeneration() === generation) endSession()
      }
      setIsLoading(false)
    }

    initAuth()

    return onSessionExpired(endSession)
  }, [fetchProfile, endSession])

  const login = async (username: string, password: string, otp?: string) => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await api.post<LoginResponse>('/api/auth/token/', { username, password, ...(otp ? { otp } : {}) })
      // Rien du compte précédent ne reste, même s'il ne s'est pas déconnecté.
      endSession()
      session.setTokens(data.access, data.refresh)
      setTokenUser(data.user)
      if (!canUseWeb(rolesOf(data.user))) {
        await api.post('/api/auth/logout/', { refresh: data.refresh }).catch(() => undefined)
        endSession()
        throw new Error(MOBILE_ONLY_MESSAGE)
      }
      return (await fetchProfile()) || null
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Identifiants invalides'
      setError(message)
      throw err
    } finally {
      setIsLoading(false)
    }
  }

  const logout = useCallback(async () => {
    const refresh = session.getRefresh()
    // L'écran se vide tout de suite, même si le serveur tarde ou ne répond pas.
    endSession()
    if (refresh) {
      // Route publique : le jeton à révoquer suffit. L'erreur réseau est ignorée.
      await apiRequest('/api/auth/logout/', { method: 'POST', body: { refresh }, auth: false }).catch(() => undefined)
    }
  }, [endSession])

  const hasRole = useCallback(
    (...roles: Role[]) => {
      if (!user) return false
      const userRoles = user.roles || (user.role ? [user.role] : [])
      return roles.some((r) => userRoles.includes(r))
    },
    [user]
  )

  const isAdmin = hasRole('admin')
  const isHospitalStaff = hasRole('hospital_staff')
  const roles = useMemo(() => rolesOf(user), [user])

  return (
    <AuthContext.Provider
      value={{
        user,
        tokenUser,
        isAuthenticated: !!user,
        isLoading,
        error,
        login,
        logout,
        refreshProfile: fetchProfile,
        hasRole,
        isAdmin,
        isHospitalStaff,
        roles,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth doit être utilisé au sein d’un AuthProvider')
  }
  return context
}
