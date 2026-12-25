import React, { useEffect, useRef, useState } from 'react'
import { BackHandler, StyleSheet, Text, View, type TextInputInstance } from 'react-native'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Animated, { FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import { useAuth } from '@/context/AuthContext'
import { AccountFrame, type HelpContent } from '@/features/auth/account/AccountFrame'
import { AccountField, PhoneField, PrivacyHint } from '@/features/auth/account/Field'
import {
  BloodGroupGrid,
  ChoiceGrid,
  FooterLink,
  PrimaryButton,
  SheetTitle,
  StepHeader,
  TermsCheck,
  UNKNOWN_GROUP,
  type GroupChoice,
} from '@/features/auth/account/Parts'
import { ACCOUNT, LEXEND } from '@/features/auth/account/theme'
import { TermsSheet } from '@/features/auth/TermsSheet'
import { ApiError, type FieldErrors } from '@/lib/api'
import { maskFrDate, parseFrDate } from '@/lib/dates'
import { motion } from '@/theme'
import type { Sex } from '@/types/api'
import {
  EMPTY_DONOR,
  EMPTY_REGISTRATION,
  formatPhoneInput,
  nationalDigits,
  validateDonor,
  validateRegistration,
  type RegistrationForm,
} from '@/lib/validation'

type Step = 1 | 2 | 3 | 4
const STEPS: Step[] = [1, 2, 3, 4]
const LAST: Step = 4

/** Champs contrôlés à chaque étape (les erreurs du serveur ramènent à la bonne étape). */
const STEP_FIELDS: Record<Step, string[]> = {
  1: ['first_name', 'last_name', 'phone_number'],
  2: ['blood_group'],
  3: ['sex', 'date_of_birth', 'weight_kg'],
  4: ['password', 'confirm', 'terms'],
}

const SEXES = [
  { value: 'F' as Sex, label: 'Femme' },
  { value: 'M' as Sex, label: 'Homme' },
] as const

/** Ce que le CNTS demande avant tout don : saisi une seule fois, ici. */
interface AboutForm {
  sex: Sex | null
  date_of_birth: string
  weight_kg: string
}

const HELP: HelpContent = {
  title: 'Créer mon compte',
  items: [
    {
      title: 'Pourquoi mon numéro ?',
      body: 'Il vous sert d’identifiant pour vous connecter. Un hôpital ne le voit que si vous acceptez sa demande de don.',
    },
    {
      title: 'Je ne connais pas mon groupe',
      body: 'Choisissez « Je ne sais pas ». Il figure sur une carte de donneur ou un résultat d’analyse ; le CNTS le détermine lors d’un premier don.',
    },
    {
      title: 'Un souci ?',
      body: 'Un centre de transfusion de la région de Dakar peut vous aider à créer votre compte.',
    },
  ],
}

/**
 * Inscription en quatre étapes, d'après la maquette de l'équipe :
 * 1. coordonnées (prénom, nom, téléphone) ;
 * 2. groupe sanguin (ou « Je ne sais pas ») ;
 * 3. sexe, date de naissance et poids (règles du CNTS) ;
 * 4. mot de passe et conditions, puis création du compte.
 * L'affiche reste en place ; seule la feuille change d'étape, en glissant.
 * Le compte et le profil donneur sont créés ensemble : rien n'est redemandé
 * à l'ouverture de l'application.
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function RegisterScreen() {
  const { register } = useAuth()
  const router = useRouter()
  const [step, setStep] = useState<Step>(1)
  const [forward, setForward] = useState(true)
  const [form, setForm] = useState<RegistrationForm>(EMPTY_REGISTRATION)
  const [group, setGroup] = useState<GroupChoice | null>(null)
  const [about, setAbout] = useState<AboutForm>({ sex: null, date_of_birth: '', weight_kg: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const weightRef = useRef<TextInputInstance>(null)
  const lastNameRef = useRef<TextInputInstance>(null)
  const phoneRef = useRef<TextInputInstance>(null)
  const confirmRef = useRef<TextInputInstance>(null)
  const shake = useSharedValue(0)
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }))

  const goTo = (next: Step) => {
    setForward(next > step)
    setStep(next)
    setFormError(null)
  }

  const back = () => {
    if (step > 1) return goTo((step - 1) as Step)
    if (router.canGoBack()) router.back()
    else router.replace('/login')
  }

  // Android : le bouton retour du téléphone revient à l'étape précédente.
  useEffect(() => {
    if (step === 1) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goTo((step - 1) as Step)
      return true
    })
    return () => sub.remove()
    // goTo ne dépend que de l'étape
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const set = (patch: Partial<RegistrationForm>) => {
    setForm((current) => ({ ...current, ...patch }))
    // Le champ corrigé perd son erreur aussitôt, sans attendre un nouvel envoi.
    setErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch)) delete next[key]
      return next
    })
  }
  const setAboutField = (patch: Partial<AboutForm>) => {
    setAbout((current) => ({ ...current, ...patch }))
    setErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch)) delete next[key]
      return next
    })
  }
  const errorOf = (field: string) => errors[field]?.[0]

  const refuse = (found: FieldErrors) => {
    setErrors(found)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    shake.set(withSequence(
      withTiming(-9, { duration: 50 }),
      withTiming(8, { duration: 70 }),
      withTiming(-5, { duration: 70 }),
      withTiming(0, { duration: 60 })
    ))
  }

  const errorsOfStep = (s: Step): FieldErrors => {
    const donor = validateDonor({ ...EMPTY_DONOR, ...about, blood_group: group === null ? null : '' })
    const all: FieldErrors = { ...validateRegistration(form), ...donor }
    if (!group) all.blood_group = ['Choisissez votre groupe, ou « Je ne sais pas ».']
    return Object.fromEntries(Object.entries(all).filter(([key]) => STEP_FIELDS[s].includes(key)))
  }

  const next = () => {
    const found = errorsOfStep(step)
    if (Object.keys(found).length) return refuse(found)
    setErrors({})
    if (step < LAST) goTo((step + 1) as Step)
    else submit()
  }

  const submit = async () => {
    const digits = nationalDigits(form.phone_number)!
    setSubmitting(true)
    setFormError(null)
    try {
      await register({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        phone_number: `+221${digits}`,
        // Plateforme limitée à la région de Dakar.
        region: 'dakar',
        // Identifiant technique = numéro : la connexion se fait avec le téléphone.
        username: digits,
        password: form.password,
        accept_terms: form.terms,
        donor: {
          blood_group: group === UNKNOWN_GROUP || group === null ? '' : group,
          sex: about.sex!,
          date_of_birth: parseFrDate(about.date_of_birth)!,
          weight_kg: Number(about.weight_kg.trim()),
          is_available: true,
        },
      })
      // La session ouverte mène directement à l'accueil : le profil donneur existe déjà.
    } catch (err) {
      let fieldErrors: FieldErrors = {}
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length) {
        const { username, ...rest } = err.fieldErrors
        // L'identifiant étant le numéro, un doublon d'identifiant est un numéro déjà inscrit.
        fieldErrors = username ? { ...rest, phone_number: rest.phone_number ?? ['Ce numéro a déjà un compte : connectez-vous.'] } : rest
      }
      // Ramène à l'étape du premier champ refusé (ex. numéro déjà inscrit → étape 1).
      const target = STEPS.find((s) => STEP_FIELDS[s].some((key) => key in fieldErrors))
      if (target && target !== step) goTo(target)
      refuse(fieldErrors)
      setFormError(err instanceof Error ? err.message : 'Inscription impossible.')
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } finally {
      setSubmitting(false)
    }
  }

  const entering = (forward ? FadeInRight : FadeInLeft).duration(motion.slow).easing(motion.easeOut)

  return (
    <AccountFrame
      lines={['MON', 'COMPTE']}
      onBack={back}
      help={HELP}
      footer={
        <>
          {formError ? (
            <Text style={styles.formError} accessibilityLiveRegion="polite">
              {formError}
            </Text>
          ) : null}
          <PrimaryButton label={step < LAST ? 'Continuer' : 'Créer mon compte'} onPress={next} loading={submitting} />
          <FooterLink question="Déjà inscrit ?" action="Se connecter" onPress={() => router.replace('/login')} />
        </>
      }
    >
      <StepHeader current={step} total={LAST} />
      <Animated.View key={step} entering={entering} style={[styles.step, shakeStyle]}>
        {step === 1 ? (
          <>
            <SheetTitle title="Mes coordonnées" />
            <View style={styles.row}>
              <View style={styles.half}>
                <AccountField
                  label="Prénom"
                  placeholder="Awa"
                  value={form.first_name}
                  onChangeText={(v) => set({ first_name: v })}
                  autoComplete="given-name"
                  textContentType="givenName"
                  autoCapitalize="words"
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameRef.current?.focus()}
                  error={errorOf('first_name')}
                />
              </View>
              <View style={styles.half}>
                <AccountField
                  ref={lastNameRef}
                  label="Nom"
                  placeholder="Ndiaye"
                  value={form.last_name}
                  onChangeText={(v) => set({ last_name: v })}
                  autoComplete="family-name"
                  textContentType="familyName"
                  autoCapitalize="words"
                  returnKeyType="next"
                  onSubmitEditing={() => phoneRef.current?.focus()}
                  error={errorOf('last_name')}
                />
              </View>
            </View>
            <PhoneField
              ref={phoneRef}
              label="Téléphone"
              value={form.phone_number}
              onChangeText={(v) => set({ phone_number: formatPhoneInput(v) })}
              error={errorOf('phone_number')}
              hint={<PrivacyHint>Ce numéro sert à vous connecter. L’hôpital ne le voit que si vous acceptez sa demande.</PrivacyHint>}
            />
          </>
        ) : step === 2 ? (
          <>
            <SheetTitle title="Votre groupe sanguin" subtitle="Si vous avez un doute, choisissez « Je ne sais pas »." />
            <BloodGroupGrid
              value={group}
              onChange={(choice) => {
                setGroup(choice)
                setErrors({})
              }}
              error={errorOf('blood_group')}
            />
          </>
        ) : step === 3 ? (
          <>
            <SheetTitle title="À propos de vous" subtitle="Le CNTS en a besoin pour savoir si vous pouvez donner." />
            <ChoiceGrid label="Sexe" options={SEXES} value={about.sex} onChange={(sex) => setAboutField({ sex })} error={errorOf('sex')} />
            <View style={styles.row}>
              <View style={styles.half}>
                <AccountField
                  label="Date de naissance"
                  placeholder="JJ/MM/AAAA"
                  value={about.date_of_birth}
                  onChangeText={(v) => setAboutField({ date_of_birth: maskFrDate(v) })}
                  keyboardType="number-pad"
                  maxLength={10}
                  autoComplete="birthdate-full"
                  returnKeyType="next"
                  onSubmitEditing={() => weightRef.current?.focus()}
                  error={errorOf('date_of_birth')}
                />
              </View>
              <View style={styles.half}>
                <AccountField
                  ref={weightRef}
                  label="Poids (kg)"
                  placeholder="ex. 68"
                  value={about.weight_kg}
                  onChangeText={(v) => setAboutField({ weight_kg: v.replace(/\D/g, '').slice(0, 3) })}
                  keyboardType="number-pad"
                  maxLength={3}
                  returnKeyType="done"
                  onSubmitEditing={next}
                  error={errorOf('weight_kg')}
                />
              </View>
            </View>
            <PrivacyHint>Il faut avoir au moins 18 ans et peser au moins 50 kg pour donner.</PrivacyHint>
          </>
        ) : (
          <>
            <SheetTitle title="Sécurisez votre compte" />
            <AccountField
              label="Mot de passe"
              icon="lock"
              password
              placeholder="8 caractères minimum"
              value={form.password}
              onChangeText={(v) => set({ password: v })}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              onSubmitEditing={() => confirmRef.current?.focus()}
              error={errorOf('password')}
            />
            <AccountField
              ref={confirmRef}
              label="Confirmer le mot de passe"
              icon="lock"
              password
              placeholder="Répétez le mot de passe"
              value={form.confirm}
              onChangeText={(v) => set({ confirm: v })}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={next}
              error={errorOf('confirm')}
            />
            <TermsCheck checked={form.terms} onChange={(terms) => set({ terms })} onOpenTerms={() => setTermsOpen(true)} error={errorOf('terms')} />
          </>
        )}
      </Animated.View>

      <TermsSheet
        visible={termsOpen}
        onClose={() => setTermsOpen(false)}
        onAccept={() => {
          set({ terms: true })
          setTermsOpen(false)
        }}
      />
    </AccountFrame>
  )
}

const styles = StyleSheet.create({
  step: { gap: 22 },
  row: { flexDirection: 'row', gap: 16 },
  half: { flex: 1 },
  formError: { fontFamily: LEXEND.regular, fontSize: 14, lineHeight: 20, color: ACCOUNT.red, textAlign: 'center', marginBottom: -6 },
})
