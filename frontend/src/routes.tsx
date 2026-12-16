import { AppLayout } from '@/components/layout/AppLayout'
import { RequireAuth, SuspenseWrapper } from '@/components/layout/RouteGuards'
import { RouteError } from '@/components/ErrorBoundary'
import {
  Dashboard,
  BloodManagement,
  BedsManagement,
  AmbulancesManagement,
  MLPredictions,
  FacilitiesManagement,
  Profile,
  Login,
  NotFound,
  Landing,
  Locate,
  WeeklyReport,
  JoinNetwork,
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
    // Lien envoyé par SMS à un appelant du SAMU : page publique, sans compte.
    path: '/localiser/:token',
    errorElement: <RouteError />,
    element: (
      <SuspenseWrapper bare>
        <Locate />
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
            path: 'ambulances',
            element: (
              <SuspenseWrapper>
                <AmbulancesManagement />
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
