import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowUpRight, Check, Eye, EyeOff, TriangleAlert } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { DEMO_ACCOUNTS } from '@/lib/demoAccounts'
import { markEntrance, prefersReducedMotion } from '@/lib/entrance'

/** Durée de la sortie de la carte (voir .login-card[data-leaving] dans index.css). */
const LEAVE_MS = 640

/** Couleurs de la maquette : panneau bordeaux, texte et bouton crème. */
const PANEL = 'bg-[#510113] bg-gradient-to-br from-[#5a0214] to-[#4c0111]'

const fieldClass =
  'h-[52px] w-full rounded-lg border border-[#f6ecdc]/80 bg-transparent px-5 font-editorial text-[1.0625rem] text-[#f6ecdc] outline-none transition-colors placeholder:text-[#f6ecdc]/55 hover:border-[#f6ecdc] focus:border-[#f6ecdc] focus:ring-3 focus:ring-[#f6ecdc]/20'

const labelClass = 'mb-2 block font-editorial text-[1.0625rem] text-[#f6ecdc]'

/** Les deux médecins devant le cercle rouge : moitié droite sur grand écran, bandeau sur mobile. */
const DoctorsPhoto: React.FC<{ className?: string }> = ({ className = '' }) => (
  <picture>
    <source srcSet="/images/login/medecins-cercle.webp" type="image/webp" />
    <img
      src="/images/login/medecins-cercle.jpg"
      alt=""
      aria-hidden="true"
      className={`absolute inset-0 h-full w-full object-cover ${className}`}
    />
  </picture>
)

/**
 * Connexion de l'espace administrateur, d'après la maquette de l'équipe :
 * panneau bordeaux à gauche (serif crème), photo des deux médecins à droite.
 */
