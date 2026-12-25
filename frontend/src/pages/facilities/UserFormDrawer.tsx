import React, { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BedDouble, Droplets, Eye, EyeOff, ShieldCheck, Smartphone, WandSparkles } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { fetchAllPages } from '@/lib/pagination'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Drawer'
import { Input, Select } from '@/components/ui/Input'
import { BED_FACILITY_TYPES, FACILITY_TYPES } from '@/lib/constants'
import type { AdminUser, AdminUserInput, Facility, FacilityType, Role } from '@/types/api'
import { QK } from '@/lib/queryKeys'

const EMPTY_USER: AdminUserInput = {
  username: '',
  password: '',
  first_name: '',
  last_name: '',
  email: '',
  phone_number: '',
  region: 'dakar',
  role: 'bed_manager',
  facility_id: null,
  is_active: true,
}

interface RoleChoice {
  value: Role
  label: string
  hint: string
  icon: React.ElementType
  /** Établissements possibles (même règle que l'API) ; absent : aucun rattachement. */
  facilityTypes?: FacilityType[]
}

/** Rôles proposés à la création ; le rôle historique « personnel hospitalier » ne l'est plus. */
const ROLE_CHOICES: RoleChoice[] = [
  {
    value: 'bed_manager',
    label: 'Admin. des lits',
    hint: 'Admissions, sorties, réservations',
    icon: BedDouble,
    facilityTypes: BED_FACILITY_TYPES,
  },
  {
    value: 'blood_manager',
    label: 'Admin. du sang',
    hint: 'Demandes, dons, prévisions',
    icon: Droplets,
    facilityTypes: FACILITY_TYPES.map((t) => t.value),
  },
  { value: 'admin', label: 'Admin. général', hint: 'Consulte tout, gère les comptes', icon: ShieldCheck },
  { value: 'donor', label: 'Donneur', hint: 'Application mobile', icon: Smartphone },
]

/** Sans les caractères qui se confondent à la lecture (0/O, 1/l/I). */
const PASSWORD_CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const PASSWORD_LENGTH = 12

function generatePassword(): string {
  // Tirage sans biais : les octets au-delà du dernier multiple entier sont écartés.
  const limit = 256 - (256 % PASSWORD_CHARS.length)
  let password = ''
  while (password.length < PASSWORD_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(PASSWORD_LENGTH))) {
      if (byte < limit && password.length < PASSWORD_LENGTH) password += PASSWORD_CHARS[byte % PASSWORD_CHARS.length]
    }
  }
  return password
}

interface UserFormDrawerProps {
  isOpen: boolean
  onClose: () => void
  onCreated: (user: AdminUser) => void
}

/** Création d'un compte dans un panneau latéral : la liste des comptes reste visible à côté. */
export const UserFormDrawer: React.FC<UserFormDrawerProps> = ({ isOpen, onClose, onCreated }) => (
  <Drawer
    isOpen={isOpen}
    onClose={onClose}
    title="Nouveau compte"
    description="La personne pourra se connecter tout de suite."
  >
    <UserForm onCancel={onClose} onCreated={onCreated} />
  </Drawer>
)

