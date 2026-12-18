import { Scanner } from '@yudiel/react-qr-scanner'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams, useOutletContext } from 'react-router-dom'
import {
  ApiError,
  checkinBundle,
  getBundles,
  getLocations,
  getMyDeliveries,
  getRequests,
} from '../api/client.js'
import { isMockMode } from '../auth/amplifyConfig.js'
import usePolling from '../hooks/usePolling.js'
import { createCheckinUrl, parseCheckinPayload } from '../utils/checkin.js'
import './checkin.css'

const activeStatuses = new Set(['CLAIMED', 'PICKED_UP'])

function useCheckinData() {
  return usePolling(async () => {
    const [deliveries, bundles, requests, locations] = await Promise.all([
      getMyDeliveries(),
      getBundles(),
      getRequests(),
      getLocations(),
    ])
    return { deliveries, bundles, requests, locations }
  })
}

function errorTextFor(code) {
  const messages = {
    NO_ACTIVE_CLAIM: 'You have not claimed this bundle.',
    NEEDS_REVIEW: 'The shelter changed this request. Review the run before picking up.',
    CLAIM_EXPIRED: 'This claim has expired. Choose another available run.',
    STATE_CHANGED: 'This pickup just changed. Refresh your runs and try again.',
  }
  return messages[code] ?? 'The pickup could not be confirmed. Refresh your runs and try again.'
}

function cameraErrorText(error) {
  if (error?.kind === 'permission-denied') {
    return 'Camera permission was denied. Enter the bundle ID printed below the QR code.'
  }
  if (error?.kind === 'no-camera') {
    return 'No camera was found. Enter the bundle ID printed below the QR code.'
  }
  if (error?.kind === 'insecure-context') {
    return 'Camera scanning requires HTTPS. Enter the bundle ID manually or use localhost for development.'
  }
  return 'The camera is unavailable. Enter the bundle ID printed below the QR code.'
}

