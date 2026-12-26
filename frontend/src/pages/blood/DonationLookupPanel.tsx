import React, { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ScanLine } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/context/AuthContext'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { formatDate } from '@/lib/format'
import type { DonorLookup } from '@/types/api'
import { CardScanner } from './CardScanner'

/** Code de carte donneur (« JD-7KQ4-M9PX ») : saisi, ou contenu du QR code tapé par une douchette. */
const CARD_CODE = /JD-?[0-9A-Z]{4}-?[0-9A-Z]{4}/i
const isCardCode = (value: string) => CARD_CODE.test(value.replace(/\s+/g, ''))

/**
 * Enregistrement d'un don spontané : recherche du donneur par sa carte (QR code
 * de l'application, lu par la caméra du poste ou une douchette, ou saisi) ou par
 * son téléphone, puis validation.
 */
export const DonationLookupPanel: React.FC = () => {
  const { user } = useAuth()
  const [phone, setPhone] = useState('')
  const [donor, setDonor] = useState<DonorLookup | null>(null)
  const [scanning, setScanning] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'danger'; text: string } | null>(null)

  const lookup = async (value: string) => {
    setLookupError(null)
    setMessage(null)
    const byCard = isCardCode(value)
    try {
      setDonor(
        await api.get<DonorLookup>('/api/sang/donors/lookup/', byCard ? { card_code: value } : { phone_number: value })
      )
    } catch {
      setLookupError(
        byCard ? 'Aucun donneur avec cette carte.' : 'Aucun profil donneur trouvé pour ce numéro de téléphone.'
      )
      setDonor(null)
    }
  }

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault()
    if (phone) void lookup(phone)
  }

  /** Carte lue par la caméra : le champ reçoit le numéro seul, la recherche part aussitôt. */
  const handleScan = (value: string) => {
    const code = (value.replace(/\s+/g, '').match(CARD_CODE)?.[0] ?? value).toUpperCase()
    setScanning(false)
    setPhone(code)
    void lookup(code)
  }

  const record = useMutation({
    mutationFn: (donorId: number) =>
      api.post('/api/sang/donations/', { donor_id: donorId, facility_id: user?.facility?.id }),
    onSuccess: () => {
      setMessage({ type: 'success', text: 'Don enregistré. Le profil du donneur est à jour.' })
      setDonor(null)
      setPhone('')
    },
    onError: (err: unknown) => {
      setMessage({
        type: 'danger',
        text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du don.',
      })
    },
  })

  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">Enregistrer un don</h3>
        <Button variant="outline" size="sm" icon={<ScanLine className="h-3.5 w-3.5" />} onClick={() => setScanning(true)}>
          Scanner
        </Button>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        Scannez la carte du donneur (application mobile), ou saisissez son code ou son téléphone.
      </p>

      <form onSubmit={handleLookup} className="mt-3 flex items-end gap-2">
        <Input
          id="donor-lookup"
          label="Carte ou téléphone"
          type="text"
          autoComplete="off"
          placeholder="JD-7KQ4-M9PX ou 77 123 45 67"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          Rechercher
        </Button>
      </form>

      {lookupError && <p className="mt-2 text-xs text-critical">{lookupError}</p>}
      {message && (
        <Alert tone={message.type} className="mt-3" onClose={() => setMessage(null)}>
          {message.text}
        </Alert>
      )}

      {donor && (
        <div className="mt-3 rounded border border-line text-xs">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="truncate font-medium text-fg">{donor.full_name}</span>
            <span className="num font-medium text-fg">{donor.blood_group}</span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
            <span className="text-muted">
              Dernier don : <span className="num text-fg">{formatDate(donor.last_donation_date)}</span>
            </span>
            <span className={`inline-flex items-center gap-1.5 ${donor.is_eligible ? 'text-ok' : 'text-critical'}`}>
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${donor.is_eligible ? 'bg-ok' : 'bg-critical'}`} />
              {donor.is_eligible ? 'Éligible' : 'Inéligible'}
            </span>
          </div>
          <div className="flex justify-end border-t border-line px-3 py-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => record.mutate(donor.id)}
              isLoading={record.isPending}
              disabled={!donor.is_eligible}
            >
              Valider le don
            </Button>
          </div>
        </div>
      )}

      <CardScanner isOpen={scanning} onClose={() => setScanning(false)} accepts={isCardCode} onScan={handleScan} />
    </section>
  )
}
