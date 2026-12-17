export default function ProgressBar({ value = 0, max = 0, label = 'Progress' }) {
  const percentage = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0

  return (
    <div className="progress">
      <div className="progress__labels">
        <span>{label}</span>
        <span>{`${value} of ${max}`}</span>
      </div>
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(max, Math.max(0, value))}
      >
        <span className="progress__value" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  )
}