export default function CheckinPage() {
  const { onToast } = useOutletContext()
  const { data, error: dataError, loading, refresh } = useCheckinData()
  const [searchParams, setSearchParams] = useSearchParams()
  const headingRef = useRef(null)
  const [scanError, setScanError] = useState('')
  const [cameraError, setCameraError] = useState('')
  const [manualMode, setManualMode] = useState(false)
  const [manualValue, setManualValue] = useState('')
  const [apiError, setApiError] = useState(null)
  const [working, setWorking] = useState(false)
  const [success, setSuccess] = useState(null)
  const queryBundleId = searchParams.get('b')
  const queryResult = useMemo(() => {
    if (!queryBundleId) return { bundleId: '', error: '' }
    try {
      return { bundleId: parseCheckinPayload(queryBundleId, window.location.origin), error: '' }
    } catch (parseError) {
      return { bundleId: '', error: parseError.message }
    }
  }, [queryBundleId])
  const bundleId = queryResult.bundleId

  const selectedRun = useMemo(() => {
    if (!bundleId || !data) return null
    const delivery = data.deliveries.find((run) => run.bundleId === bundleId && activeStatuses.has(run.status))
      ?? data.deliveries.find((run) => run.bundleId === bundleId)
    if (!delivery) return null
    const bundle = data.bundles.find((item) => item.bundleId === bundleId)
    const request = data.requests.find((item) => item.requestId === delivery.requestId)
    return {
      delivery,
      bundle,
      request,
      pickupPoint: data.locations.find((item) => item.locationId === bundle?.collectionPointId),
      destination: data.locations.find((item) => item.locationId === request?.shelterId),
    }
  }, [bundleId, data])

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  function acceptPayload(payload) {
    try {
      const parsedId = parseCheckinPayload(payload, window.location.origin)
      setManualValue(parsedId)
      setScanError('')
      setApiError(null)
      setSuccess(null)
      setSearchParams({ b: parsedId }, { replace: true })
    } catch (parseError) {
      setScanError(parseError.message)
    }
  }

  function clearScan() {
    setManualValue('')
    setScanError('')
    setApiError(null)
    setSuccess(null)
    setSearchParams({}, { replace: true })
  }

  function handleCameraError(error) {
    setCameraError(cameraErrorText(error))
    setManualMode(true)
  }

  async function confirmPickup() {
    if (!selectedRun || !activeStatuses.has(selectedRun.delivery.status)) return

    setWorking(true)
    setApiError(null)
    try {
      const result = await checkinBundle(bundleId)
      const message = result.alreadyCheckedIn ? 'Already checked in.' : 'Pickup confirmed.'
      setSuccess({ alreadyCheckedIn: result.alreadyCheckedIn })
      onToast({ tone: 'success', message })
      void refresh()
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setApiError({
          code: requestError.code,
          message: errorTextFor(requestError.code),
        })
      } else {
        setApiError({
          code: 'NETWORK_ERROR',
          message: 'We couldn’t reach the ledger. Check your connection and try again.',
        })
      }
    } finally {
      setWorking(false)
    }
  }

  function simulateScan() {
    const run = data?.deliveries.find((item) => item.status === 'CLAIMED')
      ?? data?.deliveries.find((item) => item.status === 'PICKED_UP')
    if (!run) {
      setScanError('Claim a bundle first, then simulate scanning its label.')
      return
    }
    acceptPayload(createCheckinUrl(run.bundleId))
  }

  const scannerSecure = window.isSecureContext
    || ['localhost', '127.0.0.1'].includes(window.location.hostname)
  const manualEntryVisible = manualMode || !scannerSecure
  const quantity = selectedRun?.bundle?.quantity ?? selectedRun?.delivery.qty
  const eligibleRun = selectedRun && activeStatuses.has(selectedRun.delivery.status)
  const runWasFound = Boolean(selectedRun)

  return (
    <section className="checkin-screen" aria-labelledby="checkin-title">
      <header className="checkin-screen__header">
        <Link className="button button--quiet" to="/deliveries">Back to My Runs</Link>
        <p className="eyebrow">Volunteer check-in</p>
        <h1 id="checkin-title" ref={headingRef} tabIndex="-1">Scan to pick up</h1>
      </header>

      <div className="checkin-screen__content">
        {!bundleId && !success && (
          <>
            <p className="checkin-screen__intro">
              Scan a Blanket Run label or enter the bundle ID printed below its QR code.
            </p>
            {scannerSecure && !manualEntryVisible ? (
              <div className="checkin-scanner" role="region" aria-label="QR code camera scanner">
                <Scanner
                  onScan={(codes) => {
                    if (codes.length > 0) acceptPayload(codes[0].rawValue)
                  }}
                  onError={handleCameraError}
                  constraints={{ facingMode: 'environment' }}
                  paused={Boolean(bundleId)}
                  sound={false}
                />
              </div>
            ) : (
              <p className="checkin-camera-note" role={cameraError ? 'status' : undefined}>
                {cameraError || 'Camera scanning requires HTTPS. Localhost is supported for development.'}
              </p>
            )}

            {manualEntryVisible ? (
              <form
                className="checkin-manual-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  acceptPayload(manualValue)
                }}
              >
                <label htmlFor="manual-bundle-id">Bundle ID</label>
                <input
                  id="manual-bundle-id"
                  value={manualValue}
                  onChange={(event) => setManualValue(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  placeholder="e.g. bundle-123"
                />
                <button className="button button--primary" type="submit">Continue</button>
                {scannerSecure && cameraError && (
                  <button className="button button--secondary" type="button" onClick={() => { setCameraError(''); setManualMode(false) }}>
                    Try camera again
                  </button>
                )}
              </form>
            ) : (
              <button className="button button--secondary checkin-manual-toggle" type="button" onClick={() => setManualMode(true)}>
                Enter bundle ID manually
              </button>
            )}
          </>
        )}

        {(queryResult.error || scanError) && (
          <p className="checkin-message checkin-message--error" role="alert">
            {queryResult.error || scanError}
          </p>
        )}

        {dataError && (
          <div className="checkin-message checkin-message--error" role="alert">
            <p>Couldn’t load your runs: {dataError.message}</p>
            <button className="button button--secondary" type="button" onClick={() => void refresh()}>Retry</button>
          </div>
        )}

        {bundleId && loading && !data && (
          <p className="checkin-message" role="status">Checking your claimed runs…</p>
        )}

        {bundleId && data && !runWasFound && !loading && (
          <div className="checkin-message checkin-message--error" role="alert">
            <p>This is not one of your claimed bundles</p>
            <button className="button button--secondary" type="button" onClick={clearScan}>Scan another bundle</button>
          </div>
        )}

        {bundleId && data && runWasFound && !eligibleRun && !success && (
          <div className="checkin-message checkin-message--error" role="alert">
            <p>This run is no longer active. Check My Runs for its latest status.</p>
            <Link className="button button--secondary" to="/deliveries">Open My Runs</Link>
          </div>
        )}

        {bundleId && data && eligibleRun && !success && (
          <article className="checkin-confirm-card" aria-labelledby="confirm-pickup-title">
            <p className="eyebrow">Confirm this handoff</p>
            <h2 id="confirm-pickup-title">{quantity} {selectedRun.bundle?.itemType?.toLowerCase() ?? 'items'}</h2>
            <p className="checkin-confirm-card__id">Bundle ID: <code>{bundleId}</code></p>
            <dl className="checkin-route-details">
              <div><dt>From</dt><dd>{selectedRun.pickupPoint?.name ?? 'Collection point'}</dd></div>
              <div><dt>To</dt><dd>{selectedRun.destination?.name ?? 'Shelter'}</dd></div>
            </dl>
            <button
              className="button button--primary checkin-confirm-card__action"
              type="button"
              onClick={() => void confirmPickup()}
              disabled={working}
              aria-busy={working}
            >
              {working ? 'Confirming pickup…' : 'Confirm pickup'}
            </button>
          </article>
        )}

        {apiError && (
          <div className="checkin-message checkin-message--error" role="alert">
            <p>{apiError.message}</p>
            {apiError.code === 'NEEDS_REVIEW' ? (
              <Link className="button button--secondary" to="/deliveries">Review in My Runs</Link>
            ) : apiError.code === 'CLAIM_EXPIRED' ? (
              <Link className="button button--secondary" to="/matches">Find another run</Link>
            ) : apiError.code === 'STATE_CHANGED' ? (
              <button className="button button--secondary" type="button" onClick={() => { void refresh(); clearScan() }}>
                Refresh and scan again
              </button>
            ) : (
              <button className="button button--secondary" type="button" onClick={clearScan}>
                Scan another bundle
              </button>
            )}
          </div>
        )}

        {success && (
          <section className="checkin-success" role="status" aria-live="polite">
            <span className="checkin-success__mark" aria-hidden="true">✓</span>
            <h2>{success.alreadyCheckedIn ? 'Already checked in.' : 'Pickup confirmed.'}</h2>
            <p>{quantity} {selectedRun?.bundle?.itemType?.toLowerCase() ?? 'items'} · {bundleId}</p>
            <Link className="button button--primary" to="/deliveries">View My Runs</Link>
          </section>
        )}

        {import.meta.env.DEV && isMockMode && (
          <button className="button button--quiet checkin-simulate" type="button" onClick={simulateScan} disabled={loading}>
            Simulate scan
          </button>
        )}
      </div>
    </section>
  )
}
