export default function Toast({ message, tone = 'info', onDismiss }) {
  if (!message) return null

  return (
    <div className={`toast toast--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <p>{message}</p>
      <button className="toast__dismiss" type="button" onClick={onDismiss} aria-label="Dismiss notification">
        Dismiss
      </button>
    </div>
  )
}
