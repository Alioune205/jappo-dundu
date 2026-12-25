/**
 * Comptes de démonstration (créés par `python manage.py setup_demo`, backend/users/demo.py).
 *
 * Ils n'apparaissent que si VITE_SHOW_DEMO_ACCOUNTS vaut « true » : c'est le cas
 * avec `npm run dev` (.env.development), jamais dans un build de production
 * (`npm run build` ne lit pas ce fichier). La condition vaut alors `false` à la
 * compilation : les identifiants et le mot de passe disparaissent du JavaScript livré.
 */
export const SHOW_DEMO_ACCOUNTS = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === 'true'

export interface DemoAccounts {
  password: string
  accounts: { username: string; label: string }[]
}

export const DEMO_ACCOUNTS: DemoAccounts | null = SHOW_DEMO_ACCOUNTS
  ? {
      password: 'Password123!',
      accounts: [
        { username: 'admin', label: 'Administrateur général' },
        { username: 'dr.diop', label: 'Admin. des lits' },
        { username: 'cnts.dakar', label: 'Admin. du sang (CNTS)' },
        { username: 'banque.principal', label: 'Sang (hôpital)' },
      ],
    }
  : null
