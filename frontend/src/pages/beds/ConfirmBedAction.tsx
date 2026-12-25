import React from 'react'
import { ArrowRight } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { BedCapacity, BedReservation } from '@/types/api'
import type { BedActions } from './useBedActions'

/** Action demandée sur un service, en attente de confirmation. */
export type BedRequest =
  | { kind: 'admit' | 'discharge'; capacityId: number }
  | { kind: 'fulfill' | 'cancel'; capacityId: number; reservation: BedReservation }

interface ConfirmBedActionProps {
  request: BedRequest | null
  /** Le service concerné, relu en direct : les chiffres suivent les autres postes. */
  cap: BedCapacity | undefined
  actions: BedActions
  onClose: () => void
}

/**
 * Confirmation des gestes qui changent le nombre de lits. Elle rappelle le
 * service et montre l'effet (« lits libres : 6 → 5 ») avant d'enregistrer.
 */
export const ConfirmBedAction: React.FC<ConfirmBedActionProps> = ({ request, cap, actions, onClose }) => {
  if (!request || !cap) return null

  const free = cap.available_beds
  const patient = 'reservation' in request ? request.reservation.reference || 'Patient attendu' : null
  const copy = {
    admit: {
      title: 'Admettre un patient ?',
      text: 'Un patient sans réservation va occuper un lit de ce service.',
      confirm: 'Oui, admettre',
      after: free - 1,
      possible: free > 0,
    },
    discharge: {
      title: 'Enregistrer une sortie ?',
      text: 'Un patient quitte ce service, son lit se libère.',
      confirm: 'Oui, libérer le lit',
      after: free + 1,
      possible: cap.occupied_beds > 0,
    },
    fulfill: {
      title: 'Le patient est arrivé ?',
      text: 'Son lit réservé devient occupé.',
      confirm: 'Oui, il est arrivé',
      after: free,
      possible: true,
    },
    cancel: {
      title: 'Libérer ce lit réservé ?',
      text: 'Le patient n’est plus attendu, son lit redevient libre.',
      confirm: 'Oui, libérer le lit',
      after: free + 1,
      possible: true,
    },
  }[request.kind]

  const mutation = actions[request.kind]
  const confirm = () =>
    // Succès ou refus du serveur, la fenêtre se ferme : l'erreur s'affiche dans la page.
    mutation.mutate('reservation' in request ? request.reservation.id : request.capacityId, { onSettled: onClose })

  return (
    <ConfirmDialog
      isOpen
      onCancel={onClose}
      onConfirm={confirm}
      title={copy.title}
      confirmLabel={copy.confirm}
      tone={request.kind === 'cancel' ? 'danger' : 'primary'}
      isLoading={mutation.isPending}
      disabled={!copy.possible}
    >
      <p className="leading-relaxed text-muted">{copy.text}</p>
      <div className="flex items-center justify-between gap-4 rounded-2xl bg-raised px-4 py-3.5">
        <div className="min-w-0">
          <p className="font-semibold text-fg">{cap.category_display}</p>
          <p className="truncate text-xs text-muted">{patient ?? cap.facility?.name}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="num flex items-center justify-end gap-2 text-xl font-semibold leading-none text-fg">
            {copy.after !== free && (
              <>
                <span className="text-subtle">{free}</span>
                <ArrowRight className="h-4 w-4 text-subtle" aria-label="devient" />
              </>
            )}
            <span>{copy.possible ? copy.after : free}</span>
          </p>
          <p className="mt-1 text-2xs text-muted">lits libres</p>
        </div>
      </div>
    </ConfirmDialog>
  )
}
