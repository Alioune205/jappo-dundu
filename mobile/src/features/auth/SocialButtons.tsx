import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native'
import * as AppleAuthentication from 'expo-apple-authentication'
import { exchangeCodeAsync } from 'expo-auth-session'
import * as Google from 'expo-auth-session/providers/google'
import Svg, { Path } from 'react-native-svg'
import { Text } from '@/components/ui/Text'
import type { SocialProvider } from '@/context/AuthContext'
import { ApiError } from '@/lib/api'
import { OAUTH } from '@/lib/config'
import { radius, space, useTheme } from '@/theme'

type Submit = (provider: SocialProvider, payload: Record<string, string>) => Promise<void>

interface SocialButtonsProps {
  /** Libellé du séparateur (« ou continuer avec »). */
  label: string
  onToken: Submit
}

const googleClientId = () =>
  Platform.select({
    android: OAUTH.google.androidClientId,
    ios: OAUTH.google.iosClientId,
    default: OAUTH.google.webClientId,
  })
/** Apple : iOS uniquement (exigence de l'App Store dès qu'une connexion sociale est proposée). */
const appleCandidate = Platform.OS === 'ios'

/**
 * Connexion par Google ou Apple. Le jeton obtenu auprès du
 * fournisseur est envoyé au backend, qui le vérifie avant d'ouvrir une
 * session (backend/identity/social.py).
 *
 * Un fournisseur non configuré (identifiants OAuth absents, voir
 * mobile/README.md) n'est pas proposé : un bouton affiché fonctionne.
 */
export function SocialButtons({ label, onToken }: SocialButtonsProps) {
  const { colors } = useTheme()
  const [busy, setBusy] = useState<SocialProvider | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [appleAvailable, setAppleAvailable] = useState(false)

  useEffect(() => {
    if (appleCandidate) AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => undefined)
  }, [])

  const run = async (provider: SocialProvider, payload: Record<string, string>) => {
    setBusy(provider)
    setError(null)
    try {
      await onToken(provider, payload)
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 503
          ? unavailable(provider)
          : err instanceof Error
            ? err.message
            : 'Connexion impossible.'
      )
    } finally {
      setBusy(null)
    }
  }

  const googleReady = !!googleClientId()
  if (!googleReady && !appleAvailable) return null

  return (
    <View style={styles.wrapper}>
      <View style={styles.divider}>
        <View style={[styles.rule, { backgroundColor: colors.line }]} />
        <Text variant="caption" tone="subtle">
          {label}
        </Text>
        <View style={[styles.rule, { backgroundColor: colors.line }]} />
      </View>
      {googleReady && (
        <GoogleButton busy={busy === 'google'} disabled={!!busy} onIdToken={(id_token) => run('google', { id_token })} onError={setError} />
      )}
      {appleAvailable && (
        <ProviderButton
          provider="apple"
          busy={busy === 'apple'}
          disabled={!!busy}
          onPress={async () => {
            try {
              const credential = await AppleAuthentication.signInAsync({
                requestedScopes: [
                  AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                  AppleAuthentication.AppleAuthenticationScope.EMAIL,
                ],
              })
              if (!credential.identityToken) throw new Error('Apple n’a pas transmis de jeton.')
              await run('apple', {
                identity_token: credential.identityToken,
                // Apple ne donne le nom qu'à la première autorisation : on le transmet tout de suite.
                first_name: credential.fullName?.givenName ?? '',
                last_name: credential.fullName?.familyName ?? '',
              })
            } catch (err) {
              const code = (err as { code?: string }).code
              if (code !== 'ERR_REQUEST_CANCELED') setError(err instanceof Error ? err.message : 'Connexion Apple impossible.')
            }
          }}
        />
      )}
      {error ? (
        <Text variant="caption" tone="brand" style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

function GoogleButton({
  busy,
  disabled,
  onIdToken,
  onError,
}: {
  busy: boolean
  disabled: boolean
  onIdToken: (token: string) => void
  onError: (message: string | null) => void
}) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    androidClientId: OAUTH.google.androidClientId,
    iosClientId: OAUTH.google.iosClientId,
    webClientId: OAUTH.google.webClientId,
    // Échange fait ici : celui de la bibliothèque échoue sans rien dire (réseau coupé, code refusé).
    shouldAutoExchangeCode: false,
  })
  const [exchanging, setExchanging] = useState(false)
  const handlers = useLatest({ onIdToken, onError, request })
  // Une réponse du fournisseur = un seul envoi au serveur, quels que soient les rendus suivants.
  useEffect(() => {
    if (response?.type === 'error') handlers.current.onError(GOOGLE_FAILED)
    if (response?.type !== 'success') return
    // Web : jeton rendu directement. Téléphone : code à échanger contre le jeton.
    if (response.params.id_token) {
      handlers.current.onIdToken(response.params.id_token)
      return
    }
    const exchange = async () => {
      setExchanging(true)
      try {
        const { idToken } = await exchangeCodeAsync(
          {
            clientId: googleClientId() ?? '',
            code: response.params.code ?? '',
            redirectUri: handlers.current.request?.redirectUri ?? '',
            extraParams: { code_verifier: handlers.current.request?.codeVerifier ?? '' },
          },
          Google.discovery
        )
        if (idToken) handlers.current.onIdToken(idToken)
        else handlers.current.onError(GOOGLE_FAILED)
      } catch {
        handlers.current.onError(GOOGLE_FAILED)
      } finally {
        setExchanging(false)
      }
    }
    void exchange()
  }, [response, handlers])
  const open = async () => {
    onError(null)
    try {
      const result = await promptAsync()
      if (result?.type === 'locked') onError('La fenêtre de Google est déjà ouverte. Terminez-y la connexion, ou fermez-la et réessayez.')
    } catch (err) {
      const blocked = (err as { code?: string }).code === 'ERR_WEB_BROWSER_BLOCKED'
      onError(blocked ? 'Votre navigateur a bloqué la fenêtre de Google. Autorisez-la, puis réessayez.' : GOOGLE_FAILED)
    }
  }
  return <ProviderButton provider="google" busy={busy || exchanging} disabled={disabled || exchanging || !request} onPress={open} />
}

