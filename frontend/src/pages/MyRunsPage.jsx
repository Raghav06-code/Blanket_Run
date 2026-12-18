import { useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import {
  ApiError,
  cancelDelivery,
  deliverDelivery,
  getDeliveries,
  getBundles,
  getLocations,
  getMyDeliveries,
  getRequests,
  pickupDelivery,
  redirectDelivery,
} from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Sheet from '../components/Sheet.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import UrgencyBadge from '../components/UrgencyBadge.jsx'
import useClock from '../hooks/useClock.js'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import { getRedirectOptions } from '../utils/redirectOptions.js'
import { formatDistance } from './matchRanking.js'
import './my-runs.css'

const activeStatuses = new Set(['CLAIMED', 'PICKED_UP'])
const stepStatuses = ['CLAIMED', 'PICKED_UP', 'DELIVERED']

function useRunsData(isAdmin) {
  return usePolling(async () => {
    const [deliveries, bundles, requests, locations] = await Promise.all([
      isAdmin ? getDeliveries() : getMyDeliveries(),
      getBundles(),
      getRequests(),
      getLocations(),
    ])
    return { deliveries, bundles, requests, locations }
  })
}

function formatCountdown(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  if (hours) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

function ClaimCountdown({ expiresAt }) {
  const now = useClock()

  if (!Number.isFinite(expiresAt)) {
    return <p className="run-countdown">Claim expiry unavailable</p>
  }

  const remaining = expiresAt - now
  return (
    <p className={`run-countdown${remaining <= 60_000 ? ' run-countdown--urgent' : ''}`}>
      {remaining > 0 ? 'Claim expires in ' : 'Claim expiry reached · '}
      <time dateTime={new Date(expiresAt).toISOString()}>{formatCountdown(remaining)}</time>
    </p>
  )
}

function RunStepper({ status }) {
  const activeIndex = stepStatuses.indexOf(status)
  const terminal = ['CANCELLED', 'EXPIRED'].includes(status)

  return (
    <div className="run-stepper" role="group" aria-label={`Run progress: ${status.replaceAll('_', ' ').toLowerCase()}`}>
      <ol>
        {stepStatuses.map((step, index) => {
          const completed = status === 'DELIVERED' || (activeIndex >= 0 && index < activeIndex)
          const current = activeIndex === index
          const cancelledClaim = terminal && index === 0
          return (
            <li
              key={step}
              className={[
                'run-stepper__step',
                completed || cancelledClaim ? 'is-complete' : '',
                current ? 'is-current' : '',
              ].filter(Boolean).join(' ')}
              aria-current={current ? 'step' : undefined}
            >
              <span className="run-stepper__marker" aria-hidden="true">{completed || cancelledClaim ? '✓' : index + 1}</span>
              <span>{step.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function RedirectOptions({ options, working, onRedirect }) {
  if (!options.length) {
    return (
      <p className="redirect-empty">
        No other open requests can take this quantity right now. You can return the bundle instead.
      </p>
    )
  }

  return (
    <ul className="redirect-options">
      {options.map(({ request, shelter, distanceKm }) => (
        <li key={request.requestId} className="redirect-option">
          <div className="redirect-option__details">
            <div className="redirect-option__heading">
              <h3>{shelter.name}</h3>
              <UrgencyBadge urgency={request.urgency} />
            </div>
            <p>{shelter.area} · {request.qtyOpen} open {request.itemType.toLowerCase()}{request.qtyOpen === 1 ? '' : 's'}</p>
            <p>{formatDistance(distanceKm)} from collection point</p>
            {request.note && <p className="redirect-option__note">{request.note}</p>}
          </div>
          <button
            type="button"
            className="button button--primary"
            disabled={working}
            onClick={() => onRedirect(request, shelter)}
          >
            {working ? 'Redirecting…' : 'Redirect here'}
          </button>
        </li>
      ))}
    </ul>
  )
}

function RunCard({
  run,
  bundle,
  request,
  pickupPoint,
  destination,
  working,
  onAction,
  onOpenRedirect,
  onReturn,
  workingAction,
  readOnly = false,
}) {
  const needsReview = run.needsReview && activeStatuses.has(run.status)
  const canRelease = run.status === 'CLAIMED'
  const canPickup = run.status === 'CLAIMED'
  const canDeliver = run.status === 'PICKED_UP'
  const quantity = bundle?.quantity ?? run.qty
  const itemName = bundle?.itemType
    ? `${bundle.itemType.toLowerCase()}${quantity === 1 ? '' : 's'}`
    : `${quantity === 1 ? 'item' : 'items'}`

  return (
    <article
      className={`run-card${needsReview ? ' run-card--review' : ''}`}
      aria-label={`Run ${run.deliveryId.slice(-8)}`}
    >
      {needsReview && (
        <section className="review-banner" aria-labelledby={`review-${run.deliveryId}`}>
          <div className="review-banner__topline">
            <span className="review-banner__icon" aria-hidden="true">!</span>
            <div>
              <p className="review-banner__eyebrow">Action needed · shelter updated this request</p>
              <h2 id={`review-${run.deliveryId}`}>Review before continuing</h2>
            </div>
          </div>
          <p className="review-banner__reason">{run.reviewReason || 'The shelter changed this request after you claimed it.'}</p>
          {readOnly ? (
            <p className="review-banner__reason">The delivery owner must complete the review action.</p>
          ) : (
            <div className="review-banner__actions">
              <button type="button" className="button review-banner__redirect" disabled={working} onClick={onOpenRedirect}>
                Redirect
              </button>
              <button
                type="button"
                className="button review-banner__return"
                disabled={working}
                aria-busy={workingAction === 'return'}
                onClick={onReturn}
              >
                {workingAction === 'return' ? 'Returning…' : 'Return bundle'}
              </button>
            </div>
          )}
        </section>
      )}

      <div className="run-card__heading">
        <div>
          <p className="run-card__eyebrow">Run · {run.deliveryId.slice(-8)}</p>
          <h2>{quantity} {itemName}</h2>
        </div>
        <StatusChip status={run.status} />
      </div>

      <div className="run-route">
        <div className="run-route__location">
          <span>Pick up from</span>
          <strong>{pickupPoint?.name ?? 'Collection point'}</strong>
          {pickupPoint?.area && <p>{pickupPoint.area}</p>}
        </div>
        <span className="run-route__arrow" aria-hidden="true">→</span>
        <div className="run-route__location">
          <span>Deliver to</span>
          <strong>{destination?.name ?? 'Shelter'}</strong>
          {destination?.area && <p>{destination.area}</p>}
        </div>
      </div>

      <RunStepper status={run.status} />

      {run.status === 'CLAIMED' && <ClaimCountdown expiresAt={run.claimExpiresAt} />}

      {request?.note && run.status !== 'CANCELLED' && (
        <p className="run-card__request-note"><strong>Shelter note</strong>{request.note}</p>
      )}

      {!readOnly && (canPickup || (!needsReview && (canDeliver || canRelease))) && (
        <div className="run-card__actions">
          {canPickup && (
            <>
              <Link className="button button--secondary" to="/checkin">
                Scan to pick up
              </Link>
              {!needsReview && (
                <button className="button button--primary" type="button" disabled={working} aria-busy={workingAction === 'pickup'} onClick={() => onAction('pickup')}>
                  {workingAction === 'pickup' ? 'Confirming pickup…' : 'Mark picked up'}
                </button>
              )}
            </>
          )}
          {!needsReview && canDeliver && (
            <button className="button button--primary" type="button" disabled={working} aria-busy={workingAction === 'deliver'} onClick={() => onAction('deliver')}>
              {workingAction === 'deliver' ? 'Confirming delivery…' : 'Mark delivered'}
            </button>
          )}
          {!needsReview && canRelease && (
            <button className="button button--secondary" type="button" disabled={working} aria-busy={workingAction === 'return'} onClick={onReturn}>
              {workingAction === 'return' ? 'Releasing…' : 'Release'}
            </button>
          )}
        </div>
      )}

      {run.status === 'DELIVERED' && run.updatedAt && (
        <p className="run-card__updated">Completed {relativeTime(run.updatedAt).replace('Updated ', '')}</p>
      )}
    </article>
  )
}

export default function MyRunsPage() {
  const { hasRole, onToast } = useOutletContext()
  const isAdmin = hasRole(['admins'])
  const { data, error, loading, refresh } = useRunsData(isAdmin)
  const [searchParams] = useSearchParams()
  const reviewOnly = isAdmin && searchParams.get('review') === 'flagged'
  const [workingDelivery, setWorkingDelivery] = useState(null)
  const [redirectRun, setRedirectRun] = useState(null)
  const [inlineError, setInlineError] = useState(null)

  const runs = useMemo(() => {
    if (!data) return []
    const bundlesById = new Map(data.bundles.map((bundle) => [bundle.bundleId, bundle]))
    const requestsById = new Map(data.requests.map((request) => [request.requestId, request]))
    const locationsById = new Map(data.locations.map((location) => [location.locationId, location]))

    return [...data.deliveries]
      .sort((left, right) => right.createdAt - left.createdAt)
      .map((delivery) => {
        const bundle = bundlesById.get(delivery.bundleId)
        const request = requestsById.get(delivery.requestId)
        return {
          delivery,
          bundle,
          request,
          pickupPoint: bundle ? locationsById.get(bundle.collectionPointId) : null,
          destination: request ? locationsById.get(request.shelterId) : null,
        }
      })
  }, [data])
  const visibleRuns = reviewOnly
    ? runs.filter(({ delivery }) => delivery.needsReview)
    : runs

  const redirectOptions = useMemo(() => {
    if (!redirectRun || !data) return []
    return getRedirectOptions({
      requests: data.requests,
      locations: data.locations,
      currentRequestId: redirectRun.request.requestId,
      itemType: redirectRun.bundle.itemType,
      quantity: redirectRun.delivery.qty,
      collectionPoint: redirectRun.pickupPoint,
    })
  }, [data, redirectRun])

  async function runAction(delivery, action, nextRequest, shelter) {
    setWorkingDelivery({ deliveryId: delivery.deliveryId, action })
    setInlineError(null)
    try {
      if (action === 'pickup') await pickupDelivery(delivery.deliveryId)
      if (action === 'deliver') await deliverDelivery(delivery.deliveryId)
      if (action === 'return') await cancelDelivery(delivery.deliveryId)
      if (action === 'redirect') {
        await redirectDelivery(delivery.deliveryId, { newRequestId: nextRequest.requestId })
      }

      await refresh()
      if (action === 'return') {
        setRedirectRun(null)
        onToast({
          tone: 'success',
          message: delivery.status === 'CLAIMED'
            ? 'Run released. The bundle is available for another volunteer.'
            : 'Bundle returned. The shelter request is open for another volunteer.',
        })
      } else if (action === 'redirect') {
        setRedirectRun(null)
        onToast({ tone: 'success', message: `Run redirected to ${shelter.name}. The shelter request is updated.` })
      } else if (action === 'pickup') {
        onToast({ tone: 'success', message: 'Pickup confirmed. Your run is on the way.' })
      } else {
        onToast({ tone: 'success', message: 'Delivery confirmed. Thank you for completing this run.' })
      }
    } catch (actionError) {
      const message = actionError instanceof ApiError && actionError.message
        ? actionError.message
        : actionError instanceof ApiError
          ? 'That run could not be updated. Refresh and try again.'
          : 'We couldn’t reach the ledger. Check your connection and try again.'
      setInlineError(message)
      onToast({ tone: 'error', message })
    } finally {
      setWorkingDelivery(null)
    }
  }

  function openRedirect(run) {
    setRedirectRun(run)
  }

  return (
    <section className="page my-runs-page">
      <div className="page__heading">
        <p className="eyebrow">{isAdmin ? 'Network oversight' : 'Your handoffs'}</p>
        <h1>{isAdmin ? reviewOnly ? 'Flagged deliveries' : 'Network deliveries' : 'My Runs'}</h1>
        <p className="page__intro">
          {isAdmin
            ? reviewOnly
              ? 'Review deliveries flagged after a shelter changed its request.'
              : 'Monitor delivery progress across the network. Admin actions are read-only.'
            : 'Track each pickup, delivery, and any shelter updates that need your attention.'}
        </p>
        {isAdmin && reviewOnly && (
          <Link className="button button--quiet" to="/deliveries">View all network deliveries</Link>
        )}
      </div>

      {(error || inlineError) && (
        <div className="run-error" role="alert">
          <span>{inlineError || `Couldn’t refresh your runs: ${error.message}`}</span>
          <button type="button" className="button button--quiet" onClick={() => { setInlineError(null); void refresh() }}>
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="runs-list">
          {[0, 1, 2].map((item) => (
            <div className="run-skeleton" key={item} aria-label="Loading run">
              <Skeleton lines={6} label="Loading your runs" />
            </div>
          ))}
        </div>
      ) : error && !data ? (
        <EmptyState
          title="Your runs couldn’t load"
          action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}
        >
          {error.message}
        </EmptyState>
      ) : !visibleRuns.length ? (
        <EmptyState title={isAdmin
          ? reviewOnly ? 'No flagged deliveries to review' : 'No deliveries yet'
          : 'No runs yet'}
        >
          {isAdmin
            ? reviewOnly
              ? 'Deliveries requiring review will appear here.'
              : 'Deliveries will appear here as volunteers claim bundles.'
            : 'Claim a well-matched bundle and it will appear here with its pickup and delivery steps.'}
        </EmptyState>
      ) : (
        <div className="runs-list">
          {visibleRuns.map(({ delivery, bundle, request, pickupPoint, destination }) => (
            <RunCard
              key={delivery.deliveryId}
              run={delivery}
              bundle={bundle}
              request={request}
              pickupPoint={pickupPoint}
              destination={destination}
              working={workingDelivery !== null}
              workingAction={workingDelivery?.deliveryId === delivery.deliveryId ? workingDelivery.action : null}
              onAction={(action) => void runAction(delivery, action)}
              onOpenRedirect={() => openRedirect({ delivery, bundle, request, pickupPoint, destination })}
              onReturn={() => void runAction(delivery, 'return')}
              readOnly={isAdmin}
            />
          ))}
        </div>
      )}

      <Sheet
        open={Boolean(redirectRun)}
        title="Redirect this run"
        onClose={() => setRedirectRun(null)}
      >
        {redirectRun && (
          <div className="redirect-sheet-content">
            <p className="redirect-sheet__intro">
              Choose another open shelter request for these {redirectRun.delivery.qty} {redirectRun.bundle.itemType.toLowerCase()}s.
              Options are ranked by urgency, then distance from the collection point.
            </p>
            <RedirectOptions
              options={redirectOptions}
              working={workingDelivery !== null}
              onRedirect={(request, shelter) => void runAction(redirectRun.delivery, 'redirect', request, shelter)}
            />
          </div>
        )}
      </Sheet>

    </section>
  )
}
