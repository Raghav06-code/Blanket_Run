export default function Skeleton({ lines = 3, label = 'Loading content' }) {
  return (
    <div className="skeleton-group" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className={`skeleton-line skeleton-line--${index % 3}`} />
      ))}
    </div>
  )
}
