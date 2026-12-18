import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { isMockMode } from '../auth/amplifyConfig.js'
import { useRole } from '../auth/useRole.js'
import Skeleton from '../components/Skeleton.jsx'
import Sheet from '../components/Sheet.jsx'
import Toast from '../components/Toast.jsx'

const navigation = [
  { to: '/', label: 'Overview', roles: ['volunteers', 'hosts', 'shelters', 'admins'] },
  { to: '/locations', label: 'Locations', roles: ['hosts', 'admins'] },
  { to: '/pickups', label: 'Pickups', roles: ['volunteers', 'hosts', 'admins'] },
  { to: '/host', label: 'Host', roles: ['hosts', 'admins'] },
  { to: '/needs', label: 'Needs', roles: ['volunteers', 'shelters', 'hosts', 'admins'] },
  { to: '/shelter', label: 'Shelter', roles: ['shelters', 'admins'] },
  { to: '/matches', label: 'Matches', roles: ['volunteers', 'admins'] },
  { to: '/deliveries', label: 'My Runs', roles: ['volunteers', 'shelters', 'admins'] },
  { to: '/feed', label: 'Activity', roles: ['volunteers', 'hosts', 'shelters', 'admins'] },
]

const initials = {
  Overview: 'OV',
  Locations: 'LO',
  Pickups: 'PU',
  Host: 'HO',
  Needs: 'NE',
  Shelter: 'SH',
  Matches: 'MA',
  'My Runs': 'RUN',
  'Network deliveries': 'RUN',
  Activity: 'AC',
}

function Navigation({ roles }) {
  const items = navigation
    .filter((item) => item.roles.some((role) => roles.includes(role)))
    .map((item) => item.to === '/deliveries' && roles.includes('admins')
      ? { ...item, label: 'Network deliveries' }
      : item)

  return (
    <nav className="app-navigation" aria-label="Main navigation">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) => `app-navigation__link${isActive ? ' is-active' : ''}`}
        >
          <span className="app-navigation__icon" aria-hidden="true">{initials[item.label]}</span>
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export default function AppShell({ user, signOut }) {
  const { roles, primaryRole, locationId, isLoading, error, hasRole } = useRole(user, isMockMode)
  const [toast, setToast] = useState(null)
  const [stockInfoOpen, setStockInfoOpen] = useState(false)
  const [dismissedRole, setDismissedRole] = useState(null)
  const hintVisible = Boolean(
    primaryRole
    && dismissedRole !== primaryRole
    && window.localStorage.getItem(`blanket-run:first-run-hint:${primaryRole}`) !== 'dismissed',
  )
  const notify = useCallback((nextToast) => {
    setToast({ ...nextToast, id: Date.now() })
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timeout = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timeout)
  }, [toast])

  if (isLoading) {
    return <main className="app-loading"><Skeleton lines={4} label="Loading your role" /></main>
  }

  if (error) {
    return (
      <main className="app-loading" role="alert">
        <h1>We could not load your role</h1>
        <p>{error.message}</p>
        <p>Refresh the page or sign in again to retry.</p>
      </main>
    )
  }

  const roleHints = {
    volunteers: 'Start with Matches to find a nearby bundle that fits a shelter need, then track the handoff in My Runs.',
    hosts: 'Add each bundle when it is ready so volunteers can claim the right quantity from your collection point.',
    shelters: 'Post the quantity and urgency you need; edit requests when plans change so volunteers can respond safely.',
    admins: 'Use Activity to follow changes across collection points, shelters, and volunteer handoffs.',
  }

  function dismissRoleHint() {
    window.localStorage.setItem(`blanket-run:first-run-hint:${primaryRole}`, 'dismissed')
    setDismissedRole(primaryRole)
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="topbar">
        <Link className="brand-lockup" to="/" aria-label="Blanket Run home">
          <span className="brand-lockup__mark" aria-hidden="true">BR</span>
          <span>Blanket Run</span>
        </Link>
        <div className="topbar__account">
          <button
            type="button"
            className="stock-info-trigger"
            aria-label="How Blanket Run keeps stock accurate"
            title="How Blanket Run keeps stock accurate"
            onClick={() => setStockInfoOpen(true)}
          >
            <span aria-hidden="true">i</span>
          </button>
          <span className="role-label">{primaryRole}</span>
          {signOut && <button className="button button--quiet" type="button" onClick={signOut}>Sign out</button>}
        </div>
      </header>

      {hintVisible && roleHints[primaryRole] && (
        <aside className="role-hint" aria-label={`${primaryRole} first-run tip`}>
          <span className="role-hint__label">A quick tip for {primaryRole}</span>
          <p>{roleHints[primaryRole]}</p>
          <button type="button" className="button button--quiet" onClick={dismissRoleHint}>Got it</button>
        </aside>
      )}

      <div className="app-shell__body">
        <aside className="app-shell__sidebar">
          <Navigation roles={roles} />
        </aside>
        <main className="app-content" id="main-content" tabIndex="-1">
          <Outlet context={{ hasRole, locationId, onToast: notify }} />
        </main>
      </div>

      <Toast key={toast?.id} message={toast?.message} tone={toast?.tone} onDismiss={() => setToast(null)} />
      <Sheet open={stockInfoOpen} title="How Blanket Run keeps stock accurate" onClose={() => setStockInfoOpen(false)}>
        <p className="stock-info-copy">
          A bundle claim is committed atomically against both its availability and the shelter request’s open quantity, so only one volunteer can reserve it and stock never gets promised twice. Request edits include an expected version; if someone else changes the request first, the stale update is rejected and the latest version is reloaded instead of overwriting newer information.
        </p>
      </Sheet>
    </div>
  )
}
