import React from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/Text'
import type { Question } from './answers'

export interface Idea {
  key: string
  text: string
  /** Lu par le lecteur d'écran à la place du texte wolof. */
  label?: string
  hint?: string
  /** Question de base ; sinon le texte part à l'IA. */
  question?: Question
}

export const IDEAS_HEIGHT = 54

/**
 * Questions à toucher, juste au-dessus de la barre : une seule ligne, qui
 * glisse. Cachées pendant que le donneur ou l'assistant parle ; leur place
 * reste réservée, rien ne saute.
 */
export function Ideas({ ideas, hidden, onPick }: { ideas: readonly Idea[]; hidden: boolean; onPick: (idea: Idea) => void }) {
  return (
    <View style={styles.area}>
      {hidden || ideas.length === 0 ? null : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
          {ideas.map((idea) => (
            <Pressable
              key={idea.key}
              onPress={() => onPick(idea)}
              accessibilityRole="button"
              accessibilityLabel={idea.label ?? idea.text}
              accessibilityHint={idea.hint}
              style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}
            >
              <Text variant="bodyStrong">{idea.text}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  area: { height: IDEAS_HEIGHT },
  row: { gap: 9, paddingHorizontal: 24, alignItems: 'center' },
  chip: {
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 19,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  pressed: { opacity: 0.6 },
})
