import { useMemo, useState, useEffect } from 'react'
import L from 'leaflet'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import { getBundles, getLocations, getRequests } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import './pickups-needs.css'

delete L.Icon.Default.prototype._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIconRetina,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
})

const initialMapCenter = [13.0827, 80.2707]

function usePickupData() {
  return usePolling(async () => {
    const [locations, bundles, requests] = await Promise.all([
      getLocations(),
      getBundles(),
      getRequests(),
    ])
    return { locations, bundles, requests }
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

function MapSizeUpdater() {
  const map = useMap()

  useEffect(() => {
    map.invalidateSize()
  }, [map])
  return null
}

function FitMapToLocations({ locations }) {
  const map = useMap()
  const coordinates = useMemo(
    () => locations
      .filter((location) => Number.isFinite(location.lat) && Number.isFinite(location.lng))
      .map((location) => [location.lat, location.lng]),
    [locations],
  )

  useEffect(() => {
    if (coordinates.length) map.fitBounds(coordinates, { padding: [28, 28], maxZoom: 12 })
  }, [coordinates, map])

  return null
}

function LocationPopup({ location, bundles, requests }) {
  const available = bundles.filter(
    (bundle) => bundle.collectionPointId === location.locationId && bundle.status === 'AVAILABLE',
  )
  const openRequests = requests.filter(
    (request) => request.shelterId === location.locationId && request.status === 'OPEN',
  )

  return (
    <div className="map-popup">
      <strong>{location.name}</strong>
      <span className="map-popup__area">{location.area}</span>
      {location.type === 'COLLECTION_POINT' ? (
        <div className="map-popup__details">
          <strong>Available to pick up</strong>
          {available.length ? (
            <ul>
              {available.map((bundle) => (
                <li key={bundle.bundleId}>
                  {bundle.quantity} {bundle.itemType.toLowerCase()}{bundle.quantity === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
          ) : <p>No available bundles right now.</p>}
        </div>
      ) : (
        <div className="map-popup__details">
          <strong>Open needs</strong>
          {openRequests.length ? (
            <ul>
              {openRequests.map((request) => (
                <li key={request.requestId}>
                  {request.qtyOpen} {request.itemType.toLowerCase()}{request.qtyOpen === 1 ? '' : 's'}
                </li>
              ))}
            </ul>
          ) : <p>No open needs right now.</p>}
        </div>
      )}
    </div>
  )
}

function PickupMap({ locations, bundles, requests }) {
  const points = locations.filter((location) => Number.isFinite(location.lat) && Number.isFinite(location.lng))

  return (
    <div className="pickup-map" role="region" aria-label="Map of collection points and shelters">
      <MapContainer center={initialMapCenter} zoom={12} scrollWheelZoom={false}>
        <MapSizeUpdater />
        <FitMapToLocations locations={locations} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {points.map((location) => (
          location.type === 'COLLECTION_POINT' ? (
            <Marker key={location.locationId} position={[location.lat, location.lng]}>
              <Popup>
                <LocationPopup location={location} bundles={bundles} requests={requests} />
              </Popup>
            </Marker>
          ) : (
            <CircleMarker
              key={location.locationId}
              center={[location.lat, location.lng]}
              radius={10}
              pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#963f2a', fillOpacity: 1 }}
            >
              <Popup>
                <LocationPopup location={location} bundles={bundles} requests={requests} />
              </Popup>
            </CircleMarker>
          )
        ))}
      </MapContainer>
      <div className="map-legend" role="group" aria-label="Map marker key">
        <span><i className="map-legend__point" aria-hidden="true" /> Collection point</span>
        <span><i className="map-legend__shelter" aria-hidden="true" /> Shelter</span>
      </div>
    </div>
  )
}

function PickupList({ locations, bundles }) {
  const groupedBundles = useMemo(() => {
    const groups = new Map()
    for (const bundle of bundles) {
      if (!groups.has(bundle.collectionPointId)) groups.set(bundle.collectionPointId, [])
      groups.get(bundle.collectionPointId).push(bundle)
    }
    return [...groups.entries()]
      .map(([locationId, items]) => ({
        location: locations.find((location) => location.locationId === locationId),
        bundles: items.sort((left, right) => (right.updatedAt ?? right.createdAt ?? 0) - (left.updatedAt ?? left.createdAt ?? 0)),
      }))
      .filter((group) => group.location)
      .sort((left, right) => left.location.name.localeCompare(right.location.name))
  }, [bundles, locations])

  if (!groupedBundles.length) {
    return (
      <EmptyState title="No pickup bundles yet">
        When a collection point adds blankets or jackets, they will appear here.
      </EmptyState>
    )
  }

  return (
    <div className="pickup-groups">
      {groupedBundles.map(({ location, bundles: locationBundles }) => (
        <section className="pickup-group" key={location.locationId}>
          <div className="pickup-group__heading">
            <div>
              <h2>{location.name}</h2>
              <p>{location.area}</p>
            </div>
            <span className="pickup-group__count">{locationBundles.length} bundles</span>
          </div>
          <ul className="pickup-bundle-list">
            {locationBundles.map((bundle) => (
              <li className="pickup-bundle" key={bundle.bundleId}>
                <div className="pickup-bundle__main">
                  <strong>{bundle.quantity} {bundle.itemType.toLowerCase()}{bundle.quantity === 1 ? '' : 's'}</strong>
                  {bundle.note && <p>{bundle.note}</p>}
                </div>
                <div className="pickup-bundle__meta">
                  <StatusChip status={bundle.status} />
                  <time dateTime={new Date(bundle.updatedAt ?? bundle.createdAt).toISOString()}>
                    {relativeTime(bundle.updatedAt ?? bundle.createdAt)}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default function PickupsPage() {
  const { data, error, loading, lastUpdated, refresh } = usePickupData()
  const [view, setView] = useState('map')
  const locations = data?.locations ?? []
  const bundles = data?.bundles ?? []
  const requests = data?.requests ?? []

  return (
    <section className="page pickups-page">
      <div className="page__heading">
        <div className="page-heading-row">
          <div>
            <p className="eyebrow">On the ground</p>
            <h1>Pickups</h1>
            <p className="page__intro">Find winter essentials at nearby collection points.</p>
          </div>
          <LiveIndicator lastUpdated={lastUpdated} error={error} />
        </div>
      </div>

      <div className="view-toggle" role="group" aria-label="Choose pickups view">
        <button
          type="button"
          className={view === 'map' ? 'is-selected' : ''}
          aria-pressed={view === 'map'}
          onClick={() => setView('map')}
        >
          Map
        </button>
        <button
          type="button"
          className={view === 'list' ? 'is-selected' : ''}
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
        >
          List
        </button>
      </div>

      {error && data && (
        <div className="refresh-message" role="status">
          <span>Couldn’t refresh the ledger: {error.message}</span>
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {loading && !data ? (
        <div className="page-skeleton">
          {view === 'map' ? <div className="skeleton-map" aria-label="Loading pickup map" /> : <Skeleton lines={8} label="Loading pickup bundles" />}
        </div>
      ) : error && !data ? (
        <EmptyState title="Pickups couldn’t load" action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}>
          {error.message}
        </EmptyState>
      ) : !locations.length ? (
        <EmptyState title="No locations yet">
          Collection points and shelters will appear here when they join the ledger.
        </EmptyState>
      ) : view === 'map' ? (
        <PickupMap locations={locations} bundles={bundles} requests={requests} />
      ) : (
        <PickupList locations={locations} bundles={bundles} />
      )}
    </section>
  )
}
