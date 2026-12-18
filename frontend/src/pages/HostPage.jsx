import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ApiError, createBundle, getBundles, getLocations } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import './host-shelter-feed.css'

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
  const { locationId, onToast } = useOutletContext()
  const { data, error, loading, refresh } = useHostData()
  const [itemType, setItemType] = useState('BLANKET')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)

  const collectionPoints = useMemo(
    () => (data?.locations ?? []).filter((location) => location.type === 'COLLECTION_POINT'),
    [data?.locations],
  )
  const assignedPoint = collectionPoints.find((point) => point.locationId === locationId)
  const pointBundles = useMemo(
    () => (data?.bundles ?? [])
      .filter((bundle) => bundle.collectionPointId === locationId)
      .sort((left, right) => (right.updatedAt ?? right.createdAt ?? 0) - (left.updatedAt ?? left.createdAt ?? 0)),
    [data?.bundles, locationId],
  )

  async function submitBundle(event) {
    event.preventDefault()
    setFormError(null)
    const parsedQuantity = Number(quantity)

    if (!locationId || !assignedPoint) {
      setFormError('This account has no assigned collection point. Ask an administrator to set custom:locationId.')
      return
    }
    if (!['BLANKET', 'JACKET'].includes(itemType)) {
      setFormError('Choose blankets or jackets.')
      return
    }
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0) {
      setFormError('Quantity must be a positive whole number.')
      return
    }
    if (note.length > 500) {
      setFormError('Notes must be 500 characters or fewer.')
      return
    }

    setSaving(true)
    try {
      await createBundle({
        collectionPointId: assignedPoint.locationId,
        itemType,
        quantity: parsedQuantity,
        note: note.trim(),
      })
      setQuantity('')
      setNote('')
      await refresh()
      onToast({ tone: 'success', message: `${parsedQuantity} ${itemType.toLowerCase()}${parsedQuantity === 1 ? '' : 's'} added at ${assignedPoint.name}.` })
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

        {!locationId && (
          <p className="form-message form-message--error" role="alert">
            This account has no assigned collection point. Ask an administrator to set custom:locationId.
          </p>
        )}

        <form className="desk-form" onSubmit={submitBundle} noValidate>
          <label>
            Collection point
            <select value={assignedPoint?.locationId ?? ''} disabled required>
              {assignedPoint
                ? <option value={assignedPoint.locationId}>{assignedPoint.name} · {assignedPoint.area}</option>
                : <option value="">No assigned collection point</option>}
            </select>
            <span className="field-hint">Assigned from your account; it can’t be changed here.</span>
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
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder="e.g. 10"
              />
            </label>
          </div>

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
              <Link className="button button--secondary" to="/host/labels">Print all labels</Link>
            </div>
          )}
        </div>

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
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Bundle</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Claimed by</th>
                  <th scope="col">Updated</th>
                  <th scope="col">Label</th>
                </tr>
              </thead>
              <tbody>
                {pointBundles.map((bundle) => {
                  const updatedAt = bundle.updatedAt ?? bundle.createdAt
                  return (
                    <tr key={bundle.bundleId}>
                      <th scope="row">{bundle.itemType.toLowerCase()}</th>
                      <td>{bundle.quantity}</td>
                      <td><StatusChip status={bundle.status} /></td>
                      <td>{bundle.claimedBy || '—'}</td>
                      <td>{relativeTime(updatedAt)}</td>
                      <td>
                        <Link
                          className="button button--quiet"
                          to={`/host/labels?bundleId=${encodeURIComponent(bundle.bundleId)}`}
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
