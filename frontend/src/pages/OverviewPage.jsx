import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { isMockMode } from '../auth/amplifyConfig.js'
import { mockControls } from '../api/client.js'
import EmptyState from '../components/EmptyState.jsx'

const showMockControls = import.meta.env.DEV && isMockMode

export default function OverviewPage() {
  const { onToast } = useOutletContext()
  const [busy, setBusy] = useState(false)

  async function simulateClaim() {
    setBusy(true)
    try {
      const { bundleId } = await mockControls.simulateOtherVolunteerClaim()
      onToast({
        tone: 'info',
        message: `Conflict armed for ${bundleId}. The next claim for this bundle will return 409.`,
      })
    } catch (error) {
      onToast({ tone: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  async function simulateRequestChange() {
    setBusy(true)
    try {
      const { deliveries } = await mockControls.simulateShelterChange()
      const flagged = deliveries[0]
      onToast({
        tone: flagged ? 'warning' : 'info',
        message: flagged
          ? `Shelter instructions changed. En-route delivery ${flagged.deliveryId} is flagged for review.`
          : 'Shelter instructions changed; no active delivery needed review.',
      })
    } catch (error) {
      onToast({ tone: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="page">
      <div className="page__heading">
        <p className="eyebrow">Winter essentials, delivered together</p>
        <h1>Overview</h1>
        <p className="page__intro">A shared ledger connecting collection points, shelters, and volunteers.</p>
      </div>

      <EmptyState title="The live ledger starts here">
        Use the navigation to explore collection points, bundles, requests, deliveries, and recent activity.
      </EmptyState>

      {showMockControls && (
        <section className="demo-panel" aria-labelledby="demo-panel-title">
          <div>
            <p className="eyebrow">Local demonstration</p>
            <h2 id="demo-panel-title">Test the two tricky handoffs</h2>
            <p>These controls mutate only the in-memory mock ledger and reset when the page is reloaded.</p>
          </div>
          <div className="demo-panel__actions">
            <button className="button button--primary" type="button" disabled={busy} onClick={simulateClaim}>
              Simulate other volunteer claiming
            </button>
            <button className="button button--secondary" type="button" disabled={busy} onClick={simulateRequestChange}>
              Simulate shelter change
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
