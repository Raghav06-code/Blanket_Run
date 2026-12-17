import { distanceInKm } from './distance.js'

export function getRedirectOptions({
  requests,
  locations,
  currentRequestId,
  itemType,
  quantity,
  collectionPoint,
}) {
  const locationsById = new Map(locations.map((location) => [location.locationId, location]))

  return requests
    .filter((request) => (
      request.requestId !== currentRequestId
      && request.status === 'OPEN'
      && request.itemType === itemType
      && request.qtyOpen >= quantity
    ))
    .map((request) => {
      const shelter = locationsById.get(request.shelterId)
      return {
        request,
        shelter,
        distanceKm: shelter ? distanceInKm(collectionPoint, shelter) : null,
      }
    })
    .filter((option) => option.shelter)
    .sort((left, right) => (
      right.request.urgency - left.request.urgency
      || (left.distanceKm ?? Number.POSITIVE_INFINITY) - (right.distanceKm ?? Number.POSITIVE_INFINITY)
      || left.request.requestId.localeCompare(right.request.requestId)
    ))
}
