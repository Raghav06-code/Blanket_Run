const urgencyLabels = {
  1: 'Low urgency',
  2: 'Medium urgency',
  3: 'High urgency',
}

export default function UrgencyBadge({ urgency }) {
  const label = urgencyLabels[urgency] ?? 'Urgency not set'
  const urgencyClass = [1, 2, 3].includes(urgency) ? urgency : 'unknown'
  return (
    <span className={`urgency-badge urgency-badge--${urgencyClass}`}>
      <span aria-hidden="true" className="urgency-badge__dot" />
      {label}
    </span>
  )
}
