import { AppLayout } from '@/components/layout/AppLayout'
import { RequireAuth, RequireTeam, SuspenseWrapper } from '@/components/layout/RouteGuards'
import { RouteError } from '@/components/ErrorBoundary'
import {
  Dashboard,
  BloodManagement,
  BedsManagement,
  MLPredictions,
  FacilitiesManagement,
  Profile,
  Login,
  NotFound,
  Landing,
  WeeklyReport,
  JoinNetwork,
  Team,
} from '@/pages/lazy'

export const routes = [
  {
    // Page d'accueil publique : informations sur le don de sang.
    path: '/bienvenue',
    errorElement: <RouteError />,
    element: (
      <SuspenseWrapper bare>
        <Landing />
      </SuspenseWrapper>
    ),
  },
  {
    // Demande d'adhésion d'un établissement (page publique).
    path: '/rejoindre',
    errorElement: <RouteError />,
    element: (
      <SuspenseWrapper bare>
        <JoinNetwork />
      </SuspenseWrapper>
    ),
  },
  {
    path: '/login',
    errorElement: <RouteError />,
    element: (
      <SuspenseWrapper bare>
        <Login />
      </SuspenseWrapper>
    ),
  },
  {
    path: '/',
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        // Tableau de bord de l'équipe : plein écran, hors de la mise en page du site.
        path: 'equipe',
        element: (
          <RequireTeam>
            <SuspenseWrapper bare>
              <Team />
            </SuspenseWrapper>
          </RequireTeam>
        ),
      },
      {
        element: <AppLayout />,
        children: [
          {
            index: true,
            element: (
              <SuspenseWrapper>
                <Dashboard />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'blood',
            element: (
              <SuspenseWrapper>
                <BloodManagement />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'beds',
            element: (
              <SuspenseWrapper>
                <BedsManagement />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'ml',
            element: (
              <SuspenseWrapper>
                <MLPredictions />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'facilities',
            element: (
              <SuspenseWrapper>
                <FacilitiesManagement />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'rapport',
            element: (
              <SuspenseWrapper>
                <WeeklyReport />
              </SuspenseWrapper>
            ),
          },
          {
            path: 'profile',
            element: (
              <SuspenseWrapper>
                <Profile />
              </SuspenseWrapper>
            ),
          },
          {
            path: '*',
            element: (
              <SuspenseWrapper>
                <NotFound />
              </SuspenseWrapper>
            ),
          },
        ],
      },
    ],
  },
]
