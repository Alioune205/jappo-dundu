import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import * as Haptics from 'expo-haptics'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { availableQuestions } from '@/features/assistant/answers'
import { AssistantButton } from '@/features/assistant/AssistantButton'
import { fonts, radius, space, useTheme } from '@/theme'

const ICONS: Record<string, IconName> = {
  home: 'home',
  card: 'card',
  alerts: 'bell',
  centers: 'pin',
}
/**
 * Écrans des onglets sans bouton dans la barre : le profil (avatar de
 * l'accueil), l'historique, les badges et l'invitation (lignes de Ma carte).
 */
const HIDDEN = new Set(['profile', 'badges', 'history', 'invite'])

/**
 * Barre d'onglets (maquette de l'accueil) : fond clair séparé par un filet,
 * pictogrammes au trait ; l'onglet actif passe en rouge. Le badge des Alertes
 * compte les demandes sans réponse. Au milieu, deux onglets de chaque côté,
 * le bouton surélevé « Jappo IA » ouvre l'assistant.
 */
export function TabBar(props: BottomTabBarProps & { navigation?: any }) {
  const { state, descriptors, insets, emitter, navigateToTab, navigation } = props
  const router = useRouter()
  const { colors } = useTheme()
  const routes = state.routes.filter((route) => !HIDDEN.has(route.name))
  const activeKey = state.routes[state.index]?.key
  const showAssistant = availableQuestions().length > 0
  const middle = Math.ceil(routes.length / 2)

  const handlePress = (route: (typeof routes)[number], focused: boolean) => {
    const event = (emitter ?? navigation)?.emit?.({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    })

    if (!focused && !event?.defaultPrevented) {
      try {
        Haptics.selectionAsync()
      } catch {
        // Ignorer si les haptics ne sont pas supportés dans le navigateur
      }

      if (typeof navigateToTab === 'function') {
        navigateToTab(route.key)
      } else if (navigation?.navigate) {
        navigation.navigate(route.name, route.params)
      } else {
        router.navigate(`/${route.name}` as any)
      }
    }
  }

  const handleLongPress = (route: (typeof routes)[number]) => {
    ;(emitter ?? navigation)?.emit?.({
      type: 'tabLongPress',
      target: route.key,
    })
  }

  const renderTab = (route: (typeof routes)[number]) => {
    const { options } = descriptors[route.key]
    const focused = route.key === activeKey
    const label = typeof options.title === 'string' ? options.title : route.name
    const badge = options.tabBarBadge
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={badge ? `${label}, ${badge} en attente` : label}
        onPress={() => handlePress(route, focused)}
        onLongPress={() => handleLongPress(route)}
        style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
      >
        <View pointerEvents="none">
          <Icon name={ICONS[route.name] ?? 'pulse'} size={24} color={focused ? 'brand' : 'muted'} strokeWidth={focused ? 2.1 : 1.8} />
          {badge ? (
            <View style={[styles.badge, { backgroundColor: colors.brand, borderColor: colors.surface }]}>
              <Text style={[styles.badgeText, { color: colors.onBrand }]}>{String(badge)}</Text>
            </View>
          ) : null}
        </View>
        <Text
          variant="caption"
          tone={focused ? 'brand' : 'muted'}
          numberOfLines={1}
          style={[styles.label, focused && styles.labelActive]}
        >
          {label}
        </Text>
      </Pressable>
    )
  }

  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: colors.surface, borderTopColor: colors.line, paddingBottom: Math.max(insets.bottom, space.sm) },
      ]}
    >
      {routes.slice(0, middle).map(renderTab)}
      {showAssistant ? <AssistantButton style={styles.tab} labelStyle={styles.label} /> : null}
      {routes.slice(middle).map(renderTab)}
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.sm + 2 },
  tab: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: space.xs },
  pressed: { opacity: 0.6 },
  label: { fontSize: 12, lineHeight: 16 },
  labelActive: { fontFamily: fonts.semibold },
  badge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.semibold, fontSize: 10, lineHeight: 12 },
})
