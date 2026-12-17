import React, { forwardRef, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native'
import Animated, { FadeIn, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { motion } from '@/theme'
import { Glyph, SenegalFlag, type GlyphName } from './Glyph'
import { ACCOUNT, LEXEND } from './theme'

/** Libellé au-dessus du champ et message (aide ou erreur) en dessous. */
function FieldFrame({ label, error, hint, children }: { label?: string; error?: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={styles.frame}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {children}
      {error ? (
        <Animated.View entering={FadeIn.duration(motion.fast)}>
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        </Animated.View>
      ) : hint ? (
        hint
      ) : null}
    </View>
  )
}

/** Boîte grise ; au focus elle blanchit et prend un liseré rouge. Une erreur garde le liseré. */
function useBoxStyle(focused: boolean, invalid: boolean) {
  const focus = useSharedValue(0)
  useEffect(() => {
    focus.set(withTiming(focused ? 1 : 0, { duration: motion.fast }))
  }, [focus, focused])
  return useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(focus.value, [0, 1], [ACCOUNT.field, '#FFFFFF']),
    borderColor: invalid ? ACCOUNT.red : interpolateColor(focus.value, [0, 1], [ACCOUNT.fieldLine, ACCOUNT.red]),
  }))
}

export interface AccountFieldProps extends TextInputProps {
  label?: string
  error?: string
  hint?: React.ReactNode
  icon?: GlyphName
  /** Mot de passe : saisie masquée et œil pour l'afficher. */
  password?: boolean
}

export const AccountField = forwardRef<TextInputInstance, AccountFieldProps>(function AccountField(
  { label, error, hint, icon, password = false, onFocus, onBlur, style, ...props },
  ref
) {
  const [focused, setFocused] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const boxStyle = useBoxStyle(focused, !!error)
  return (
    <FieldFrame label={label} error={error} hint={hint}>
      <Animated.View style={[styles.box, boxStyle]}>
        {icon ? <Glyph name={icon} color={error || focused ? ACCOUNT.red : ACCOUNT.muted} /> : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label ?? props.placeholder}
          placeholderTextColor={ACCOUNT.subtle}
          selectionColor={ACCOUNT.red}
          cursorColor={ACCOUNT.red}
          secureTextEntry={password && !revealed}
          autoCapitalize={password ? 'none' : props.autoCapitalize}
          autoCorrect={password ? false : props.autoCorrect}
          {...props}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            onBlur?.(e)
          }}
          style={[styles.input, style]}
        />
        {password ? (
          <Pressable
            onPress={() => setRevealed((value) => !value)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            style={styles.eye}
          >
            <Glyph name={revealed ? 'eyeOff' : 'eye'} color={revealed ? ACCOUNT.ink : ACCOUNT.muted} />
          </Pressable>
        ) : null}
      </Animated.View>
    </FieldFrame>
  )
})

export interface PhoneFieldProps extends Omit<TextInputProps, 'value' | 'onChangeText'> {
  label?: string
  value: string
  onChangeText: (value: string) => void
  error?: string
  hint?: React.ReactNode
}

/** Téléphone sénégalais : drapeau et « +221 » fixes, puis les 9 chiffres. */
export const PhoneField = forwardRef<TextInputInstance, PhoneFieldProps>(function PhoneField(
  { label, value, onChangeText, error, hint, onFocus, onBlur, ...props },
  ref
) {
  const [focused, setFocused] = useState(false)
  const boxStyle = useBoxStyle(focused, !!error)
  return (
    <FieldFrame label={label} error={error} hint={hint}>
      <Animated.View style={[styles.box, boxStyle]}>
        <View style={styles.flag}>
          <SenegalFlag />
        </View>
        <Text style={styles.prefix}>+221</Text>
        <View style={styles.divider} />
        <TextInput
          ref={ref}
          accessibilityLabel={`${label ?? 'Téléphone'}, indicatif plus 221`}
          placeholder="77 123 45 67"
          placeholderTextColor={ACCOUNT.subtle}
          selectionColor={ACCOUNT.red}
          cursorColor={ACCOUNT.red}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={12}
          {...props}
          value={value}
          onChangeText={onChangeText}
          onFocus={(e) => {
            setFocused(true)
            onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            onBlur?.(e)
          }}
          style={styles.input}
        />
      </Animated.View>
    </FieldFrame>
  )
})

/** Petite aide sous un champ, avec un cadenas (« ce numéro sert à vous connecter… »). */
export function PrivacyHint({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.hintRow}>
      <View style={styles.hintIcon}>
        <Glyph name="lock" size={16} color={ACCOUNT.muted} />
      </View>
      <Text style={styles.hint}>{children}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { gap: 10 },
  label: { fontFamily: LEXEND.medium, fontSize: 16, lineHeight: 22, color: ACCOUNT.ink },
  error: { fontFamily: LEXEND.regular, fontSize: 13, lineHeight: 18, color: ACCOUNT.red },
  box: {
    height: 58,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // Pas de contour du navigateur : le liseré animé de la boîte en tient lieu.
  input: { flex: 1, height: '100%', fontFamily: LEXEND.regular, fontSize: 17, color: ACCOUNT.ink, padding: 0, outlineWidth: 0 },
  flag: { flexShrink: 0, borderRadius: 3, overflow: 'hidden' },
  placeholder: { color: ACCOUNT.subtle },
  prefix: { fontFamily: LEXEND.regular, fontSize: 17, color: ACCOUNT.ink },
  divider: { width: 1, height: 26, backgroundColor: ACCOUNT.fieldLine },
  eye: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  hintRow: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  hintIcon: { paddingTop: 1 },
  hint: { flex: 1, fontFamily: LEXEND.regular, fontSize: 13.5, lineHeight: 19, color: ACCOUNT.muted },
})
