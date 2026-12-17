import EmptyState from '../components/EmptyState.jsx'

export default function SectionPage({ title, description }) {
  return (
    <section className="page">
      <div className="page__heading">
        <p className="eyebrow">Blanket Run ledger</p>
        <h1>{title}</h1>
        <p className="page__intro">{description}</p>
      </div>
      <EmptyState title={`${title} view`}>
        This section is ready to connect to the live ledger.
      </EmptyState>
    </section>
  )
}
