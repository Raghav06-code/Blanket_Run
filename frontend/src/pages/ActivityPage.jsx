import { useMemo } from 'react'
import { getFeed } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import './host-shelter-feed.css'

function useActivityData() {
  return usePolling(async () => getFeed())
}

function formatEventType(type) {
  return String(type ?? 'UPDATE')
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export default function ActivityPage() {
  const { data, error, loading, refresh } = useActivityData()
  const events = useMemo(
    () => [...(data ?? [])].sort((left, right) => right.ts - left.ts),
    [data],
  )

  return (
    <section className="page activity-page">
      <div className="page__heading">
        <p className="eyebrow">Across the network</p>
        <h1>Activity</h1>
        <p className="page__intro">A shared, live record of bundles, shelter needs, and handoffs.</p>
      </div>

      {error && data && (
        <div className="form-message form-message--error" role="status">
          Couldn’t refresh activity: {error.message}
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {loading && !data ? (
        <div className="desk-card"><Skeleton lines={8} label="Loading activity feed" /></div>
      ) : error && !data ? (
        <EmptyState title="Activity couldn’t load" action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}>
          {error.message}
        </EmptyState>
      ) : !events.length ? (
        <EmptyState title="No activity yet">
          Updates will appear here as collection points, shelters, and volunteers use the ledger.
        </EmptyState>
      ) : (
        <ol className="activity-feed">
          {events.map((event) => (
            <li className="activity-entry" key={`${event.feed}-${event.ts}-${event.type}`}>
              <span className="activity-entry__marker" aria-hidden="true" />
              <article>
                <div className="activity-entry__heading">
                  <h2>{formatEventType(event.type)}</h2>
                  <time dateTime={new Date(event.ts).toISOString()}>{relativeTime(event.ts)}</time>
                </div>
                <p>{event.message}</p>
                <span className="activity-entry__actor">{event.actor || 'Blanket Run'}</span>
              </article>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
