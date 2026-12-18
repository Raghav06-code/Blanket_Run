import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ApiError, createBundle, getBundles, getLocations } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import usePolling from '../hooks/usePolling.js'
import { formatBundleUpdated, getClaimedByLabel } from '../utils/hostDisplay.js'
import './host-shelter-feed.css'

const bundleFilters = [
  { status: 'ALL', label: 'All' },
  { status: 'AVAILABLE', label: 'Available' },
  { status: 'CLAIMED', label: 'Claimed' },
  { status: 'PICKED_UP', label: 'Picked Up' },
  { status: 'DELIVERED', label: 'Delivered' },
]

function useHostData() {
  return usePolling(async () => {
    const [locations, bundles] = await Promise.all([getLocations(), getBundles()])
    return { locations, bundles }
  })
}

function hostErrorMessage(error) {
  if (error instanceof ApiError) return error.message || 'The bundle could not be saved.'
  return 'We couldn’t reach the ledger. Check your connection and try again.'
}

export default function HostPage() {
  const { locationId, hasRole, onToast } = useOutletContext()
  const { data, error, loading, refresh } = useHostData()
  const [itemType, setItemType] = useState('BLANKET')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState(null)
  const [quantityError, setQuantityError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [selectedLocationId, setSelectedLocationId] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const isAdmin = hasRole(['admins'])
  const canChooseLocation = isAdmin && !locationId
  const collectionPoints = useMemo(
    () => (data?.locations ?? []).filter((location) => location.type === 'COLLECTION_POINT'),
    [data?.locations],
  )
  const selectedPoint = collectionPoints.find((point) => point.locationId === selectedLocationId)
  const activeLocationId = canChooseLocation
    ? selectedPoint?.locationId ?? collectionPoints[0]?.locationId ?? ''
    : locationId
  const assignedPoint = collectionPoints.find((point) => point.locationId === activeLocationId)
  const pointBundles = useMemo(
    () => (data?.bundles ?? [])
      .filter((bundle) => bundle.collectionPointId === activeLocationId)
      .sort((left, right) => (right.updatedAt ?? right.createdAt ?? 0) - (left.updatedAt ?? left.createdAt ?? 0)),
    [data?.bundles, activeLocationId],
  )
  const filteredBundles = statusFilter === 'ALL'
    ? pointBundles
    : pointBundles.filter((bundle) => bundle.status === statusFilter)
  const bundleCounts = Object.fromEntries(
    bundleFilters.map(({ status }) => [
      status,
      status === 'ALL' ? pointBundles.length : pointBundles.filter((bundle) => bundle.status === status).length,
    ]),
  )

  async function submitBundle(event) {
    event.preventDefault()
    setFormError(null)
    setQuantityError(null)
    const parsedQuantity = Number(quantity)

    if (!activeLocationId || !assignedPoint) {
      setFormError('This account has no assigned collection point. Ask an administrator to set custom:locationId.')
      return
    }
    if (!['BLANKET', 'JACKET'].includes(itemType)) {
      setFormError('Choose blankets or jackets.')
      return
    }
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0) {
      setQuantityError('Quantity must be a positive whole number.')
      return
    }
    if (note.length > 500) {
      setFormError('Notes must be 500 characters or fewer.')
      return
    }

    setSaving(true)
    try {
      const bundle = await createBundle({
        collectionPointId: assignedPoint.locationId,
        itemType,
        quantity: parsedQuantity,
        note: note.trim(),
      })
      setItemType('BLANKET')
      setQuantity('')
      setNote('')
      setFormError(null)
      await refresh()
      onToast({ tone: 'success', message: `Bundle added: ${bundle.bundleId}` })
    } catch (saveError) {
      setFormError(hostErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="page host-page">
      <div className="page__heading">
        <p className="eyebrow">Collection point host</p>
        <h1>Host desk</h1>
        <p className="page__intro">Record incoming winter essentials and keep pickup status visible.</p>
      </div>

      {error && data && (
        <div className="form-message form-message--error" role="status">
          Couldn’t refresh bundles: {error.message}
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      <section className="desk-card" aria-labelledby="add-bundle-title">
        <div className="desk-card__heading">
          <div>
            <p className="eyebrow">New inventory</p>
            <h2 id="add-bundle-title">Add a bundle</h2>
          </div>
          {assignedPoint && <span className="assigned-location">{assignedPoint.name}</span>}
        </div>

        {!canChooseLocation && !locationId && (
          <p className="form-message form-message--error" role="alert">
            This account has no assigned collection point. Ask an administrator to set custom:locationId.
          </p>
        )}

        <form className="desk-form" onSubmit={submitBundle} noValidate>
          <label>
            Collection point
            <select
              value={activeLocationId ?? ''}
              disabled={!canChooseLocation || collectionPoints.length === 0}
              onChange={(event) => setSelectedLocationId(event.target.value)}
              required
            >
              {canChooseLocation ? (
                collectionPoints.length
                  ? collectionPoints.map((point) => (
                      <option key={point.locationId} value={point.locationId}>{point.name} · {point.area}</option>
                    ))
                  : <option value="">{data ? 'No collection points available' : 'Loading collection points…'}</option>
              ) : assignedPoint
                ? <option value={assignedPoint.locationId}>{assignedPoint.name} · {assignedPoint.area}</option>
                : <option value="">No assigned collection point</option>}
            </select>
            <span className="field-hint">
              {canChooseLocation ? 'Choose where this bundle is being collected.' : 'Assigned from your account; it can’t be changed here.'}
            </span>
          </label>

          <div className="desk-form__row">
            <label>
              Item type
              <select value={itemType} onChange={(event) => setItemType(event.target.value)} required>
                <option value="BLANKET">Blankets</option>
                <option value="JACKET">Jackets</option>
              </select>
            </label>
            <label>
              Quantity
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                required
                aria-invalid={Boolean(quantityError)}
                aria-describedby={quantityError ? 'bundle-quantity-error' : undefined}
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value)
                  setQuantityError(null)
                }}
                placeholder="e.g. 10"
              />
            </label>
          </div>
          {quantityError && (
            <p className="form-message form-message--error" id="bundle-quantity-error" role="alert">{quantityError}</p>
          )}

          <label>
            Note <span className="field-hint">(optional, up to 500 characters)</span>
            <textarea
              rows="3"
              maxLength="500"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Sizes, condition, or pickup details"
            />
          </label>

          {formError && <p className="form-message form-message--error" role="alert">{formError}</p>}

          <button className="button button--primary desk-form__submit" type="submit" disabled={saving || !assignedPoint}>
            {saving ? 'Adding bundle…' : 'Add bundle'}
          </button>
        </form>
      </section>

      <section className="desk-section" aria-labelledby="point-bundles-title">
        <div className="desk-section__heading">
          <div>
            <p className="eyebrow">At this collection point</p>
            <h2 id="point-bundles-title">Bundles</h2>
          </div>
          {assignedPoint && (
            <div className="desk-section__actions">
              <span className="desk-section__subheading">{pointBundles.length} total</span>
              <Link
                className="button button--secondary"
                to={`/host/labels?locationId=${encodeURIComponent(activeLocationId)}`}
              >
                Print all labels
              </Link>
            </div>
          )}
        </div>

        {assignedPoint && (
          <div className="bundle-filter-tabs" role="group" aria-label="Filter bundles by status">
            {bundleFilters.map(({ status, label }) => (
              <button
                key={status}
                className="bundle-filter-tab"
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {label} <span>{bundleCounts[status]}</span>
              </button>
            ))}
          </div>
        )}

        {loading && !data ? (
          <div className="desk-card"><Skeleton lines={6} label="Loading collection point bundles" /></div>
        ) : error && !data ? (
          <EmptyState title="Bundles couldn’t load" action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}>
            {error.message}
          </EmptyState>
        ) : !assignedPoint ? (
          <EmptyState title="Collection point not assigned">
            Your account needs a collection point assignment before its inventory can be shown.
          </EmptyState>
        ) : !pointBundles.length ? (
          <EmptyState title="No bundles at this point yet">
            Add the first bundle above. Volunteers will see it as soon as it is saved.
          </EmptyState>
        ) : !filteredBundles.length ? (
          <EmptyState
            title={`No ${bundleFilters.find((filter) => filter.status === statusFilter)?.label.toLowerCase()} bundles`}
            action={<button className="button button--secondary" type="button" onClick={() => setStatusFilter('ALL')}>Show all bundles</button>}
          >
            Choose another status filter to see this collection point’s inventory.
          </EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Bundle</th>
                  <th scope="col">Bundle ID</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Claimed by</th>
                  <th scope="col">Updated</th>
                  <th scope="col">Label</th>
                </tr>
              </thead>
              <tbody>
                {filteredBundles.map((bundle) => {
                  const updatedAt = bundle.updatedAt ?? bundle.createdAt
                  return (
                    <tr key={bundle.bundleId}>
                      <th scope="row">{bundle.itemType.toLowerCase()}</th>
                      <td><code>{bundle.bundleId}</code></td>
                      <td>{bundle.quantity}</td>
                      <td><StatusChip status={bundle.status} /></td>
                      <td>{getClaimedByLabel(bundle)}</td>
                      <td>{formatBundleUpdated(updatedAt)}</td>
                      <td>
                        <Link
                          className="button button--quiet"
                          to={`/host/labels?locationId=${encodeURIComponent(activeLocationId)}&bundleId=${encodeURIComponent(bundle.bundleId)}`}
                          aria-label={`Print label for bundle ${bundle.bundleId}`}
                        >
                          Print label
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}
