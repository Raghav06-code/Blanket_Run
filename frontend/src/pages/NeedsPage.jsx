import { useMemo } from 'react'
import { getLocations, getRequests } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import UrgencyBadge from '../components/UrgencyBadge.jsx'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import './pickups-needs.css'

function useNeedsData() {
  return usePolling(async () => {
    const [locations, requests] = await Promise.all([getLocations(), getRequests()])
    return { locations, requests }
  })
}

function LiveIndicator({ lastUpdated, error }) {
  return (
    <span
      className={`live-indicator${error ? ' live-indicator--error' : ''}`}
      title={error ? `Connection issue: ${error.message}` : lastUpdated ? `Last refreshed ${new Date(lastUpdated).toLocaleTimeString()}` : 'Connecting'}
      aria-label={error ? 'Live updates delayed' : 'Live updates active'}
    >
      <span className="live-indicator__dot" aria-hidden="true" />
      {error ? 'Delayed' : 'Live'}
    </span>
  )
}

function RequestProgress({ request, reserved }) {
  const total = request.qtyNeeded
  const deliveredPercent = total > 0 ? (request.qtyDelivered / total) * 100 : 0
  const reservedPercent = total > 0 ? (reserved / total) * 100 : 0
  const openPercent = total > 0 ? (request.qtyOpen / total) * 100 : 0

  return (
    <div className="request-progress" aria-label={`${request.qtyDelivered} delivered, ${reserved} reserved, ${request.qtyOpen} still open`}>
      <div
        className="request-progress__bar"
        role="img"
        aria-label={`${request.qtyDelivered} delivered, ${reserved} reserved, ${request.qtyOpen} still open of ${total}`}
      >
        <span className="request-progress__segment request-progress__segment--delivered" style={{ width: `${deliveredPercent}%` }} />
        <span className="request-progress__segment request-progress__segment--reserved" style={{ width: `${reservedPercent}%` }} />
        <span className="request-progress__segment request-progress__segment--open" style={{ width: `${openPercent}%` }} />
      </div>
      <div className="request-progress__legend">
        <span><i className="request-progress__key request-progress__key--delivered" aria-hidden="true" />{request.qtyDelivered} delivered</span>
        <span><i className="request-progress__key request-progress__key--reserved" aria-hidden="true" />{reserved} reserved</span>
        <span><i className="request-progress__key request-progress__key--open" aria-hidden="true" />{request.qtyOpen} open</span>
      </div>
    </div>
  )
}

function NeedCard({ request, shelter }) {
  const reserved = Math.max(0, request.qtyNeeded - request.qtyDelivered - request.qtyOpen)
  const updatedAt = request.updatedAt ?? request.createdAt

  return (
    <article className="need-card">
      <div className="need-card__heading">
        <div>
          <p className="need-card__shelter">{shelter?.name ?? 'Shelter'}</p>
          <h2>{request.qtyNeeded} {request.itemType.toLowerCase()}{request.qtyNeeded === 1 ? '' : 's'}</h2>
          {shelter?.area && <p className="need-card__area">{shelter.area}</p>}
        </div>
        <UrgencyBadge urgency={request.urgency} />
      </div>
      <div className="need-card__meta">
        <StatusChip status={request.status} />
        <time dateTime={new Date(updatedAt).toISOString()}>{relativeTime(updatedAt)}</time>
      </div>
      <RequestProgress request={request} reserved={reserved} />
      {request.note && <p className="need-card__note">{request.note}</p>}
    </article>
  )
}

export default function NeedsPage() {
  const { data, error, loading, lastUpdated, refresh } = useNeedsData()
  const requests = useMemo(
    () => [...(data?.requests ?? [])].sort((left, right) => (
      right.urgency - left.urgency
      || (left.createdAt ?? 0) - (right.createdAt ?? 0)
    )),
    [data?.requests],
  )
  const shelters = data?.locations ?? []
  const openRequests = requests.filter((request) => request.status === 'OPEN')

  return (
    <section className="page needs-page">
      <div className="page__heading">
        <div className="page-heading-row">
          <div>
            <p className="eyebrow">Where help is needed</p>
            <h1>Needs</h1>
            <p className="page__intro">Shelter requests, with deliveries and reservations in view.</p>
          </div>
          <LiveIndicator lastUpdated={lastUpdated} error={error} />
        </div>
      </div>

      {error && data && (
        <div className="refresh-message" role="status">
          <span>Couldn’t refresh the ledger: {error.message}</span>
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {loading && !data ? (
        <div className="needs-list">
          {[0, 1, 2].map((item) => (
            <div className="need-skeleton" key={item} aria-label="Loading request">
              <Skeleton lines={4} label="Loading shelter need" />
            </div>
          ))}
        </div>
      ) : error && !data ? (
        <EmptyState title="Needs couldn’t load" action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}>
          {error.message}
        </EmptyState>
      ) : !openRequests.length ? (
        <EmptyState title="No open needs right now">
          New shelter requests will show up here as soon as they are posted.
        </EmptyState>
      ) : (
        <div className="needs-list">
          {openRequests.map((request) => (
            <NeedCard
              key={request.requestId}
              request={request}
              shelter={shelters.find((location) => location.locationId === request.shelterId)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
