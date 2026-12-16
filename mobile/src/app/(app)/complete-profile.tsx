import React, { useState } from 'react'
import { StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import Animated from 'react-native-reanimated'
import { AuthShell, enter } from '@/components/AuthShell'
import { Button } from '@/components/ui/Button'
import { Text } from '@/components/ui/Text'
import { TextField } from '@/components/ui/TextField'
import { useAuth } from '@/context/AuthContext'
import { api, ApiError, type FieldErrors } from '@/lib/api'
import { formatPhoneInput, nationalDigits } from '@/lib/validation'
import { space } from '@/theme'

/**
 * Après une inscription par Google ou Apple : le fournisseur ne
 * donne pas de téléphone, indispensable pour être contacté par un
 * hôpital (la région est toujours Dakar).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function CompleteProfileScreen() {
  const router = useRouter()
  const { user, refreshProfile, logout } = useAuth()
  const [phone, setPhone] = useState(user?.phone_number ? formatPhoneInput(user.phone_number.slice(-9)) : '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const digits = nationalDigits(phone)
    const local: FieldErrors = {}
    if (!digits) local.phone_number = ['Numéro à 9 chiffres, ex. 77 123 45 67.']
    setErrors(local)
    if (Object.keys(local).length) return
    setBusy(true)
    try {
      await api.patch('/api/users/me/', { phone_number: `+221${digits}`, region: 'dakar' })
      await refreshProfile()
      // Aiguillage selon le rôle : ambulancier vers sa mission, donneur vers son profil donneur.
      router.replace('/')
    } catch (err) {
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
            setErrors(({ phone_number: _, ...rest }) => rest)
          }}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          hint="Vous pourrez aussi vous connecter avec ce numéro."
          error={errors.phone_number?.[0]}
        />
      </Animated.View>
      {errors.detail ? (
        <Text variant="caption" tone="brand">
          {errors.detail[0]}
        </Text>
      ) : null}
      <Animated.View entering={enter(2)} style={styles.action}>
        <Button label="Continuer" onPress={submit} loading={busy} haptic />
      </Animated.View>
    </AuthShell>
  )
}

const styles = StyleSheet.create({
  action: { marginTop: space.sm },
})