/** Référence toujours à jour vers les derniers rappels, sans relancer les effets. */
function useLatest<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}

const GOOGLE_FAILED = 'La connexion avec Google n’a pas abouti. Réessayez, ou utilisez votre numéro de téléphone.'

const unavailable = (provider: SocialProvider) =>
  `La connexion avec ${provider === 'google' ? 'Google' : 'Apple'} est indisponible pour le moment. Utilisez votre numéro de téléphone.`

const LABELS: Record<SocialProvider, string> = {
  google: 'Continuer avec Google',
  apple: 'Continuer avec Apple',
}

function ProviderButton({
  provider,
  onPress,
  busy = false,
  disabled = false,
}: {
  provider: SocialProvider
  onPress: () => void
  busy?: boolean
  disabled?: boolean
}) {
  const { colors } = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={LABELS[provider]}
      accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [
        styles.button,
        { borderColor: colors.lineStrong, backgroundColor: pressed ? colors.raised : colors.surface, opacity: disabled && !busy ? 0.6 : 1 },
      ]}
    >
      <View style={styles.logo}>{busy ? <ActivityIndicator size="small" color={colors.fg} /> : <Logo provider={provider} color={colors.fg} />}</View>
      <Text variant="bodyStrong">{LABELS[provider]}</Text>
    </Pressable>
  )
}

/** Logos officiels (couleurs des chartes Google et Apple). */
function Logo({ provider, color }: { provider: SocialProvider; color: string }) {
  if (provider === 'google') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
        <Path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
        <Path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
        <Path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
      </Svg>
    )
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M16.37 12.62c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.77-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.76 2.27-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.39-.92-2.41-3.65zM14.1 5.9c.63-.77 1.06-1.83.94-2.9-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.52 2.69-1.27z"
      />
    </Svg>
  )
}

const styles = StyleSheet.create({
  wrapper: { gap: space.md },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.xs },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  button: {
    height: 52,
    borderRadius: radius.md + 4,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  logo: { width: 22, alignItems: 'center' },
  error: { textAlign: 'center' },
})