export const Login: React.FC = () => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [needOtp, setNeedOtp] = useState(false)
  const [otp, setOtp] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showForgot, setShowForgot] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username || !password) {
      setErrorMsg('Veuillez renseigner votre identifiant et votre mot de passe.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      await login(username, password, needOtp ? otp : undefined)
      // Session ouverte : la carte s'efface pendant que le tableau de bord se
      // charge, puis l'interface arrive en cascade (AppLayout, lib/entrance).
      markEntrance()
      setLeaving(true)
      const preload = import('@/pages/Dashboard').catch(() => undefined)
      const pause = new Promise((resolve) => window.setTimeout(resolve, prefersReducedMotion() ? 0 : LEAVE_MS))
      await Promise.all([preload, pause])
      navigate('/', { replace: true })
    } catch (err: unknown) {
      const code = (err as { data?: { code?: string } })?.data?.code
      if (code === 'otp_required') {
        setNeedOtp(true)
        setErrorMsg(null)
        return
      }
      const message = err instanceof Error ? err.message : 'Impossible de vous connecter. Vérifiez vos identifiants.'
      setErrorMsg(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const demo = DEMO_ACCOUNTS

  const fillCredentials = (u: string, p: string) => {
    setUsername(u)
    setPassword(p)
    setErrorMsg(null)
  }

  const watchCapsLock = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'))

  return (
    <div
      data-leaving={leaving || undefined}
      className={`login-card min-h-full ${PANEL} lg:grid lg:h-screen lg:grid-cols-[53fr_47fr] lg:overflow-hidden`}
    >
      {/* Bandeau photo (mobile et tablette) */}
      <div className="relative h-56 overflow-hidden sm:h-72 lg:hidden">
        <DoctorsPhoto className="object-[50%_30%]" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-[#560114]" />
      </div>

      {/* Formulaire sur le panneau bordeaux */}
      <main className="relative flex flex-col overflow-y-auto px-6 pb-12 pt-4 sm:px-12 lg:px-[4.8vw] lg:py-12">
        <div className="login-form my-auto w-full max-w-[600px]">
          <Link
            to="/bienvenue"
            className="font-editorial text-[2.75rem] font-medium leading-none tracking-tight text-[#f6ecdc] sm:text-[3.5rem] xl:text-[4rem]"
            aria-label="Jappo Dundu, accueil"
          >
            Jappo Dundu
          </Link>
          <div className="mt-8 h-0.5 w-16 bg-[#f6ecdc]/85" aria-hidden="true" />
          <p className="mt-5 font-editorial text-2xl text-[#f6ecdc] sm:text-[1.75rem]">Espace administrateur</p>

          <h1 className="mt-6 font-editorial text-[2.75rem] font-medium leading-none tracking-tight text-[#f6ecdc] sm:text-[3.5rem] xl:text-[4rem]">
            Connexion
          </h1>

          {/* Bandeau crème sur le panneau bordeaux : le composant Alert, prévu pour
              un fond clair, gardait un texte sombre illisible ici. */}
          {errorMsg && (
            <div
              role="alert"
              className="mt-6 flex items-start gap-3 rounded-xl bg-[#f6ecdc] py-3.5 pl-4 pr-3 text-sm leading-relaxed text-[#3d0010]"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b3001b]" aria-hidden="true" />
              <p className="min-w-0 flex-1 font-medium">{errorMsg}</p>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="-m-1 cursor-pointer rounded-full p-1.5 text-[#3d0010]/70 transition-colors hover:bg-[#3d0010]/10 hover:text-[#3d0010]"
                aria-label="Fermer le message"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5" noValidate>
            <div>
              <label htmlFor="username" className={labelClass}>
                Identifiant
              </label>
              <input
                id="username"
                name="username"
                type="text"
                required
                autoComplete="username"
                autoFocus
                placeholder="ex. dr.diop"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={fieldClass}
              />
            </div>

            <div>
              <label htmlFor="password" className={labelClass}>
                Mot de passe
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={watchCapsLock}
                  onKeyDown={watchCapsLock}
                  aria-describedby={capsLock ? 'caps-lock' : undefined}
                  className={`${fieldClass} pr-14`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#f6ecdc] transition-colors hover:bg-white/10"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              {capsLock && (
                <p id="caps-lock" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#ffd18a]">
                  <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  Majuscules activées
                </p>
              )}
              <div className="mt-3 text-right">
                <button
                  type="button"
                  onClick={() => setShowForgot((shown) => !shown)}
                  aria-expanded={showForgot}
                  aria-controls="forgot-help"
                  className="cursor-pointer font-editorial text-base text-[#f6ecdc] underline underline-offset-4 hover:decoration-2"
                >
                  Mot de passe oublié ?
                </button>
              </div>
              {showForgot && (
                <p id="forgot-help" className="mt-2 text-sm leading-relaxed text-[#f6ecdc]/75">
                  Contactez l’administrateur général de la plateforme : il peut réinitialiser votre mot de passe.
                </p>
              )}
            </div>

            {needOtp && (
              <div>
                <label htmlFor="otp" className={labelClass}>
                  Code de votre application d’authentification
                </label>
                <input
                  id="otp"
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  className={`${fieldClass} num tracking-[0.4em]`}
                  placeholder="000000"
                />
                <p className="mt-2 text-xs text-[#f6ecdc]/70">Double authentification activée sur ce compte.</p>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting || undefined}
              className="!mt-10 inline-flex h-[64px] w-full cursor-pointer items-center justify-center rounded-xl bg-[#f6ecdc] font-editorial text-[1.375rem] font-semibold text-[#3d0010] outline-none transition-colors hover:bg-white focus-visible:ring-4 focus-visible:ring-[#f6ecdc]/35 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {leaving ? (
                <span className="inline-flex items-center gap-2">
                  <Check className="h-5 w-5" aria-hidden="true" />
                  Bienvenue
                </span>
              ) : isSubmitting ? (
                <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
                </svg>
              ) : (
                'Se connecter'
              )}
            </button>
          </form>

          <Link
            to="/bienvenue#faq"
            className="mt-8 inline-flex items-center gap-1.5 font-editorial text-xl text-[#f6ecdc] underline underline-offset-4 hover:decoration-2"
          >
            Assistance
            <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
          </Link>

          {/* Comptes de démonstration : absents des builds de production (lib/demoAccounts). */}
          {demo && (
            <div className="mt-8 border-t border-[#f6ecdc]/20 pt-5">
              <p className="text-xs text-[#f6ecdc]/70">
                Démonstration · mot de passe <span className="num font-semibold text-[#f6ecdc]">{demo.password}</span>
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {demo.accounts.map((account) => {
                  const selected = username === account.username
                  return (
                    <button
                      key={account.username}
                      type="button"
                      title={`${account.label} (${account.username})`}
                      onClick={() => fillCredentials(account.username, demo.password)}
                      aria-pressed={selected}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[#f6ecdc] bg-[#f6ecdc] text-[#3d0010]'
                          : 'border-[#f6ecdc]/35 text-[#f6ecdc] hover:border-[#f6ecdc]/70 hover:bg-white/10'
                      }`}
                    >
                      {account.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Photo (grand écran) */}
      <div className="login-photo relative hidden overflow-hidden lg:block" aria-hidden="true">
        <DoctorsPhoto className="object-[50%_20%]" />
      </div>
    </div>
  )
}
