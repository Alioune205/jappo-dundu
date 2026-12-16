import React, { useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type TextInputInstance } from 'react-native'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { useAuth, type SocialProvider } from '@/context/AuthContext'
import { AccountFrame, type HelpContent } from '@/features/auth/account/AccountFrame'
import { AccountField, PhoneField } from '@/features/auth/account/Field'
import { FooterLink, PrimaryButton, SheetTitle, StepHeader } from '@/features/auth/account/Parts'
import { ACCOUNT, LEXEND } from '@/features/auth/account/theme'
import { SocialButtons } from '@/features/auth/SocialButtons'
import { ApiError } from '@/lib/api'
import { motion } from '@/theme'
import { formatPhoneInput, nationalDigits } from '@/lib/validation'

const HELP: HelpContent = {
  title: 'Se connecter',
  items: [
    {
      title: 'Donneur',
      body: 'Saisissez le numéro de téléphone utilisé à l’inscription et votre mot de passe.',
    },
    {
      title: 'Ambulancier ou agent',
      body: 'Touchez « Utiliser mon identifiant » et saisissez l’identifiant donné par votre structure.',
    },
    {
      title: 'Mot de passe oublié',
      body: 'Touchez « Mot de passe oublié ? » : un code vous est envoyé pour en choisir un nouveau.',
    },
  ],
}

/**
 * Connexion, dans le même habit que l'inscription : l'affiche « BON
 * RETOUR », puis téléphone et mot de passe. Les ambulanciers et agents se
 * connectent avec leur identifiant (bascule sous le champ). Un échec fait
 * « non » de la tête au formulaire, avec une vibration d'erreur.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function LoginScreen() {
  const { login, socialLogin } = useAuth()
  const router = useRouter()
  const [byUsername, setByUsername] = useState(false)
  const [phone, setPhone] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const passwordRef = useRef<TextInputInstance>(null)
  const shake = useSharedValue(0)
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }))

  const fail = (message: string) => {
    setError(message)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    shake.set(withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(9, { duration: 70 }),
      withTiming(-6, { duration: 70 }),
      withTiming(3, { duration: 60 }),
      withTiming(0, { duration: 50 })
    ))
  }

  const identifier = () => {
    if (byUsername) return username.trim()
    const digits = nationalDigits(phone)
    return digits ? `+221${digits}` : phone.replace(/\s/g, '')
  }

  const submit = async () => {
    const id = identifier()
    if (!id || !password) {
      return fail(byUsername ? 'Renseignez votre identifiant et votre mot de passe.' : 'Renseignez votre numéro et votre mot de passe.')
    }
    setSubmitting(true)
    setError(null)
    try {
      await login(id, password)
      setDone(true)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      router.replace('/home')
    } catch (err) {
      fail(
        err instanceof ApiError && err.status === 401
          ? byUsername
            ? 'Identifiant ou mot de passe incorrect.'
            : 'Numéro ou mot de passe incorrect.'
          : err instanceof Error
            ? err.message
            : 'Connexion impossible.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const social = async (provider: SocialProvider, payload: Record<string, string>) => {
    const { profileComplete } = await socialLogin(provider, payload)
    router.replace(profileComplete ? '/home' : '/complete-profile')
  }

  const switchMode = () => {
    Haptics.selectionAsync()
    setByUsername((v) => !v)
    setError(null)
  }

  return (
    <AccountFrame
      lines={['BON', 'RETOUR']}
      onBack={router.canGoBack() ? () => router.back() : undefined}
      help={HELP}
      footer={
        <>
          <PrimaryButton label="Se connecter" onPress={submit} loading={submitting} done={done} />
          <View style={styles.social}>
            <SocialButtons label="ou continuer avec" onToken={social} />
          </View>
          <FooterLink question="Pas encore de compte ?" action="Créer un compte" onPress={() => router.replace('/register')} />
        </>
      }
    >
      <StepHeader label="Connexion" />
      <SheetTitle title="Ravi de vous revoir" subtitle="Connectez-vous pour voir les demandes de sang près de chez vous." />
      <Animated.View style={[styles.fields, shakeStyle]}>
        <View style={styles.idBlock}>
          {byUsername ? (
            <Animated.View key="username" entering={FadeIn.duration(motion.base)}>
              <AccountField
                label="Identifiant"
                icon="user"
                placeholder="ex. amb.diallo"
                value={username}
                onChangeText={(v) => {
                  setUsername(v)
                  setError(null)
                }}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </Animated.View>
          ) : (
            <Animated.View key="phone" entering={FadeIn.duration(motion.base)}>
              <PhoneField
                label="Téléphone"
                value={phone}
                onChangeText={(v) => {
                  setPhone(formatPhoneInput(v))
                  setError(null)
                }}
                autoComplete="tel"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </Animated.View>
          )}
          <Pressable onPress={switchMode} hitSlop={8} accessibilityRole="button" style={styles.switch}>
            <Text style={styles.switchText}>
              {byUsername ? 'Utiliser mon numéro de téléphone' : 'Ambulancier ou agent ? Utiliser mon identifiant'}
            </Text>
          </Pressable>
        </View>
        <AccountField
          ref={passwordRef}
          label="Mot de passe"
          icon="lock"
          password
          placeholder="Votre mot de passe"
          value={password}
          onChangeText={(v) => {
            setPassword(v)
            setError(null)
          }}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
          error={error ?? undefined}
        />
        <Pressable
          onPress={() => router.push({ pathname: '/forgot-password', params: { identifier: identifier() } })}
          hitSlop={8}
          accessibilityRole="link"
          style={styles.forgot}
        >
          <Text style={styles.forgotText}>Mot de passe oublié ?</Text>
        </Pressable>
      </Animated.View>
    </AccountFrame>
  )
}

const styles = StyleSheet.create({
  fields: { gap: 22 },
  idBlock: { gap: 10 },
  switch: { alignSelf: 'flex-start' },
  switchText: { fontFamily: LEXEND.regular, fontSize: 13.5, color: ACCOUNT.muted, textDecorationLine: 'underline' },
  forgot: { alignSelf: 'flex-end', marginTop: -8 },
  forgotText: { fontFamily: LEXEND.semibold, fontSize: 15, color: ACCOUNT.red },
  social: { marginTop: -4 },
})
