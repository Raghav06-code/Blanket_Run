const statusLabels = new Map([
  ['AVAILABLE', 'Available'],
  ['CLAIMED', 'Claimed'],
  ['PICKED_UP', 'Picked up'],
  ['DELIVERED', 'Delivered'],
  ['OPEN', 'Open'],
  ['FULFILLED', 'Fulfilled'],
  ['CANCELLED', 'Cancelled'],
  ['EXPIRED', 'Expired'],
])

export default function StatusChip({ status }) {
  const value = typeof status === 'string' ? status : ''
  const fallbackLabel = value.replaceAll('_', ' ').toLowerCase()
  const label = statusLabels.get(value) ?? (fallbackLabel || 'Unknown status')
  const statusClass = value.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return (
    <span className={`status-chip status-chip--${statusClass || 'unknown'}`}>
      <span className="status-chip__mark" aria-hidden="true">●</span>
      {label}
    </span>
  )
}
