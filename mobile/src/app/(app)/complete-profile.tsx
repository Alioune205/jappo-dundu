import React, { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import Animated from 'react-native-reanimated'
import { AuthShell, enter } from '@/components/AuthShell'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { TextField } from '@/components/ui/TextField'
import { useAuth } from '@/context/AuthContext'
import { TermsSheet } from '@/features/auth/TermsSheet'
import { api, ApiError, type FieldErrors } from '@/lib/api'
import { formatPhoneInput, nationalDigits } from '@/lib/validation'
import { radius, space, useTheme } from '@/theme'

/**
 * Après une inscription par Google ou Apple : le fournisseur ne
 * donne pas de téléphone, indispensable pour être contacté par un
 * hôpital (la région est toujours Dakar). Le numéro a déjà un compte ? Son mot
 * de passe suffit pour y relier Google : pas de compte en double.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function CompleteProfileScreen() {
  const router = useRouter()
  const { user, refreshProfile, logout, signInWithTokens } = useAuth()
  const { colors } = useTheme()
  const [phone, setPhone] = useState(user?.phone_number ? formatPhoneInput(user.phone_number.slice(-9)) : '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [terms, setTerms] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  /** Numéro déjà inscrit : on demande le mot de passe de ce compte. */
  const [existing, setExisting] = useState(false)
  const [password, setPassword] = useState('')

  const acceptTerms = (value: boolean) => {
    setTerms(value)
    setErrors(({ accept_terms: _, ...rest }) => rest)
  }

  const submit = async () => {
    const digits = nationalDigits(phone)
    const local: FieldErrors = {}
    if (!digits) local.phone_number = ['Numéro à 9 chiffres, ex. 77 123 45 67.']
    if (existing && !password) local.password = ['Saisissez le mot de passe de ce compte.']
    if (!existing && !terms) local.accept_terms = ['Acceptez les conditions pour continuer.']
    setErrors(local)
    if (Object.keys(local).length) return
    setBusy(true)
    try {
      if (existing) {
        await signInWithTokens(await api.post('/api/auth/social/link/', { phone_number: `+221${digits}`, password }))
      } else {
        await api.patch('/api/users/me/', { phone_number: `+221${digits}`, region: 'dakar', accept_terms: true })
        await refreshProfile()
      }
      // Retour à l'aiguillage de démarrage : vers l'espace donneur.
      router.replace('/')
    } catch (err) {
      if (!existing && err instanceof ApiError && /déjà utilisé/.test(err.fieldErrors.phone_number?.[0] ?? '')) {
        setExisting(true)
        return
      }
      setErrors(err instanceof ApiError && Object.keys(err.fieldErrors).length ? err.fieldErrors : { phone_number: [err instanceof Error ? err.message : 'Enregistrement impossible.'] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title={user?.first_name ? `Bienvenue, ${user.first_name}.` : 'Plus qu’une étape.'}
      subtitle="Votre numéro permet à l’hôpital de vous joindre quand vous acceptez une demande."
      step={{ current: 1, total: 2 }}
      onBack={() => logout().then(() => router.replace('/login'))}
    >
      <Animated.View entering={enter(1)}>
        <TextField
          label="Téléphone"
          icon="phone"
          prefix="+221"
          placeholder="77 123 45 67"
          value={phone}
          onChangeText={(value) => {
            setPhone(formatPhoneInput(value))
            setErrors({})
            setExisting(false)
            setPassword('')
          }}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          hint="Vous pourrez aussi vous connecter avec ce numéro."
          error={errors.phone_number?.[0]}
        />
      </Animated.View>
      {existing ? (
        <Animated.View entering={enter(0)} style={styles.existing}>
          <Text variant="body" tone="muted">
            Ce numéro a déjà un compte Jappo Dundu. Entrez son mot de passe : Google ouvrira ce compte la prochaine fois.
          </Text>
          <TextField
            label="Mot de passe"
            icon="lock"
            password
            placeholder="Celui de votre compte"
            value={password}
            onChangeText={(value) => {
              setPassword(value)
              setErrors({})
            }}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            error={errors.password?.[0]}
          />
        </Animated.View>
      ) : (
        <Animated.View entering={enter(2)} style={styles.existing}>
          <Pressable
            onPress={() => acceptTerms(!terms)}
            hitSlop={8}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: terms }}
            accessibilityLabel="J’accepte les conditions d’utilisation et la politique de confidentialité"
            style={styles.terms}
          >
            <View style={[styles.box, { borderColor: terms || errors.accept_terms ? colors.brand : colors.lineStrong, backgroundColor: terms ? colors.brand : colors.surface }]}>
              {terms ? <Icon name="check" size={14} color="onBrand" /> : null}
            </View>
            <Text variant="body" tone="muted" style={styles.termsText}>
              J’accepte les{' '}
              <Text variant="bodyStrong" tone="brand" onPress={() => setTermsOpen(true)} accessibilityRole="link">
                conditions d’utilisation et la politique de confidentialité
              </Text>
              .
            </Text>
          </Pressable>
          {errors.accept_terms ? (
            <Text variant="caption" tone="brand">
              {errors.accept_terms[0]}
            </Text>
          ) : null}
        </Animated.View>
      )}
      {errors.detail ? (
        <Text variant="caption" tone="brand">
          {errors.detail[0]}
        </Text>
      ) : null}
      <Animated.View entering={enter(3)} style={styles.action}>
        <Button label={existing ? 'Relier mon compte' : 'Continuer'} onPress={submit} loading={busy} haptic />
      </Animated.View>
      <TermsSheet
        visible={termsOpen}
        onClose={() => setTermsOpen(false)}
        onAccept={() => {
          acceptTerms(true)
          setTermsOpen(false)
        }}
      />
    </AuthShell>
  )
}

const styles = StyleSheet.create({
  action: { marginTop: space.sm },
  existing: { gap: space.md },
  terms: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  termsText: { flex: 1 },
  box: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
})
