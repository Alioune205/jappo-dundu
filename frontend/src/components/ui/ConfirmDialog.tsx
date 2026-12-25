import React from 'react'
import { Button } from './Button'
import { Modal } from './Modal'

interface ConfirmDialogProps {
  isOpen: boolean
  onCancel: () => void
  onConfirm: () => void
  title: string
  children: React.ReactNode
  /** Le bouton dit ce qui va se passer (« Oui, admettre »), jamais « OK ». */
  confirmLabel: string
  tone?: 'primary' | 'danger'
  isLoading?: boolean
  disabled?: boolean
}

/** Demande confirmation avant une action qui change les chiffres : un clic de travers ne suffit plus. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onCancel,
  onConfirm,
  title,
  children,
  confirmLabel,
  tone = 'primary',
  isLoading = false,
  disabled = false,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onCancel}
    title={title}
    maxWidth="sm"
    footer={
      <>
        <Button variant="ghost" onClick={onCancel} disabled={isLoading}>
          Annuler
        </Button>
        <Button variant={tone} onClick={onConfirm} isLoading={isLoading} disabled={disabled}>
          {confirmLabel}
        </Button>
      </>
    }
  >
    {children}
  </Modal>
)
