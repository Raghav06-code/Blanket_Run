import { useMemo, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { ApiError, createDelivery, getMatches, mockControls } from '../api/client.js'
import { isMockMode } from '../auth/amplifyConfig.js'
import EmptyState from '../components/EmptyState.jsx'
import Skeleton from '../components/Skeleton.jsx'
import StatusChip from '../components/StatusChip.jsx'
import UrgencyBadge from '../components/UrgencyBadge.jsx'
import usePolling from '../hooks/usePolling.js'
import { getFriendlyClaimError } from './claimErrors.js'
import { formatDistance, rankMatches } from './matchRanking.js'
import './pickups-needs.css'

const showMockControls = import.meta.env.DEV && isMockMode

function matchKey(match) {
  return `${match.bundle.bundleId}:${match.request.requestId}`
}

function useMatchData() {
  return usePolling(async () => ({ matches: await getMatches() }))
}

function MatchCard({ match, index, highlighted, submitting, simulating, armed, onClaim, onSimulate }) {
  const { bundle, request, collectionPoint, shelter } = match

  return (
    <article
      className={`match-card${highlighted ? ' match-card--highlighted' : ''}`}
      aria-label={`Match ${index + 1}: ${collectionPoint.name} to ${shelter.name}`}
    >
      {highlighted && <p className="match-card__next-label">Next best match</p>}
      <div className="match-card__topline">
        <span className="match-card__score" aria-label={`Match score ${match.score} out of 100`}>
          <strong>{match.score}</strong>
          <span>match score</span>
        </span>
        <UrgencyBadge urgency={request.urgency} />
      </div>

      <div className="match-card__route">
        <div>
          <span className="match-card__eyebrow">Pick up at</span>
          <h2>{collectionPoint.name}</h2>
          <p>{collectionPoint.area}</p>
        </div>
        <span className="match-card__arrow" aria-hidden="true">→</span>
        <div>
          <span className="match-card__eyebrow">Deliver to</span>
          <h2>{shelter.name}</h2>
          <p>{shelter.area}</p>
        </div>
      </div>

      <div className="match-card__facts">
        <span className="match-card__quantity">
          {bundle.quantity} {bundle.itemType.toLowerCase()}{bundle.quantity === 1 ? '' : 's'}
        </span>
        <span className="match-card__distance" aria-label="Travel distance">{formatDistance(match.distanceKm)} apart</span>
        <StatusChip status={bundle.status} />
      </div>

      <p className="match-card__why">
        <strong>Why this match:</strong>
        <span>{match.why}</span>
      </p>

      <div className="match-card__actions">
        <button
          className="button button--primary match-card__claim"
          type="button"
          disabled={submitting}
          aria-busy={submitting}
          onClick={() => onClaim(match)}
        >
          {submitting ? 'Claiming…' : 'Claim this bundle'}
        </button>
        {showMockControls && (
          <button
            className="button button--quiet match-card__simulate"
            type="button"
            disabled={submitting || simulating}
            aria-busy={simulating}
            onClick={() => onSimulate(match)}
          >
            {simulating ? 'Simulating claim…' : 'Simulate other volunteer claiming'}
          </button>
        )}
      </div>
      {armed && <p className="match-card__armed" role="status">Conflict armed — the next claim returns 409.</p>}
    </article>
  )
}

export default function MatchesPage() {
  const { data, error, loading, lastUpdated, refresh } = useMatchData()
  const { onToast } = useOutletContext()
  const navigate = useNavigate()
  const [submittingBundleId, setSubmittingBundleId] = useState(null)
  const [simulatingBundleId, setSimulatingBundleId] = useState(null)
  const [highlightedMatchKey, setHighlightedMatchKey] = useState(null)
  const [armedBundleIds, setArmedBundleIds] = useState(() => new Set())
  const rankedMatches = useMemo(() => rankMatches(data?.matches), [data?.matches])

  async function handleClaim(match) {
    setSubmittingBundleId(match.bundle.bundleId)
    try {
      await createDelivery({
        bundleId: match.bundle.bundleId,
        requestId: match.request.requestId,
      })
      onToast({
        tone: 'success',
        message: `Bundle claimed for ${match.shelter.name}. It’s now in My Runs.`,
      })
      navigate('/deliveries')
    } catch (claimError) {
      const message = getFriendlyClaimError(claimError)
      onToast({
        tone: claimError instanceof ApiError && claimError.status === 409 ? 'warning' : 'error',
        message,
      })

      if (claimError instanceof ApiError && claimError.status === 409) {
        const preferredNext = rankedMatches.find((candidate) => (
          candidate.bundle.bundleId !== match.bundle.bundleId
        ))
        const refreshed = await refresh()
        const refreshedMatches = rankMatches(refreshed?.matches)
        const nextBest = refreshedMatches.find((candidate) => (
          candidate.bundle.bundleId !== match.bundle.bundleId
        )) ?? preferredNext
        setHighlightedMatchKey(nextBest ? matchKey(nextBest) : null)
        setArmedBundleIds((current) => {
          const next = new Set(current)
          next.delete(match.bundle.bundleId)
          return next
        })
      }
    } finally {
      setSubmittingBundleId(null)
    }
  }

  async function handleSimulateOtherVolunteer(match) {
    setSimulatingBundleId(match.bundle.bundleId)
    try {
      await mockControls.simulateOtherVolunteerClaim(match.bundle.bundleId, match.request.requestId)
      setArmedBundleIds((current) => new Set(current).add(match.bundle.bundleId))
      onToast({
        tone: 'info',
        message: `Conflict armed. The next claim for this bundle will return 409.`,
      })
    } catch (simulationError) {
      onToast({ tone: 'error', message: getFriendlyClaimError(simulationError) })
    } finally {
      setSimulatingBundleId(null)
    }
  }

  return (
    <section className="page matches-page">
      <div className="page__heading">
        <div className="page-heading-row">
          <div>
            <p className="eyebrow">Good fits, ready to move</p>
            <h1>Matches</h1>
            <p className="page__intro">Pick up a bundle and get it to a shelter that needs it.</p>
          </div>
          <span
            className={`live-indicator${error ? ' live-indicator--error' : ''}`}
            title={error ? `Connection issue: ${error.message}` : lastUpdated ? `Last refreshed ${new Date(lastUpdated).toLocaleTimeString()}` : 'Connecting'}
            aria-label={error ? 'Live updates delayed' : 'Live updates active'}
          >
            <span className="live-indicator__dot" aria-hidden="true" />
            {error ? 'Delayed' : 'Live'}
          </span>
        </div>
      </div>

      {error && data && (
        <div className="refresh-message" role="status">
          <span>Couldn’t refresh matches: {error.message}</span>
          <button type="button" className="button button--quiet" onClick={() => void refresh()}>Retry</button>
        </div>
      )}

      {loading && !data ? (
        <div className="matches-list">
          {[0, 1, 2].map((item) => (
            <div className="match-skeleton" key={item} aria-label="Loading matches">
              <Skeleton lines={5} label="Loading available matches" />
            </div>
          ))}
        </div>
      ) : error && !data ? (
        <EmptyState
          title="Matches couldn’t load"
          action={<button className="button button--secondary" type="button" onClick={() => void refresh()}>Try again</button>}
        >
          {error.message}
        </EmptyState>
      ) : !rankedMatches.length ? (
        <EmptyState title="No suitable matches right now">
          New bundles and shelter requests will appear when there is a good fit.
        </EmptyState>
      ) : (
        <div className="matches-list">
          {rankedMatches.map((match, index) => (
            <MatchCard
              key={`${match.bundle.bundleId}-${match.request.requestId}`}
              match={match}
              index={index}
              highlighted={highlightedMatchKey === matchKey(match)}
              submitting={submittingBundleId !== null}
              simulating={simulatingBundleId === match.bundle.bundleId}
              armed={armedBundleIds.has(match.bundle.bundleId)}
              onClaim={handleClaim}
              onSimulate={handleSimulateOtherVolunteer}
            />
          ))}
        </div>
      )}
    </section>
  )
}
