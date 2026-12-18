import { useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  ApiError,
  createRequest,
  getLocations,
  getRequests,
  updateRequest,
} from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'
import ProgressBar from '../components/ProgressBar.jsx'
import Sheet from '../components/Sheet.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import UrgencyBadge from '../components/UrgencyBadge.jsx'
import usePolling from '../hooks/usePolling.js'
import { relativeTime } from '../utils/relativeTime.js'
import './host-shelter-feed.css'

function useShelterData() {
  return usePolling(async () => {
    const [locations, requests] = await Promise.all([getLocations(), getRequests()])
    return { locations, requests }
  })
}

const initialForm = { itemType: 'BLANKET', qtyNeeded: '', urgency: '2', note: '' }

function parseQuantity(value) {
  const quantity = Number(value)
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null
}

function getReserved(request) {
  return Math.max(0, request.qtyNeeded - request.qtyOpen - request.qtyDelivered)
}

export default function ShelterPage() {
  const { locationId, hasRole, onToast } = useOutletContext()
  const { data, error, loading, refresh } = useShelterData()
  const [createForm, setCreateForm] = useState(initialForm)
  const [editingRequest, setEditingRequest] = useState(null)
  const [editForm, setEditForm] = useState(initialForm)
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [selectedShelterId, setSelectedShelterId] = useState('')

  const isAdmin = hasRole(['admins'])
  const canChooseShelter = isAdmin && !locationId
  const shelters = useMemo(
    () => (data?.locations ?? []).filter((location) => location.type === 'SHELTER'),
    [data?.locations],
  )
  const selectedShelter = shelters.find((item) => item.locationId === selectedShelterId)
  const activeShelterId = canChooseShelter
    ? selectedShelter?.locationId ?? shelters[0]?.locationId ?? ''
    : locationId
  const shelter = shelters.find((location) => location.locationId === activeShelterId)
  const requests = useMemo(
    () => (data?.requests ?? [])
      .filter((request) => request.shelterId === activeShelterId)
      .sort((left, right) => (right.updatedAt ?? right.createdAt ?? 0) - (left.updatedAt ?? left.createdAt ?? 0)),
    [data?.requests, activeShelterId],
  )
  const incoming = requests
    .map((request) => ({ request, reserved: getReserved(request) }))
    .filter(({ request, reserved }) => reserved > 0 && request.status !== 'CANCELLED')

  function setFormValue(setForm, key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function validateForm(form, minimumQuantity = 0) {
    if (!['BLANKET', 'JACKET'].includes(form.itemType)) return 'Choose blankets or jackets.'
    const quantity = parseQuantity(form.qtyNeeded)
    if (!quantity) return 'Quantity needed must be a positive whole number.'
    if (quantity < minimumQuantity) {
      return `Quantity needed can’t be below ${minimumQuantity}; that amount is already delivered or reserved.`
    }
    if (!['1', '2', '3'].includes(String(form.urgency))) return 'Choose an urgency from 1 to 3.'
    if (form.note.length > 500) return 'Notes must be 500 characters or fewer.'
    return null
  }

  async function submitNewRequest(event) {
    event.preventDefault()
    setFormError(null)
    if (!shelter) {
      setFormError(canChooseShelter
        ? 'Choose a shelter before posting a request.'
        : 'This account has no assigned shelter. Ask an administrator to set custom:locationId.')
      return
    }
    const validationError = validateForm(createForm)
    if (validationError) {
      setFormError(validationError)
      return
    }

    setSaving(true)
    try {
      await createRequest({
        shelterId: shelter.locationId,
        itemType: createForm.itemType,
        qtyNeeded: parseQuantity(createForm.qtyNeeded),
        urgency: Number(createForm.urgency),
        note: createForm.note.trim(),
      })
      setCreateForm(initialForm)
      await refresh()
      onToast({ tone: 'success', message: 'Shelter request added to the ledger.' })
    } catch (createError) {
      setFormError(createError instanceof ApiError ? createError.message : 'We couldn’t reach the ledger. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  function beginEdit(request) {
    setEditingRequest(request)
    setEditForm({
      itemType: request.itemType,
      qtyNeeded: String(request.qtyNeeded),
      urgency: String(request.urgency),
      note: request.note ?? '',
    })
    setFormError(null)
  }

  async function reloadConflictItem(requestId, originalError) {
    const refreshed = await refresh()
    const latestRequest = refreshed?.requests.find((request) => request.requestId === requestId)
    if (latestRequest) {
      setEditingRequest(latestRequest)
      setEditForm({
        itemType: latestRequest.itemType,
        qtyNeeded: String(latestRequest.qtyNeeded),
        urgency: String(latestRequest.urgency),
        note: latestRequest.note ?? '',
      })
      setFormError(`Someone else edited this request. The latest version has been reloaded. ${originalError.message}`)
    } else {
      setEditingRequest(null)
      setFormError('Someone else changed this request. The request list has been reloaded.')
    }
    onToast({
      tone: 'warning',
      message: 'Someone else edited this request. The latest version has been reloaded; review it before trying again.',
    })
  }

  async function patchRequest(changes) {
    if (!editingRequest) return
    const minimumQuantity = editingRequest.qtyDelivered + getReserved(editingRequest)
    if (changes.status !== 'CANCELLED') {
      const validationError = validateForm(editForm, minimumQuantity)
      if (validationError) {
        setFormError(validationError)
        return
      }
    }

    setSaving(true)
    setFormError(null)
    try {
      await updateRequest(editingRequest.requestId, {
        expectedVersion: editingRequest.version,
        ...changes,
      })
      await refresh()
      setEditingRequest(null)
      onToast({
        tone: 'success',
        message: changes.status === 'CANCELLED' ? 'Shelter request cancelled.' : 'Shelter request updated.',
      })
    } catch (patchError) {
      if (patchError instanceof ApiError && patchError.status === 409) {
        await reloadConflictItem(editingRequest.requestId, patchError)
      } else {
        setFormError(patchError instanceof ApiError
          ? patchError.message
          : 'We couldn’t reach the ledger. Check your connection and try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="page shelter-page">
      <div className="page__heading">
        <p className="eyebrow">Shelter desk</p>
        <h1>{shelter?.name ?? 'Shelter requests'}</h1>
        <p className="page__intro">Share changing needs and see how much help is already on its way.</p>
      </div>

      {error && data && (
        <div className="form-message form-message--error" role="status">
          Couldn’t refresh shelter data: {error.message}
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {!canChooseShelter && !locationId && (
        <p className="form-message form-message--error" role="alert">
          This account has no assigned shelter. Ask an administrator to set custom:locationId.
        </p>
      )}

      <section className="desk-card" aria-labelledby="new-request-title">
        <div className="desk-card__heading">
          <div>
            <p className="eyebrow">Tell the network</p>
            <h2 id="new-request-title">Create a request</h2>
          </div>
          {shelter && <span className="assigned-location">{shelter.name}</span>}
        </div>
        <form className="desk-form" onSubmit={submitNewRequest} noValidate>
          <label>
            Shelter
            <select
              value={activeShelterId}
              disabled={!canChooseShelter || shelters.length === 0}
              onChange={(event) => {
                setSelectedShelterId(event.target.value)
                setEditingRequest(null)
                setFormError(null)
              }}
              required
            >
              {canChooseShelter ? (
                shelters.length
                  ? shelters.map((item) => (
                      <option key={item.locationId} value={item.locationId}>{item.name} · {item.area}</option>
                    ))
                  : <option value="">{data ? 'No shelters available' : 'Loading shelters…'}</option>
              ) : shelter
                ? <option value={shelter.locationId}>{shelter.name} · {shelter.area}</option>
                : <option value="">No assigned shelter</option>}
            </select>
            <span className="field-hint">
              {canChooseShelter ? 'Choose which shelter this request belongs to.' : 'Assigned from your account; it can’t be changed here.'}
            </span>
          </label>
          <div className="desk-form__row">
            <label>
              Item type
              <select value={createForm.itemType} onChange={(event) => setFormValue(setCreateForm, 'itemType', event.target.value)}>
                <option value="BLANKET">Blankets</option>
                <option value="JACKET">Jackets</option>
              </select>
            </label>
            <label>
              Quantity needed
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                required
                value={createForm.qtyNeeded}
                onChange={(event) => setFormValue(setCreateForm, 'qtyNeeded', event.target.value)}
                placeholder="e.g. 12"
              />
            </label>
          </div>
          <label>
            Urgency
            <select value={createForm.urgency} onChange={(event) => setFormValue(setCreateForm, 'urgency', event.target.value)}>
              <option value="1">1 · Low</option>
              <option value="2">2 · Medium</option>
              <option value="3">3 · High</option>
            </select>
          </label>
          <label>
            Note <span className="field-hint">(optional, up to 500 characters)</span>
            <textarea
              rows="3"
              maxLength="500"
              value={createForm.note}
              onChange={(event) => setFormValue(setCreateForm, 'note', event.target.value)}
              placeholder="Delivery instructions or sizes needed"
            />
          </label>
          {formError && !editingRequest && <p className="form-message form-message--error" role="alert">{formError}</p>}
          <button className="button button--primary desk-form__submit" type="submit" disabled={saving || !shelter}>
            {saving ? 'Posting request…' : 'Post request'}
          </button>
        </form>
      </section>

      <section className="desk-section" aria-labelledby="incoming-title">
        <div className="desk-section__heading">
          <div>
            <p className="eyebrow">Already on its way</p>
            <h2 id="incoming-title">Incoming deliveries</h2>
          </div>
          <span className="desk-section__subheading">{incoming.length} requests with reserved stock</span>
        </div>
        <p className="section-explainer">Incoming quantities are derived from each request’s open, delivered, and reserved stock.</p>
        {loading && !data ? (
          <div className="desk-card"><Skeleton lines={4} label="Loading incoming deliveries" /></div>
        ) : !incoming.length ? (
          <EmptyState title="No incoming quantities yet">
            When volunteers claim bundles for your open requests, the reserved amount will appear here.
          </EmptyState>
        ) : (
          <div className="incoming-list">
            {incoming.map(({ request, reserved }) => (
              <article className="incoming-card" key={request.requestId}>
                <div className="incoming-card__heading">
                  <div>
                    <h3>{reserved} {request.itemType.toLowerCase()}{reserved === 1 ? '' : 's'} reserved</h3>
                    <p>{request.qtyOpen} still open · {request.qtyDelivered} delivered</p>
                  </div>
                  <UrgencyBadge urgency={request.urgency} />
                </div>
                <ProgressBar value={request.qtyDelivered + reserved} max={request.qtyNeeded} label="Covered so far" />
                <p className="incoming-card__note">{request.note || `For your ${request.itemType.toLowerCase()} request`}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="desk-section" aria-labelledby="shelter-requests-title">
        <div className="desk-section__heading">
          <div>
            <p className="eyebrow">Your ledger</p>
            <h2 id="shelter-requests-title">Requests</h2>
          </div>
          <span className="desk-section__subheading">{requests.length} total</span>
        </div>
        {loading && !data ? (
          <div className="desk-card"><Skeleton lines={6} label="Loading shelter requests" /></div>
        ) : !requests.length ? (
          <EmptyState title="No requests yet">
            Post the first need above to let volunteers find the right supplies.
          </EmptyState>
        ) : (
          <div className="shelter-request-list">
            {requests.map((request) => (
              <article className="shelter-request-card" key={request.requestId}>
                <div className="shelter-request-card__heading">
                  <div>
                    <h3>{request.qtyNeeded} {request.itemType.toLowerCase()}{request.qtyNeeded === 1 ? '' : 's'}</h3>
                    <p>Version {request.version} · {relativeTime(request.updatedAt ?? request.createdAt)}</p>
                  </div>
                  <UrgencyBadge urgency={request.urgency} />
                </div>
                <div className="shelter-request-card__meta">
                  <StatusChip status={request.status} />
                  <span>{getReserved(request)} reserved · {request.qtyOpen} open · {request.qtyDelivered} delivered</span>
                </div>
                {request.note && <p className="shelter-request-card__note">{request.note}</p>}
                {request.status === 'OPEN' && (
                  <button className="button button--secondary" type="button" onClick={() => beginEdit(request)}>
                    Edit or cancel
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <Sheet
        open={Boolean(editingRequest)}
        title="Edit shelter request"
        onClose={() => {
          if (!saving) {
            setEditingRequest(null)
            setFormError(null)
          }
        }}
      >
        {editingRequest && (
          <form className="desk-form edit-request-form" onSubmit={(event) => { event.preventDefault(); void patchRequest({ itemType: editForm.itemType, qtyNeeded: parseQuantity(editForm.qtyNeeded), urgency: Number(editForm.urgency), note: editForm.note }) }}>
            <p className="field-hint">This request is on version {editingRequest.version}. Saving uses that version check to protect newer edits.</p>
            <label>
              Item type
              <select value={editForm.itemType} onChange={(event) => setFormValue(setEditForm, 'itemType', event.target.value)}>
                <option value="BLANKET">Blankets</option>
                <option value="JACKET">Jackets</option>
              </select>
            </label>
            <div className="desk-form__row">
              <label>
                Quantity needed
                <input
                  type="number"
                  min={editingRequest.qtyDelivered + getReserved(editingRequest)}
                  step="1"
                  required
                  value={editForm.qtyNeeded}
                  onChange={(event) => setFormValue(setEditForm, 'qtyNeeded', event.target.value)}
                />
              </label>
              <label>
                Urgency
                <select value={editForm.urgency} onChange={(event) => setFormValue(setEditForm, 'urgency', event.target.value)}>
                  <option value="1">1 · Low</option>
                  <option value="2">2 · Medium</option>
                  <option value="3">3 · High</option>
                </select>
              </label>
            </div>
            <label>
              Note
              <textarea rows="3" maxLength="500" value={editForm.note} onChange={(event) => setFormValue(setEditForm, 'note', event.target.value)} />
            </label>
            {formError && editingRequest && <p className="form-message form-message--error" role="alert">{formError}</p>}
            <div className="edit-request-form__actions">
              <button className="button button--primary" type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button className="button button--danger-outline" type="button" disabled={saving} onClick={() => void patchRequest({ status: 'CANCELLED' })}>
                {saving ? 'Updating…' : 'Cancel request'}
              </button>
            </div>
          </form>
        )}
      </Sheet>
    </section>
  )
}
