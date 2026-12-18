import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useOutletContext } from 'react-router-dom'
import { SESSION_EXPIRED_EVENT } from './api/errors.js'
import { authConfigurationError, isMockMode } from './auth/amplifyConfig.js'
import { mockIdentity } from './api/mock.js'
import AppShell from './layout/AppShell.jsx'
import Skeleton from './components/Skeleton.jsx'
import './App.css'

const LocationsPage = lazy(() => import('./pages/LocationsPage.jsx'))
const Authenticator = lazy(() => import('@aws-amplify/ui-react').then(({ Authenticator: Component }) => ({ default: Component })))
const OverviewPage = lazy(() => import('./pages/OverviewPage.jsx'))
const ActivityPage = lazy(() => import('./pages/ActivityPage.jsx'))
const HostPage = lazy(() => import('./pages/HostPage.jsx'))
const HostLabelsPage = lazy(() => import('./pages/HostLabelsPage.jsx'))
const CheckinPage = lazy(() => import('./pages/CheckinPage.jsx'))
const ShelterPage = lazy(() => import('./pages/ShelterPage.jsx'))
const MyRunsPage = lazy(() => import('./pages/MyRunsPage.jsx'))
const NeedsPage = lazy(() => import('./pages/NeedsPage.jsx'))
const MatchesPage = lazy(() => import('./pages/MatchesPage.jsx'))
const PickupsPage = lazy(() => import('./pages/PickupsPage.jsx'))

const AuthHeader = ({ sessionNotice }) => (
  <header className="auth-brand">
    <span className="auth-brand__mark" aria-hidden="true">BR</span>
    <h1>Blanket Run</h1>
    <p>Warm layers reach the people who need them, without the guesswork.</p>
    {sessionNotice && <p className="auth-brand__notice" role="status">{sessionNotice}</p>}
  </header>
)

function RequireRole({ roles }) {
  const context = useOutletContext()
  return context.hasRole(roles) ? <Outlet context={context} /> : <Navigate to="/" replace />
}

function AppRoutes({ user, signOut, onAuthenticated }) {
  useEffect(() => {
    onAuthenticated?.()
  }, [onAuthenticated])

  return (
    <BrowserRouter>
      <Suspense fallback={<main className="app-loading"><Skeleton lines={4} label="Loading page" /></main>}>
        <Routes>
          <Route element={<AppShell user={user} signOut={signOut} />}>
            <Route index element={<OverviewPage />} />
            <Route element={<RequireRole roles={['volunteers', 'hosts', 'admins']} />}>
              <Route path="pickups" element={<PickupsPage />} />
              <Route path="bundles" element={<Navigate to="/pickups" replace />} />
            </Route>
            <Route element={<RequireRole roles={['volunteers', 'shelters', 'hosts', 'admins']} />}>
              <Route path="needs" element={<NeedsPage />} />
              <Route path="requests" element={<Navigate to="/needs" replace />} />
            </Route>
            <Route element={<RequireRole roles={['hosts', 'admins']} />}>
              <Route path="locations" element={<LocationsPage />} />
              <Route path="host" element={<HostPage />} />
              <Route path="host/labels" element={<HostLabelsPage />} />
            </Route>
            <Route element={<RequireRole roles={['shelters', 'admins']} />}>
              <Route path="shelter" element={<ShelterPage />} />
            </Route>
            <Route element={<RequireRole roles={['volunteers', 'admins']} />}>
              <Route path="matches" element={<MatchesPage />} />
              <Route path="checkin" element={<CheckinPage />} />
            </Route>
            <Route element={<RequireRole roles={['volunteers', 'shelters', 'admins']} />}>
              <Route path="deliveries" element={<MyRunsPage />} />
            </Route>
            <Route element={<RequireRole roles={['volunteers', 'hosts', 'shelters', 'admins']} />}>
              <Route path="feed" element={<ActivityPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

function getMockUser() {
  const requestedRole = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('mockRole')
    : null
  const supportedRoles = ['volunteers', 'hosts', 'shelters', 'admins']
  if (!supportedRoles.includes(requestedRole)) return mockIdentity

  return {
    ...mockIdentity,
    role: requestedRole,
    groups: [requestedRole],
    locationId: requestedRole === 'hosts'
      ? 'point-central'
      : requestedRole === 'shelters'
        ? 'shelter-north'
        : null,
  }
}

function ConfigurationNotice() {
  return (
    <main className="configuration-notice">
      <div className="auth-brand">
        <span className="auth-brand__mark" aria-hidden="true">BR</span>
        <h1>Blanket Run</h1>
        <p>Warm layers reach the people who need them, without the guesswork.</p>
      </div>
      <div role="alert">
        <h2>Finish Cognito configuration</h2>
        <p>{authConfigurationError}</p>
        <p>Copy <code>frontend/.env.example</code> to <code>frontend/.env.local</code>, then restart Vite.</p>
      </div>
    </main>
  )
}

export default function App() {
  const [sessionNotice, setSessionNotice] = useState(null)
  const clearSessionNotice = useCallback(() => setSessionNotice(null), [])

  useEffect(() => {
    const handleSessionExpired = () => {
      setSessionNotice('Your session expired. Please sign in again.')
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
  }, [])

  if (!isMockMode && authConfigurationError) return <ConfigurationNotice />
  if (isMockMode) return <AppRoutes user={getMockUser()} />

  return (
    <Suspense fallback={<main className="app-loading"><Skeleton lines={4} label="Loading sign-in" /></main>}>
      <Authenticator components={{ Header: () => <AuthHeader sessionNotice={sessionNotice} /> }}>
        {({ user, signOut }) => (
          <AppRoutes user={user} signOut={signOut} onAuthenticated={clearSessionNotice} />
        )}
      </Authenticator>
    </Suspense>
  )
}
