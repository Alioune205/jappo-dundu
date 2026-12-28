import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowUpRight, Check, Eye, EyeOff, TriangleAlert } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { Alert } from '@/components/ui/Alert'
import { DEMO_ACCOUNTS } from '@/lib/demoAccounts'
import { coverScreen } from '@/lib/entrance'

/** Couleurs de la maquette : panneau bordeaux, texte et bouton crème. */
const PANEL = 'bg-[#510113] bg-gradient-to-br from-[#5a0214] to-[#4c0111]'

const fieldClass =
  'h-[clamp(44px,6dvh,52px)] w-full rounded-lg border border-[#f6ecdc]/80 bg-transparent px-5 font-editorial text-[1.0625rem] text-[#f6ecdc] outline-none transition-colors placeholder:text-[#f6ecdc]/55 hover:border-[#f6ecdc] focus:border-[#f6ecdc] focus:ring-3 focus:ring-[#f6ecdc]/20'

const labelClass = 'mb-[clamp(0.25rem,0.8dvh,0.5rem)] block font-editorial text-[1.0625rem] text-[#f6ecdc]'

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
    setShowForgot(false)
    try {
      const account = await login(username, password, needOtp ? otp : undefined)
      // Session ouverte : le bordeaux recouvre l'écran pendant que le tableau de
      // bord se charge ; AppLayout dissipe le voile une fois les données prêtes.
      setLeaving(true)
      // L'équipe arrive sur son propre tableau de bord.
      const page = account?.is_team ? import('@/pages/Team') : import('@/pages/Dashboard')
      await Promise.all([page.catch(() => undefined), coverScreen()])
      navigate(account?.is_team ? '/equipe' : '/', { replace: true })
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
      className={`login-card flex h-dvh flex-col overflow-hidden ${PANEL} lg:grid lg:grid-cols-[53fr_47fr]`}
    >
      {/* Bandeau photo (mobile et tablette) */}
      <div className="relative min-h-0 flex-1 overflow-hidden sm:max-h-80 lg:hidden">
        <DoctorsPhoto className="object-[50%_30%]" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-[#560114]" />
      </div>

      {/* Formulaire sur le panneau bordeaux */}
      <main className="relative flex max-h-full shrink-0 flex-col overflow-y-auto overscroll-none px-6 pb-[clamp(1rem,3dvh,2.5rem)] pt-1 [scrollbar-width:none] sm:px-12 lg:h-dvh lg:px-[4.8vw] lg:py-[clamp(1rem,4dvh,3rem)] [&::-webkit-scrollbar]:hidden">
        {/* Par-dessus la page : un message ne déplace jamais le formulaire. */}
        {(errorMsg || showForgot) && (
          <div className="fixed inset-x-4 top-3 z-20 rounded-2xl bg-surface shadow-xl sm:absolute sm:left-auto sm:right-12 sm:top-6 sm:w-[290px] lg:right-[4.8vw]">
            {errorMsg ? (
              <Alert tone="danger" onClose={() => setErrorMsg(null)}>
                {errorMsg}
              </Alert>
            ) : (
              <Alert tone="info" onClose={() => setShowForgot(false)}>
                <span id="forgot-help">
                  Contactez l’administrateur général de la plateforme : il peut réinitialiser votre mot de passe.
                </span>
              </Alert>
            )}
          </div>
        )}
        <div className="login-form my-auto w-full max-w-[600px]">
          <Link
            to="/bienvenue"
            className="font-editorial text-[clamp(2rem,min(5.5dvh,11vw),4rem)] font-medium leading-none tracking-tight text-[#f6ecdc]"
            aria-label="Jappo Dundu, accueil"
          >
            Jappo Dundu
          </Link>
          <div className="mt-[clamp(0.75rem,3dvh,2rem)] h-0.5 w-16 bg-[#f6ecdc]/85" aria-hidden="true" />
          <p className="mt-[clamp(0.5rem,1.8dvh,1.25rem)] font-editorial text-[clamp(1.125rem,3dvh,1.75rem)] text-[#f6ecdc]">Espace administrateur</p>

          <h1 className="mt-[clamp(0.5rem,2dvh,1.5rem)] font-editorial text-[clamp(2rem,min(5.5dvh,11vw),4rem)] font-medium leading-none tracking-tight text-[#f6ecdc]">
            Connexion
          </h1>

          <form onSubmit={handleSubmit} className="mt-[clamp(0.75rem,2.6dvh,1.75rem)] flex flex-col gap-[clamp(0.625rem,2dvh,1.25rem)]" noValidate>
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
              <div className="mt-[clamp(0.375rem,1dvh,0.75rem)] flex items-center justify-between gap-3">
                {capsLock && (
                  <p id="caps-lock" className="flex items-center gap-1.5 text-xs font-medium text-[#ffd18a]">
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    Majuscules activées
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null)
                    setShowForgot((shown) => !shown)
                  }}
                  aria-expanded={showForgot}
                  aria-controls="forgot-help"
                  className="ml-auto cursor-pointer font-editorial text-base text-[#f6ecdc] underline underline-offset-4 hover:decoration-2"
                >
                  Mot de passe oublié ?
                </button>
              </div>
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
              className="mt-[clamp(0.25rem,2.5dvh,2rem)] inline-flex h-[clamp(48px,7dvh,64px)] w-full cursor-pointer items-center justify-center rounded-xl bg-[#f6ecdc] font-editorial text-[1.375rem] font-semibold text-[#3d0010] outline-none transition-colors hover:bg-white focus-visible:ring-4 focus-visible:ring-[#f6ecdc]/35 disabled:cursor-not-allowed disabled:opacity-70"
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
            className="mt-[clamp(0.75rem,3dvh,2rem)] inline-flex items-center gap-1.5 font-editorial text-[clamp(1rem,2.4dvh,1.25rem)] text-[#f6ecdc] underline underline-offset-4 hover:decoration-2"
          >
            Assistance
            <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
          </Link>

          {/* Comptes de démonstration : absents des builds de production (lib/demoAccounts). */}
          {demo && !needOtp && (
            <div className="mt-[clamp(0.75rem,3dvh,2rem)] border-t border-[#f6ecdc]/20 pt-[clamp(0.5rem,2dvh,1.25rem)]">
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
