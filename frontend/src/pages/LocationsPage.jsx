import { getLocations } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import usePolling from '../hooks/usePolling.js'
import './host-shelter-feed.css'

function useLocationData() {
  return usePolling(async () => getLocations())
}

function getContactLink(contact) {
  const value = contact.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`
  const phone = value.replace(/[^\d+]/g, '')
  return /^\+?\d{7,15}$/.test(phone) ? `tel:${phone}` : null
}

export default function LocationsPage() {
  const { data: locations, error, loading, refresh } = useLocationData()

  return (
    <section className="page locations-page">
      <div className="page__heading">
        <p className="eyebrow">Across the network</p>
        <h1>Locations</h1>
        <p className="page__intro">Collection points and shelters currently connected to Blanket Run.</p>
      </div>

      {error && locations && (
        <div className="form-message form-message--error" role="status">
          Couldn’t refresh locations: {error.message}
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {loading && !locations ? (
        <div className="location-skeleton">
          <Skeleton lines={8} label="Loading network locations" />
        </div>
      ) : error && !locations ? (
        <EmptyState
          title="Locations couldn’t load"
          action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}
        >
          {error.message}
        </EmptyState>
      ) : !locations?.length ? (
        <EmptyState title="No locations yet">
          Collection points and shelters will appear here when they join the network.
        </EmptyState>
      ) : (
        <div className="location-list">
          {locations.map((location) => {
            const contactLink = location.contact ? getContactLink(location.contact) : null
            return (
              <article className="location-card" key={location.locationId}>
                <div className="location-card__heading">
                  <h2>{location.name}</h2>
                  <span className="location-type">
                    {location.type === 'COLLECTION_POINT' ? 'Collection point' : 'Shelter'}
                  </span>
                </div>
                <p>{location.area}</p>
                {location.contact && (contactLink
                  ? <a href={contactLink}>{location.contact}</a>
                  : <p className="location-card__contact">{location.contact}</p>)}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
