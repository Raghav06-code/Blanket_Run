import { distanceInKm } from '../utils/distance.js'

function itemLabel(itemType, quantity) {
  const name = itemType.toLowerCase()
  return `${name}${quantity === 1 ? '' : 's'}`
}

function makeWhyText(match, distanceKm) {
  const { bundle, request } = match
  const urgency = request.urgency === 3 ? 'High' : request.urgency === 2 ? 'Medium' : 'Lower'
  const quantityReason = bundle.quantity === request.qtyOpen
    ? `covers all ${request.qtyOpen} open ${itemLabel(bundle.itemType, request.qtyOpen)}`
    : `covers ${bundle.quantity} of ${request.qtyOpen} open ${itemLabel(bundle.itemType, request.qtyOpen)}`
  const distanceReason = distanceKm === null
    ? 'distance is not available'
    : distanceKm < 1
      ? `${Math.round(distanceKm * 1000)} m away`
      : `${distanceKm.toFixed(1)} km away`

  return `${urgency} urgency; ${quantityReason}; ${distanceReason}.`
}

export function rankMatches(matches = []) {
  return matches
    .filter((match) => (
      match?.bundle
      && match?.request
      && match?.collectionPoint
      && match?.shelter
      && match.bundle.status === 'AVAILABLE'
      && match.request.status === 'OPEN'
      && match.bundle.itemType === match.request.itemType
      && Number.isFinite(match.bundle.quantity)
      && Number.isFinite(match.request.qtyOpen)
      && match.bundle.quantity > 0
      && match.bundle.quantity <= match.request.qtyOpen
    ))
    .map((match) => {
      const distanceKm = distanceInKm(match.collectionPoint, match.shelter)
      const urgencyScore = match.request.urgency === 3 ? 45 : match.request.urgency === 2 ? 32 : 20
      const coverageScore = 35 * (match.bundle.quantity / match.request.qtyOpen)
      const distanceScore = distanceKm === null ? 0 : 20 * Math.max(0, 1 - distanceKm / 20)
      const score = Math.round(urgencyScore + coverageScore + distanceScore)

      return {
        ...match,
        distanceKm,
        score,
        why: makeWhyText(match, distanceKm),
      }
    })
    .sort((left, right) => (
      right.score - left.score
      || (left.distanceKm ?? Number.POSITIVE_INFINITY) - (right.distanceKm ?? Number.POSITIVE_INFINITY)
      || left.bundle.bundleId.localeCompare(right.bundle.bundleId)
    ))
}

export function formatDistance(distanceKm) {
  if (distanceKm === null) return 'Distance unavailable'
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} m`
  return `${distanceKm.toFixed(1)} km`
}
