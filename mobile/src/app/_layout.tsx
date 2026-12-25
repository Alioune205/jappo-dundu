import React, { useCallback, useState } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import * as Notifications from 'expo-notifications'
import { Stack, usePathname } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useFonts } from 'expo-font'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { OnboardingProvider, useOnboarding } from '@/context/OnboardingContext'
import { ThemeProvider } from '@/context/ThemeContext'
import { finishProviderReturn } from '@/features/auth/returnWindow'
import { Entrance } from '@/features/entrance/Entrance'
import { configureNotificationHandler } from '@/lib/push'
import '@/lib/webStyles'
import { useTheme } from '@/theme'

// Fenêtre de Google revenue ici (web) : rien à afficher, surtout pas l'animation.
const returningFromProvider = finishProviderReturn()

// Le splash natif (la goutte) reste affiché jusqu'à la première image de l'animation d'entrée.
SplashScreen.preventAutoHideAsync().catch(() => undefined)
// Pas de fondu natif : Entrance prend le relais à l'identique, puis anime.
SplashScreen.setOptions({ fade: false })

// Notification reçue application ouverte : bannière et son, comme application fermée.
configureNotificationHandler()

// Retour au premier plan = « focus » : les données périmées se rafraîchissent.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'))
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})

export default function RootLayout() {
  // Fichiers importés un à un : l'index des paquets embarquerait les 32 graisses des deux familles.
  const [fontsLoaded, fontError] = useFonts({
    IBMPlexSans_400Regular: require('@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf'),
    IBMPlexSans_500Medium: require('@expo-google-fonts/ibm-plex-sans/500Medium/IBMPlexSans_500Medium.ttf'),
    IBMPlexSans_600SemiBold: require('@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf'),
    IBMPlexMono_500Medium: require('@expo-google-fonts/ibm-plex-mono/500Medium/IBMPlexMono_500Medium.ttf'),
    // Onboarding, connexion, inscription : grands titres (Anton), textes et formulaires (Lexend).
    Anton_400Regular: require('@expo-google-fonts/anton/400Regular/Anton_400Regular.ttf'),
    Lexend_400Regular: require('@expo-google-fonts/lexend/400Regular/Lexend_400Regular.ttf'),
    Lexend_500Medium: require('@expo-google-fonts/lexend/500Medium/Lexend_500Medium.ttf'),
    Lexend_600SemiBold: require('@expo-google-fonts/lexend/600SemiBold/Lexend_600SemiBold.ttf'),
    // Accueil du donneur : grand titre et nom du centre (serif éditorial, d'après la maquette de l'équipe).
    DMSerifDisplay_400Regular: require('@expo-google-fonts/dm-serif-display/400Regular/DMSerifDisplay_400Regular.ttf'),
    DMSerifDisplay_400Regular_Italic: require('@expo-google-fonts/dm-serif-display/400Regular_Italic/DMSerifDisplay_400Regular_Italic.ttf'),
  })

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <OnboardingProvider>
            <AuthProvider>
              {/* Polices indisponibles : on continue avec celles du système plutôt que de bloquer. */}
              <RootNavigator fontsReady={fontsLoaded || !!fontError} />
            </AuthProvider>
          </OnboardingProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}

/** Application ouverte en touchant une notification (urgence) : pas de longue animation. */
const openedByNotification = () => {
  if (Platform.OS === 'web') return false
  try {
    return Notifications.getLastNotificationResponse() !== null
  } catch {
    return false
  }
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { colors, scheme } = useTheme()
  const { done } = useOnboarding()
  const { isRestoring } = useAuth()
  const pathname = usePathname()
  const [entrance, setEntrance] = useState<'playing' | 'settled' | 'over'>('playing')
  const [short] = useState(openedByNotification)
  const hideSplash = useCallback(() => {
    SplashScreen.hideAsync().catch(() => undefined)
  }, [])
  const settle = useCallback(() => setEntrance((now) => (now === 'playing' ? 'settled' : now)), [])
  const end = useCallback(() => setEntrance('over'), [])

  // Les polices d'abord (le nom s'écrit dans l'animation) ; l'onboarding et la
  // session se relisent pendant qu'elle joue.
  if (!fontsReady || returningFromProvider) return null
  const mounted = entrance !== 'playing' && done !== null && !isRestoring

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {mounted ? (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.canvas },
            animation: 'fade',
            animationDuration: 260,
          }}
        >
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Screen name="onboarding" options={{ animation: 'none', gestureEnabled: false }} />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(app)" />
        </Stack>
      ) : null}
      {entrance === 'over' && mounted ? null : (
        <Entrance pathname={mounted ? pathname : null} short={short} onReady={hideSplash} onSettled={settle} onDone={end} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({ root: { flex: 1 } })
