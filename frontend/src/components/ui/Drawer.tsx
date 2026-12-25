import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

interface DrawerProps {
  isOpen: boolean
  onClose: () => void
  title: string
  description?: string
  children: React.ReactNode
}

/**
 * Panneau latéral : il glisse depuis la droite et laisse la page visible à
 * côté. Un clic à côté du panneau ne le ferme pas (une saisie en cours serait
 * perdue) : la croix, « Annuler » ou Échap le ferment.
 */
export const Drawer: React.FC<DrawerProps> = ({ isOpen, onClose, title, description, children }) => {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = React.useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (isOpen && dialog && !dialog.open) dialog.showModal()
  }, [isOpen])

  if (!isOpen) return null

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="drawer fixed inset-y-0 left-auto right-0 z-50 m-0 h-dvh max-h-none w-full max-w-[30rem] bg-surface text-fg shadow-[var(--shadow-raised)] backdrop:bg-[rgb(9_14_24/0.28)] focus:outline-none"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
          <div>
            <h2 id={titleId} className="text-xl font-semibold tracking-tight text-fg">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="-mr-1.5 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-raised hover:text-fg"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </dialog>
  )
}
