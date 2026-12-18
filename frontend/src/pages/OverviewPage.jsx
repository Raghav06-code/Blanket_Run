import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { getBundles, getDeliveries, getLocations, getRequests, mockControls } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import { isMockMode } from '../auth/amplifyConfig.js'
import usePolling from '../hooks/usePolling.js'

const showMockControls = import.meta.env.DEV && isMockMode

function useOverviewData(isAdmin) {
  return usePolling(async () => {
    const [locations, bundles, requests, deliveries] = await Promise.all([
      getLocations(),
      getBundles(),
      getRequests(),
      isAdmin ? getDeliveries() : Promise.resolve([]),
    ])
    return { locations, bundles, requests, deliveries }
  })
}

function Metric({ label, value, detail }) {
  return (
    <article className="overview-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <span className="overview-metric__detail">{detail}</span>
    </article>
  )
}

export default function OverviewPage() {
  const { onToast, hasRole } = useOutletContext()
  const isAdmin = hasRole(['admins'])
  const { data, error, loading, refresh } = useOverviewData(isAdmin)
  const [busyAction, setBusyAction] = useState(null)

  async function simulateClaim() {
    setBusyAction('claim')
    try {
      const { bundleId } = await mockControls.simulateOtherVolunteerClaim()
      onToast({
        tone: 'info',
        message: `Conflict armed for ${bundleId}. The next claim for this bundle will return 409.`,
      })
    } catch (simulationError) {
      onToast({ tone: 'error', message: simulationError.message })
    } finally {
      setBusyAction(null)
    }
  }

  async function simulateRequestChange() {
    setBusyAction('request')
    try {
      const { deliveries } = await mockControls.simulateShelterChange()
      const flagged = deliveries[0]
      onToast({
        tone: flagged ? 'warning' : 'info',
        message: flagged
          ? `Shelter instructions changed. En-route delivery ${flagged.deliveryId} is flagged for review.`
          : 'Shelter instructions changed; no active delivery needed review.',
      })
    } catch (simulationError) {
      onToast({ tone: 'error', message: simulationError.message })
    } finally {
      setBusyAction(null)
    }
  }

  const availableBundles = data?.bundles.filter((bundle) => bundle.status === 'AVAILABLE').length ?? 0
  const openRequests = data?.requests.filter((request) => request.status === 'OPEN').length ?? 0
  const collectionPoints = data?.locations.filter((location) => location.type === 'COLLECTION_POINT').length ?? 0
  const activeDeliveryCount = data?.deliveries.filter(
    (delivery) => ['CLAIMED', 'PICKED_UP'].includes(delivery.status),
  ).length ?? 0
  const flaggedDeliveries = data?.deliveries.filter((delivery) => delivery.needsReview) ?? []
  const quickLinks = [
    { to: '/pickups', label: 'Find supplies', description: 'Browse bundles and collection points.', roles: ['volunteers', 'hosts', 'admins'] },
    { to: '/needs', label: 'View shelter needs', description: 'See open requests and their progress.', roles: ['volunteers', 'hosts', 'shelters', 'admins'] },
    { to: '/matches', label: 'Explore matches', description: 'Find a bundle that fits a shelter request.', roles: ['volunteers', 'admins'] },
    { to: '/feed', label: 'Recent activity', description: 'Follow changes across the network.', roles: ['volunteers', 'hosts', 'shelters', 'admins'] },
  ].filter((link) => hasRole(link.roles))

  return (
    <section className="page overview-page">
      <div className="page__heading">
        <p className="eyebrow">Winter essentials, delivered together</p>
        <h1>Overview</h1>
        <p className="page__intro">A shared ledger connecting collection points, shelters, and volunteers.</p>
      </div>

      <section className="overview-section" aria-labelledby="network-status-title" aria-busy={loading && !data}>
        <div className="desk-section__heading">
          <div>
            <p className="eyebrow">Live network</p>
            <h2 id="network-status-title">Today’s ledger</h2>
          </div>
          {data && <span className="desk-section__subheading">Refreshes automatically</span>}
        </div>

        {loading && !data ? (
          <div className="overview-metrics-skeleton">
            <Skeleton lines={4} label="Loading live network totals" />
          </div>
        ) : error && !data ? (
          <EmptyState
            title="The ledger couldn’t load"
            action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}
          >
            {error.message}
          </EmptyState>
        ) : (
          <>
            {error && (
              <div className="form-message form-message--error" role="status">
                Couldn’t refresh the ledger: {error.message}
                <button className="button button--quiet" type="button" onClick={() => void refresh()}>Retry</button>
              </div>
            )}
            <div className="overview-metrics" role="group" aria-label="Current network totals">
              <Metric label="Collection points" value={collectionPoints} detail="ready to help" />
              <Metric label="Available bundles" value={availableBundles} detail="ready for pickup" />
              <Metric label="Open needs" value={openRequests} detail="at local shelters" />
            </div>
            {availableBundles === 0 && openRequests === 0 && (
              <EmptyState title="No open handoffs right now">
                New bundles and shelter requests will appear here as soon as they are posted.
              </EmptyState>
            )}
          </>
        )}
      </section>

      {isAdmin && (
        <section className="overview-section" aria-labelledby="admin-summary-title">
          <div className="desk-section__heading">
            <div>
              <p className="eyebrow">Admin overview</p>
              <h2 id="admin-summary-title">Network summary</h2>
            </div>
            {data && <span className="desk-section__subheading">Refreshes automatically</span>}
          </div>

          {loading && !data ? (
            <div className="overview-metrics-skeleton">
              <Skeleton lines={5} label="Loading administrator summary" />
            </div>
          ) : error && !data ? (
            <EmptyState
              title="Administrator summary couldn’t load"
              action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}
            >
              {error.message}
            </EmptyState>
          ) : (
            <>
              <div className="overview-metrics overview-metrics--admin" role="group" aria-label="Administrator network totals">
                <Metric label="Locations" value={data?.locations.length ?? 0} detail="collection points and shelters" />
                <Metric label="Available bundles" value={availableBundles} detail="ready for pickup" />
                <Metric label="Open requests" value={openRequests} detail="at local shelters" />
                <Metric label="Active deliveries" value={activeDeliveryCount} detail="claimed or picked up" />
                <Metric
                  label="Flagged deliveries"
                  value={flaggedDeliveries.length}
                  detail={flaggedDeliveries.length
                    ? <Link to="/deliveries?review=flagged">Review flagged deliveries</Link>
                    : 'No deliveries need review'}
                />
              </div>
            </>
          )}
        </section>
      )}

      <section className="overview-section" aria-labelledby="quick-links-title">
        <div className="desk-section__heading">
          <div>
            <p className="eyebrow">Get started</p>
            <h2 id="quick-links-title">Choose your next step</h2>
          </div>
        </div>
        <div className="overview-links">
          {quickLinks.map((link) => (
            <Link className="overview-link" key={link.to} to={link.to}>
              <strong>{link.label}</strong>
              <span>{link.description}</span>
            </Link>
          ))}
        </div>
      </section>

      {showMockControls && (
        <section className="demo-panel" aria-labelledby="demo-panel-title">
          <div>
            <p className="eyebrow">Local demonstration</p>
            <h2 id="demo-panel-title">Test the two tricky handoffs</h2>
            <p>These controls mutate only the in-memory mock ledger and reset when the page is reloaded.</p>
          </div>
          <div className="demo-panel__actions">
            <button
              className="button button--primary"
              type="button"
              disabled={busyAction !== null}
              aria-busy={busyAction === 'claim'}
              onClick={simulateClaim}
            >
              {busyAction === 'claim' ? 'Simulating claim…' : 'Simulate other volunteer claiming'}
            </button>
            <button
              className="button button--secondary"
              type="button"
              disabled={busyAction !== null}
              aria-busy={busyAction === 'request'}
              onClick={simulateRequestChange}
            >
              {busyAction === 'request' ? 'Simulating request change…' : 'Simulate shelter change'}
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
