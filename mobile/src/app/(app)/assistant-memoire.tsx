import React from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { Text } from '@/components/ui/Text'
import { formatDate } from '@/lib/dates'
import { useAssistantMemory, useChangeMemory } from '@/lib/queries'
import { radius, space, useTheme } from '@/theme'

/**
 * « Ce que l'assistant retient » : les préférences que le donneur a dites à
 * l'assistant (centre préféré, jours libres, transport…), gardées d'une
 * conversation à l'autre. Jamais sa santé : le serveur l'écarte
 * (backend/assistant/memory.py). Le donneur les voit, en efface une ou toutes,
 * ou coupe la mémoire (ce qui efface tout).
 *
 * Responsable du domaine : Pape Alioune Sene (application mobile)
 */
export default function AssistantMemoryScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  const memory = useAssistantMemory()
  const change = useChangeMemory()
  const state = memory.data
  const notes = state?.souvenirs ?? []
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/assistant'))

  return (
    <View style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <View style={[styles.topBar, { paddingTop: insets.top + space.md, borderColor: colors.line }]}>
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Retour"
          hitSlop={8}
          style={[styles.round, { backgroundColor: colors.surface, borderColor: colors.line }]}
        >
          <Icon name="back" size={20} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="heading" accessibilityRole="header">
            Ce que l’assistant retient
          </Text>
          <Text variant="caption" tone="muted">
            Mémoire de l’assistant vocal
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}>
        <Card style={styles.intro}>
          <View style={[styles.icon, { backgroundColor: colors.brandSoft }]}>
            <Icon name="sparkle" size={20} color="brand" strokeWidth={2} />
          </View>
          <Text variant="body" tone="muted" style={styles.flex}>
            Quand vous lui parlez, l’assistant retient vos préférences pour mieux vous aider la prochaine fois : votre
            centre préféré, les jours où vous êtes libre, votre moyen de transport. Il ne retient jamais rien sur votre
            santé.
          </Text>
        </Card>

        {memory.isLoading ? (
          <Text variant="body" tone="muted">
            Chargement…
          </Text>
        ) : memory.isError || !state ? (
          <>
            <Text variant="body" tone="muted">
              Impossible de charger la mémoire de l’assistant. Vérifiez votre connexion.
            </Text>
            <Button label="Réessayer" variant="secondary" onPress={() => void memory.refetch()} />
          </>
        ) : (
          <>
            <Card style={styles.toggle}>
              <View style={styles.flex}>
                <Text variant="bodyStrong">Se souvenir de mes préférences</Text>
                <Text variant="caption" tone="muted">
                  {state.actif ? 'Couper la mémoire efface tout ce qui est retenu.' : 'L’assistant ne retient plus rien.'}
                </Text>
              </View>
              <Switch
                value={state.actif}
                disabled={change.isPending}
                onValueChange={(actif) => change.mutate({ actif })}
                trackColor={{ false: colors.lineStrong, true: colors.brand }}
                thumbColor="#FFFFFF"
                ios_backgroundColor={colors.lineStrong}
                accessibilityLabel="Se souvenir de mes préférences"
              />
            </Card>

            {state.actif ? (
              notes.length === 0 ? (
                <Text variant="body" tone="muted">
                  L’assistant n’a encore rien retenu. Dites-lui par exemple : « Je préfère donner au CNTS » ou « Je suis
                  libre le samedi matin ».
                </Text>
              ) : (
                <>
                  <Text variant="eyebrow" tone="subtle">
                    {notes.length === 1 ? '1 préférence retenue' : `${notes.length} préférences retenues`}
                  </Text>
                  <View style={styles.notes}>
                    {notes.map((note) => (
                      <View key={note.id} style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                        <View style={styles.flex}>
                          <Text variant="body">{note.texte}</Text>
                          <Text variant="caption" tone="muted">
                            {`Retenu le ${formatDate(note.date)}`}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => change.mutate({ forget: note.id })}
                          disabled={change.isPending}
                          accessibilityRole="button"
                          accessibilityLabel={`Effacer : ${note.texte}`}
                          hitSlop={8}
                          style={({ pressed }) => [styles.remove, { backgroundColor: colors.raised, opacity: pressed ? 0.7 : 1 }]}
                        >
                          <Icon name="close" size={16} color="muted" />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                  <Button
                    label="Tout effacer"
                    variant="secondary"
                    loading={change.isPending}
                    onPress={() => change.mutate({ forget: null })}
                  />
                </>
              )
            ) : null}
            {change.isError ? (
              <Text variant="caption" tone="muted">
                La modification n’a pas pu être enregistrée. Réessayez.
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.lg },
  intro: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  notes: { gap: space.sm },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1 },
  remove: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
})
