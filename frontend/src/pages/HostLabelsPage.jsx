import QRCode from 'qrcode'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { getBundles, getLocations } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import usePolling from '../hooks/usePolling.js'
import { createCheckinUrl } from '../utils/checkin.js'
import './host-labels.css'

function useHostLabelData() {
  return usePolling(async () => {
    const [bundles, locations] = await Promise.all([getBundles(), getLocations()])
    return { bundles, locations }
  })
}

function PrintableLabel({ bundle, collectionPoint, onQrState }) {
  const [qrSource, setQrSource] = useState('')
  const [qrError, setQrError] = useState(false)
  const payload = createCheckinUrl(bundle.bundleId)

  useEffect(() => {
    let active = true
    QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 240 })
      .then((source) => {
        if (!active) return
        setQrSource(source)
        onQrState(bundle.bundleId, true)
      })
      .catch(() => {
        if (!active) return
        setQrError(true)
        onQrState(bundle.bundleId, false)
      })

    return () => {
      active = false
    }
  }, [bundle.bundleId, onQrState, payload])

  return (
    <article className="bundle-label" aria-label={`Print label for bundle ${bundle.bundleId}`}>
      {qrError ? (
        <p className="bundle-label__error" role="alert">QR code could not be generated.</p>
      ) : qrSource ? (
        <img className="bundle-label__qr" src={qrSource} alt={`QR code for bundle ${bundle.bundleId}`} />
      ) : (
        <span className="bundle-label__qr-placeholder" role="status">Creating QR…</span>
      )}
      <div className="bundle-label__details">
        <p className="bundle-label__prompt">Scan at pickup</p>
        <h2>{bundle.itemType.toLowerCase()}s · {bundle.quantity}</h2>
        <p className="bundle-label__point">{collectionPoint?.name ?? 'Collection point'}</p>
        <p className="bundle-label__id">Bundle ID</p>
        <code>{bundle.bundleId}</code>
      </div>
    </article>
  )
}

export default function HostLabelsPage() {
  const { locationId, hasRole } = useOutletContext()
  const { data, error, loading, refresh } = useHostLabelData()
  const [searchParams] = useSearchParams()
  const [qrStates, setQrStates] = useState({})
  const [selectedLocationId, setSelectedLocationId] = useState(searchParams.get('locationId') ?? '')
  const bundleId = searchParams.get('bundleId')
  const isAdmin = hasRole(['admins'])
  const canChooseLocation = isAdmin && !locationId
  const missingHostLocation = !isAdmin && !locationId

  const collectionPoints = useMemo(
    () => (data?.locations ?? []).filter((location) => location.type === 'COLLECTION_POINT'),
    [data?.locations],
  )
  const selectedPoint = collectionPoints.find((point) => point.locationId === selectedLocationId)
    ?? collectionPoints.find((point) => point.locationId === searchParams.get('locationId'))
    ?? collectionPoints[0]
  const activeLocationId = canChooseLocation ? selectedPoint?.locationId ?? '' : locationId

  const availableBundles = useMemo(() => {
    if (!data) return []
    return data.bundles.filter((bundle) => bundle.collectionPointId === activeLocationId)
  }, [data, activeLocationId])
  const labels = useMemo(
    () => bundleId
      ? availableBundles.filter((bundle) => bundle.bundleId === bundleId)
      : availableBundles,
    [availableBundles, bundleId],
  )
  const locationsById = useMemo(
    () => new Map((data?.locations ?? []).map((location) => [location.locationId, location])),
    [data?.locations],
  )
  const onQrState = useCallback((id, success) => {
    setQrStates((previous) => previous[id] === success ? previous : { ...previous, [id]: success })
  }, [])
  const allCodesReady = labels.length > 0 && labels.every((bundle) => qrStates[bundle.bundleId] === true)
  const hasQrError = labels.some((bundle) => qrStates[bundle.bundleId] === false)

  return (
    <section className="page label-page" aria-labelledby="labels-title">
      <div className="page__heading label-page__heading">
        <p className="eyebrow">Collection point host</p>
        <h1 id="labels-title">{bundleId ? 'Print bundle label' : 'Print all labels'}</h1>
        <p className="page__intro">Each label opens Blanket Run check-in and contains no credentials or private data.</p>
      </div>

      <div className="label-page__controls">
        <Link className="button button--quiet" to="/host">Back to Host desk</Link>
        {canChooseLocation && (
          <label className="label-location-select">
            Collection point for labels
            <select
              value={activeLocationId}
              disabled={!collectionPoints.length}
              onChange={(event) => setSelectedLocationId(event.target.value)}
            >
              {collectionPoints.length
                ? collectionPoints.map((point) => (
                    <option key={point.locationId} value={point.locationId}>{point.name} · {point.area}</option>
                  ))
                : <option value="">{data ? 'No collection points available' : 'Loading collection points…'}</option>}
            </select>
          </label>
        )}
        <button
          className="button button--primary"
          type="button"
          onClick={() => window.print()}
          disabled={!allCodesReady || hasQrError}
        >
          {bundleId ? 'Print label' : 'Print all labels'}
        </button>
      </div>

      {loading && !data ? (
        <div className="desk-card"><Skeleton lines={4} label="Loading bundle labels" /></div>
      ) : error && !data ? (
        <EmptyState title="Labels couldn’t load" action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}>
          {error.message}
        </EmptyState>
      ) : missingHostLocation ? (
        <p className="label-assignment-error" role="alert">
          This account has no assigned collection point. Ask an administrator to set custom:locationId.
        </p>
      ) : canChooseLocation && data && !collectionPoints.length ? (
        <EmptyState title="No collection points available">
          Create a collection point before printing bundle labels.
        </EmptyState>
      ) : !labels.length ? (
        <EmptyState title={bundleId ? 'Bundle not found at this collection point' : 'No bundles to print'}>
          Add or select a bundle from the Host desk before printing labels.
        </EmptyState>
      ) : (
        <div className="label-grid" aria-label="Bundle labels">
          {labels.map((bundle) => (
            <PrintableLabel
              key={bundle.bundleId}
              bundle={bundle}
              collectionPoint={locationsById.get(bundle.collectionPointId)}
              onQrState={onQrState}
            />
          ))}
        </div>
      )}

      {hasQrError && (
        <p className="checkin-message checkin-message--error" role="alert">
          At least one QR code could not be generated. Refresh this page and try again.
        </p>
      )}
    </section>
  )
}