const UserForm: React.FC<{ onCancel: () => void; onCreated: (user: AdminUser) => void }> = ({ onCancel, onCreated }) => {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<AdminUserInput>(EMPTY_USER)
  const [showPassword, setShowPassword] = useState(false)
  const set = (patch: Partial<AdminUserInput>) => setForm((current) => ({ ...current, ...patch }))

  // Liste complète des établissements, indépendante des filtres de l'onglet.
  const { data: facilities = [] } = useQuery<Facility[]>({
    queryKey: QK.facilityOptions,
    queryFn: async () => await fetchAllPages<Facility>('/api/facilities/'),
  })
  const allowedTypes = ROLE_CHOICES.find((r) => r.value === form.role)?.facilityTypes
  const allowedFacilities = facilities.filter((f) => allowedTypes?.includes(f.facility_type))

  const chooseRole = (role: Role) => {
    const types = ROLE_CHOICES.find((r) => r.value === role)?.facilityTypes
    // L'établissement choisi reste s'il convient au nouveau rôle.
    const keeps = facilities.some((f) => f.id === form.facility_id && types?.includes(f.facility_type))
    set({ role, facility_id: keeps ? form.facility_id : null })
  }

  const create = useMutation({
    mutationFn: () => api.post<AdminUser>('/api/users/', form),
    onSuccess: (user) => {
      queryClient.invalidateQueries({ queryKey: QK.adminUsers })
      onCreated(user)
    },
  })
  const fieldErrors = create.error instanceof ApiError ? create.error.fieldErrors : {}
  const errorOf = (field: string) => fieldErrors[field]?.[0]

  const canSave =
    !!form.first_name?.trim() &&
    !!form.last_name?.trim() &&
    !!form.username?.trim() &&
    !!form.password &&
    (!allowedTypes || !!form.facility_id)

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave) create.mutate()
      }}
    >
      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 pb-6 pt-2">
        {create.error && (
          <Alert tone="danger">
            {create.error instanceof Error ? create.error.message : 'Erreur lors de la création du compte.'}
          </Alert>
        )}

        <Section title="La personne">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Prénom"
              required
              autoFocus
              autoComplete="off"
              value={form.first_name}
              error={errorOf('first_name')}
              onChange={(e) => set({ first_name: e.target.value })}
            />
            <Input
              label="Nom"
              required
              autoComplete="off"
              value={form.last_name}
              error={errorOf('last_name')}
              onChange={(e) => set({ last_name: e.target.value })}
            />
          </div>
          <Input
            label="Adresse e-mail"
            type="email"
            autoComplete="off"
            placeholder="ex. diallo@hopital.sn"
            value={form.email}
            error={errorOf('email')}
            onChange={(e) => set({ email: e.target.value })}
          />
          <Input
            label="Téléphone"
            type="tel"
            autoComplete="off"
            placeholder="77 123 45 67"
            value={form.phone_number}
            error={errorOf('phone_number')}
            onChange={(e) => set({ phone_number: e.target.value })}
          />
        </Section>

        <Section title="Son rôle">
          <div role="radiogroup" aria-label="Rôle" className="grid grid-cols-2 gap-2.5">
            {ROLE_CHOICES.map(({ value, label, hint, icon: Icon }) => {
              const checked = form.role === value
              return (
                <label
                  key={value}
                  className={`relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-3.5 transition-colors focus-within:ring-2 focus-within:ring-[var(--focus)]/40 ${
                    checked ? 'border-brand bg-brand-soft' : 'border-line-strong hover:bg-raised'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    className="sr-only"
                    checked={checked}
                    onChange={() => chooseRole(value)}
                  />
                  <Icon className={`h-[1.125rem] w-[1.125rem] ${checked ? 'text-fg' : 'text-muted'}`} aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-semibold text-fg">{label}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">{hint}</span>
                  </span>
                </label>
              )
            })}
          </div>
          {errorOf('role') && <p className="text-xs text-critical">{errorOf('role')}</p>}
          {allowedTypes && (
            <Select
              label="Établissement"
              required
              value={form.facility_id ?? ''}
              error={errorOf('facility_id')}
              onChange={(e) => set({ facility_id: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Choisir un établissement…</option>
              {allowedFacilities.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name} ({fac.city})
                </option>
              ))}
            </Select>
          )}
        </Section>

        <Section title="Sa connexion">
          <Input
            label="Identifiant"
            required
            autoComplete="off"
            placeholder="ex. dr.diallo"
            value={form.username}
            error={errorOf('username')}
            onChange={(e) => set({ username: e.target.value })}
          />
          <div className="relative">
            <Input
              label="Mot de passe initial"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              className="pr-11"
              value={form.password}
              error={errorOf('password')}
              helperText="8 caractères au moins. La personne pourra le changer dans son profil."
              onChange={(e) => set({ password: e.target.value })}
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              className="absolute right-1 top-[1.875rem] flex h-8 w-9 cursor-pointer items-center justify-center rounded-lg text-muted hover:text-fg"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                set({ password: generatePassword() })
                setShowPassword(true)
              }}
              className="absolute right-0 top-0 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-info hover:underline"
            >
              <WandSparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Générer
            </button>
          </div>
        </Section>
      </div>

      <footer className="flex gap-2.5 border-t border-line px-6 py-4">
        <Button variant="secondary" size="lg" onClick={onCancel}>
          Annuler
        </Button>
        <Button type="submit" size="lg" className="flex-1" disabled={!canSave} isLoading={create.isPending}>
          Créer le compte
        </Button>
      </footer>
    </form>
  )
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="space-y-3.5">
    <legend className="mb-3 text-sm font-semibold text-fg">{title}</legend>
    {children}
  </fieldset>
)
