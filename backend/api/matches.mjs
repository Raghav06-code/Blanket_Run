import {
  GetCommand,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { hasRole, requireRole } from './auth.mjs'
import { db, tableName } from './db.mjs'
import { HttpError } from './http.mjs'

const activeDeliveryStatuses = new Set(['CLAIMED', 'PICKED_UP'])
const urgencyScores = new Map([[1, 0.33], [2, 0.66], [3, 1]])
const urgencyLabels = new Map([[1, 'lower priority'], [2, 'medium priority'], [3, 'urgent']])
const earthRadiusKm = 6371
const matchLimit = 10

function requireQueryId(value, field) {
  if (value === undefined) return null
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, `${field} must be a non-empty ID.`)
  }
  return value.trim()
}

async function getItem(client, table, key) {
  const result = await client.send(new GetCommand({
    TableName: tableName(table),
    Key: key,
    ConsistentRead: true,
  }))
  return result.Item
}

async function queryByStatus(client, table, status) {
  const items = []
  let lastEvaluatedKey

  do {
    const result = await client.send(new QueryCommand({
      TableName: tableName(table),
      IndexName: 'byStatus',
      KeyConditionExpression: '#status = :status',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':status': status },
      ScanIndexForward: false,
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    items.push(...(result.Items ?? []))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return items
}

async function scanLocations(client) {
  const items = []
  let lastEvaluatedKey

  do {
    const result = await client.send(new ScanCommand({
      TableName: tableName('locations'),
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    items.push(...(result.Items ?? []))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return items
}

function validCoordinates(location) {
  return Number.isFinite(location?.lat)
    && location.lat >= -90
    && location.lat <= 90
    && Number.isFinite(location?.lng)
    && location.lng >= -180
    && location.lng <= 180
}

function distanceInKm(from, to) {
  if (!validCoordinates(from) || !validCoordinates(to)) return null

  const radians = (degrees) => degrees * Math.PI / 180
  const latitudeDifference = radians(to.lat - from.lat)
  const longitudeDifference = radians(to.lng - from.lng)
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(radians(from.lat))
    * Math.cos(radians(to.lat))
    * Math.sin(longitudeDifference / 2) ** 2
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

function roundToOneDecimal(value) {
  return Math.round(value * 10) / 10
}

function itemLabel(itemType, quantity) {
  const label = itemType.toLowerCase()
  return `${label}${quantity === 1 ? '' : 's'}`
}

function buildMatch(bundle, request, locationsById) {
  const collectionPoint = locationsById.get(bundle.collectionPointId)
  const shelter = locationsById.get(request.shelterId)
  if (collectionPoint?.type !== 'COLLECTION_POINT' || shelter?.type !== 'SHELTER') return null

  const distance = distanceInKm(collectionPoint, shelter)
  if (distance === null) return null

  const urgencyScore = urgencyScores.get(request.urgency)
  if (urgencyScore === undefined) return null

  const proximity = Math.max(0, 1 - distance / 25)
  const fit = bundle.quantity / request.qtyOpen
  // Score = 100 * (0.45 * urgencyScore + 0.35 * proximity + 0.20 * fit).
  const score = 100 * (0.45 * urgencyScore + 0.35 * proximity + 0.20 * fit)
  const distanceKm = roundToOneDecimal(distance)

  return {
    bundle,
    request,
    collectionPoint,
    shelter,
    distanceKm,
    score: roundToOneDecimal(score),
    why: `${shelter.name} needs ${bundle.quantity} ${itemLabel(bundle.itemType, bundle.quantity)} (${urgencyLabels.get(request.urgency)}), ${distanceKm.toFixed(1)} km away`,
    sortScore: score,
    sortDistance: distance,
  }
}

function compareMatches(left, right) {
  return right.sortScore - left.sortScore
    || left.sortDistance - right.sortDistance
    || left.bundle.bundleId.localeCompare(right.bundle.bundleId)
    || left.request.requestId.localeCompare(right.request.requestId)
}

export function createMatchesHandler({ client = db } = {}) {
  return async function getMatches(event) {
    const claims = requireRole(event, ['volunteers', 'admins'])
    const query = event.queryStringParameters ?? {}
    const forDeliveryId = requireQueryId(query.forDeliveryId, 'forDeliveryId')
    const excludeDeliveryId = requireQueryId(query.excludeDeliveryId, 'excludeDeliveryId')
    const excludedRequestIds = new Set()
    let deliveryForMatch = null

    async function getOwnedDelivery(deliveryId) {
      const delivery = await getItem(client, 'deliveries', { deliveryId })
      if (!delivery) throw new HttpError(404, 'Delivery not found.')
      if (delivery.volunteerId !== claims.sub && !hasRole(claims, 'admins')) {
        throw new HttpError(403, 'Only the volunteer who owns this delivery can view its matches.')
      }
      return delivery
    }

    if (forDeliveryId) {
      deliveryForMatch = await getOwnedDelivery(forDeliveryId)
      if (!activeDeliveryStatuses.has(deliveryForMatch.status)) {
        throw new HttpError(409, 'Only an active delivery can be matched to another request.')
      }
      excludedRequestIds.add(deliveryForMatch.requestId)
    }

    if (excludeDeliveryId) {
      const excludedDelivery = excludeDeliveryId === forDeliveryId
        ? deliveryForMatch
        : await getOwnedDelivery(excludeDeliveryId)
      excludedRequestIds.add(excludedDelivery.requestId)
    }

    const [bundles, requests, locations] = await Promise.all([
      deliveryForMatch
        ? Promise.resolve([])
        : queryByStatus(client, 'bundles', 'AVAILABLE'),
      queryByStatus(client, 'requests', 'OPEN'),
      scanLocations(client),
    ])
    const candidateBundles = bundles.filter((bundle) => (
      bundle.status === 'AVAILABLE'
      && Number.isSafeInteger(bundle.quantity)
      && bundle.quantity > 0
    ))

    if (deliveryForMatch) {
      const bundle = await getItem(client, 'bundles', { bundleId: deliveryForMatch.bundleId })
      if (!bundle) throw new HttpError(404, 'Bundle not found.')
      if (!activeDeliveryStatuses.has(bundle.status)
        || bundle.claimedBy !== deliveryForMatch.volunteerId
        || bundle.quantity !== deliveryForMatch.qty) {
        throw new HttpError(409, 'This delivery no longer has an active bundle to match.')
      }
      candidateBundles.push(bundle)
    }

    const locationsById = new Map(locations.map((location) => [location.locationId, location]))
    const matches = []
    for (const bundle of candidateBundles) {
      for (const request of requests) {
        if (excludedRequestIds.has(request.requestId)
          || request.status !== 'OPEN'
          || request.itemType !== bundle.itemType
          || !Number.isSafeInteger(request.qtyOpen)
          || request.qtyOpen <= 0
          || request.qtyOpen < bundle.quantity) {
          continue
        }

        const match = buildMatch(bundle, request, locationsById)
        if (match) matches.push(match)
      }
    }

    return matches
      .sort(compareMatches)
      .slice(0, matchLimit)
      .map(({ sortScore, sortDistance, ...match }) => match)
  }
}

export const getMatches = createMatchesHandler()
