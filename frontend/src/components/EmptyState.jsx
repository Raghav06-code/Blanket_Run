export default function EmptyState({ title, children, action }) {
  return (
    <section className="empty-state" aria-live="polite">
      <span className="empty-state__mark" aria-hidden="true">BR</span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </section>
  )
}
