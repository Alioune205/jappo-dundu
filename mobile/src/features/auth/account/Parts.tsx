import React, { useEffect } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import * as Haptics from 'expo-haptics'
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { motion } from '@/theme'
import type { BloodGroup } from '@/types/api'
import { Glyph } from './Glyph'
import { ACCOUNT, LEXEND } from './theme'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** « ÉTAPE 1 SUR 3 » et trois traits : le trait de l'étape en cours se remplit. */
export function StepHeader({ current, total, label }: { current?: number; total?: number; label?: string }) {
  return (
    <View style={styles.stepRow}>
      <Text style={styles.eyebrow} accessibilityRole="text">
        {label ?? `Étape ${current} sur ${total}`}
      </Text>
      {current && total ? (
        <View style={styles.segments} accessible accessibilityLabel={`Étape ${current} sur ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <Segment key={i} filled={i < current} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function Segment({ filled }: { filled: boolean }) {
  const fill = useSharedValue(filled ? 1 : 0)
  useEffect(() => {
    fill.set(withTiming(filled ? 1 : 0, { duration: 520, easing: motion.easeOut }))
  }, [fill, filled])
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))
  return (
    <View style={styles.segment}>
      <Animated.View style={[styles.segmentFill, style]} />
    </View>
  )
}

/** Titre de la feuille (« Mes coordonnées ») et sa phrase d'aide éventuelle. */
export function SheetTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  // « Sécurisez votre compte » tient sur une ligne, comme sur la maquette.
  const { width } = useWindowDimensions()
  const fontSize = Math.min(31, Math.round(Math.min(width, 480) * 0.073))
  return (
    <View style={styles.titleBlock}>
      <Text style={[styles.title, { fontSize, lineHeight: Math.round(fontSize * 1.22) }]} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  )
}

interface PrimaryButtonProps {
  label: string
  onPress: () => void
  loading?: boolean
  /** Le bouton qui vient de réussir : coche à la place de la flèche. */
  done?: boolean
}

/** Grand bouton rouge, libellé centré, flèche à droite ; il s'enfonce au toucher. */
export function PrimaryButton({ label, onPress, loading = false, done = false }: PrimaryButtonProps) {
  const pressed = useSharedValue(0)
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - pressed.value * 0.025 }],
    backgroundColor: interpolateColor(pressed.value, [0, 1], [ACCOUNT.red, ACCOUNT.redPressed]),
  }))
  const arrow = useSharedValue(0)
  const arrowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: arrow.value }] }))
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      onPressIn={() => {
        pressed.set(withSpring(1, motion.press))
      }}
      onPressOut={() => {
        pressed.set(withSpring(0, motion.press))
      }}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        // La flèche part un peu vers la droite : « on avance ».
        arrow.set(withSequence(withTiming(6, { duration: 120 }), withSpring(0, motion.spring)))
        onPress()
      }}
      style={[styles.button, style]}
    >
      {loading ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : (
        <>
          <Text style={styles.buttonLabel}>{label}</Text>
          <Animated.View style={[styles.buttonArrow, arrowStyle]}>
            <Glyph name={done ? 'check' : 'arrowRight'} size={26} color="#FFFFFF" strokeWidth={2} />
          </Animated.View>
        </>
      )}
    </AnimatedPressable>
  )
}

/** « Déjà inscrit ? Se connecter » sous le bouton. */
export function FooterLink({ question, action, onPress }: { question: string; action: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="link" accessibilityLabel={`${question} ${action}`} style={styles.footer}>
      <Text style={styles.footerText}>
        {question} <Text style={styles.footerAction}>{action}</Text>
      </Text>
    </Pressable>
  )
}

export const UNKNOWN_GROUP = 'unknown' as const
export type GroupChoice = BloodGroup | typeof UNKNOWN_GROUP

const GRID: readonly BloodGroup[] = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']

/** Les huit groupes en deux colonnes, puis « Je ne sais pas » sur toute la largeur. */
export function BloodGroupGrid({ value, onChange, error }: { value: GroupChoice | null; onChange: (value: GroupChoice) => void; error?: string }) {
  return (
    <View style={styles.groupWrap}>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Groupe sanguin">
        {GRID.map((group) => (
          <GroupCell key={group} label={group} spoken={spoken(group)} selected={value === group} invalid={!!error} onPress={() => onChange(group)} />
        ))}
        <GroupCell label="Je ne sais pas" wide selected={value === UNKNOWN_GROUP} invalid={!!error} onPress={() => onChange(UNKNOWN_GROUP)} />
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

function spoken(group: BloodGroup) {
  return `${group.replace(/[+-]/, '')} ${group.endsWith('+') ? 'positif' : 'négatif'}`
}

function GroupCell({
  label,
  spoken: spokenLabel,
  selected,
  invalid,
  wide = false,
  onPress,
}: {
  label: string
  spoken?: string
  selected: boolean
  invalid: boolean
  wide?: boolean
  onPress: () => void
}) {
  const on = useDerivedValue(() => withTiming(selected ? 1 : 0, { duration: motion.fast }))
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    borderWidth: 1.5 + on.value * 0.5,
  }))
  return (
    <Animated.View style={[wide ? styles.cellWide : styles.cell, style, styles.cellShape, {
      backgroundColor: selected ? '#FFFFFF' : ACCOUNT.field,
      borderColor: selected ? ACCOUNT.red : invalid ? '#E8A3AE' : ACCOUNT.fieldLine,
    }]}>
      <Pressable
        onPress={() => {
          if (!selected) {
            Haptics.selectionAsync()
            // La case « bat » une fois quand on la choisit.
            scale.set(withSequence(withTiming(0.94, { duration: 90 }), withSpring(1, motion.spring)))
          }
          onPress()
        }}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={spokenLabel ?? label}
        style={styles.cellPress}
      >
        <Text style={[wide ? styles.cellWideText : styles.cellText, selected && { color: ACCOUNT.red }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  )
}

/** Choix exclusif en cases (ex. sexe), même dessin que la grille des groupes. */
export function ChoiceGrid<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T | null
  onChange: (value: T) => void
  error?: string
}) {
  return (
    <View style={styles.groupWrap}>
      <Text style={styles.choiceLabel}>{label}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => (
          <GroupCell
            key={option.value}
            label={option.label}
            wide={false}
            selected={value === option.value}
            invalid={!!error}
            onPress={() => onChange(option.value)}
          />
        ))}
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

/** Case des conditions : la coche arrive d'un petit ressort. */
export function TermsCheck({ checked, onChange, onOpenTerms, error }: { checked: boolean; onChange: (v: boolean) => void; onOpenTerms: () => void; error?: string }) {
  const mark = useDerivedValue(() => withSpring(checked ? 1 : 0, motion.spring))
  const markStyle = useAnimatedStyle(() => ({ opacity: mark.value, transform: [{ scale: 0.4 + 0.6 * mark.value }] }))
  return (
    <View style={styles.termsWrap}>
      <Pressable
        onPress={() => {
          Haptics.selectionAsync()
          onChange(!checked)
        }}
        hitSlop={8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel="J’accepte les conditions d’utilisation et la politique de confidentialité"
        style={styles.termsRow}
      >
        <View style={[styles.box, { backgroundColor: checked ? ACCOUNT.red : '#FFFFFF', borderColor: checked ? ACCOUNT.red : error ? ACCOUNT.red : '#B9B4AE' }]}>
          <Animated.View style={markStyle}>
            <Svg width={16} height={16} viewBox="0 0 24 24">
              <Path d="M5 12.5l4.5 4.5L19 7.5" stroke="#FFFFFF" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </Animated.View>
        </View>
        <Text style={styles.termsText}>
          J’accepte les{' '}
          <Text style={styles.termsLink} onPress={onOpenTerms} accessibilityRole="link">
            conditions d’utilisation
          </Text>{' '}
          et la{' '}
          <Text style={styles.termsLink} onPress={onOpenTerms} accessibilityRole="link">
            politique de confidentialité
          </Text>
          .
        </Text>
      </Pressable>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
  eyebrow: { fontFamily: LEXEND.semibold, fontSize: 13, letterSpacing: 2.2, color: ACCOUNT.red, textTransform: 'uppercase' },
  segments: { flexDirection: 'row', gap: 8 },
  segment: { width: 36, height: 4, borderRadius: 2, backgroundColor: ACCOUNT.track, overflow: 'hidden' },
  segmentFill: { height: 4, borderRadius: 2, backgroundColor: ACCOUNT.red },
  titleBlock: { gap: 10 },
  title: { fontFamily: LEXEND.semibold, fontSize: 31, lineHeight: 38, letterSpacing: -0.8, color: ACCOUNT.ink },
  subtitle: { fontFamily: LEXEND.regular, fontSize: 14.5, lineHeight: 21, color: ACCOUNT.muted },
  button: { height: 62, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  buttonLabel: { fontFamily: LEXEND.semibold, fontSize: 19, color: '#FFFFFF', letterSpacing: -0.1 },
  buttonArrow: { position: 'absolute', right: 22 },
  footer: { alignSelf: 'center', paddingVertical: 4 },
  footerText: { fontFamily: LEXEND.regular, fontSize: 15, color: ACCOUNT.muted },
  footerAction: { fontFamily: LEXEND.semibold, color: ACCOUNT.red },
  groupWrap: { gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '47.5%', flexGrow: 1, height: 62 },
  cellWide: { width: '100%', height: 62 },
  cellShape: { borderRadius: 14, overflow: 'hidden' },
  cellPress: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontFamily: LEXEND.semibold, fontSize: 21, color: ACCOUNT.ink, letterSpacing: 0.3 },
  cellWideText: { fontFamily: LEXEND.medium, fontSize: 17, color: ACCOUNT.ink },
  error: { fontFamily: LEXEND.regular, fontSize: 13, lineHeight: 18, color: ACCOUNT.red },
  choiceLabel: { fontFamily: LEXEND.medium, fontSize: 16, lineHeight: 22, color: ACCOUNT.ink },
  termsWrap: { gap: 6 },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  box: { width: 26, height: 26, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  termsText: { flex: 1, fontFamily: LEXEND.regular, fontSize: 16.5, lineHeight: 26, color: ACCOUNT.ink },
  termsLink: { fontFamily: LEXEND.semibold, color: ACCOUNT.red },
})
