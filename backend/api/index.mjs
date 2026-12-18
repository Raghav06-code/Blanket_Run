import { randomUUID } from 'node:crypto'
import {
  GetCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { getClaims, hasRole, requireAuthenticated, requireRole } from './auth.mjs'
import { createDelivery } from './claim.mjs'
import { deliveryActions } from './delivery-actions.mjs'
import { db, tableName } from './db.mjs'
import { createFeedEvent, feedEventTransactionItem } from './feed-event.mjs'
import { errorResponse, HttpError, jsonResponse, parseJsonBody } from './http.mjs'
import { getMatches } from './matches.mjs'
import { patchRequest } from './requests.mjs'

const bundleStatuses = ['AVAILABLE', 'CLAIMED', 'PICKED_UP', 'DELIVERED']
const requestStatuses = ['OPEN', 'FULFILLED', 'CANCELLED']
const itemTypes = ['BLANKET', 'JACKET']
const urgencyLevels = [1, 2, 3]
const feedLimit = 100
const checkinErrorCodes = {
  400: 'INVALID_REQUEST',
  401: 'AUTHENTICATION_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'STATE_CHANGED',
}

function invalid(message) {
  throw new HttpError(400, message)
}

function checkinErrorResponse(error) {
  if (!(error instanceof HttpError)) {
    return jsonResponse(500, { code: 'INTERNAL_ERROR', message: 'Internal server error.' })
  }
  return jsonResponse(error.statusCode, {
    code: error.code ?? checkinErrorCodes[error.statusCode] ?? 'REQUEST_FAILED',
    message: error.message,
  })
}

function requireString(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalid(`${field} is required.`)
  }
  return value.trim()
}

function validateNote(note) {
  if (note !== undefined && (typeof note !== 'string' || note.length > 500)) {
    invalid('note must be a string of 500 characters or fewer.')
  }
  return note?.trim() ?? ''
}

function validateItemType(itemType) {
  if (!itemTypes.includes(itemType)) invalid('itemType must be BLANKET or JACKET.')
}

function validatePositiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    invalid(`${field} must be a positive integer.`)
  }
}

async function getLocation(locationId) {
  const result = await db.send(new GetCommand({
    TableName: tableName('locations'),
    Key: { locationId },
  }))
  return result.Item
}

async function requireLocation(locationId, expectedType, label) {
  const location = await getLocation(locationId)
  if (!location || location.type !== expectedType) {
    invalid(`${label} must refer to an existing ${expectedType === 'SHELTER' ? 'shelter' : 'collection point'}.`)
  }
  return location
}

function requireOwnLocation(claims, locationId, label) {
  if (claims['custom:locationId'] !== locationId) {
    throw new HttpError(403, `You can only create records for your assigned ${label}.`)
  }
}

async function scanAll(table) {
  const items = []
  let lastEvaluatedKey

  do {
    const page = await db.send(new ScanCommand({
      TableName: tableName(table),
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    items.push(...(page.Items ?? []))
    lastEvaluatedKey = page.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return items
}

async function queryAll(input) {
  const items = []
  let lastEvaluatedKey

  do {
    const page = await db.send(new QueryCommand({
      ...input,
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    items.push(...(page.Items ?? []))
    lastEvaluatedKey = page.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return items
}

function queryByStatus(table, status) {
  return queryAll({
    TableName: tableName(table),
    IndexName: 'byStatus',
    KeyConditionExpression: '#s = :status',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':status': status },
    ScanIndexForward: false,
  })
}

async function listByStatus(table, status, statuses) {
  if (status !== undefined && !statuses.includes(status)) {
    invalid(`status must be one of: ${statuses.join(', ')}.`)
  }

  const selectedStatuses = status === undefined ? statuses : [status]
  const groups = await Promise.all(selectedStatuses.map((value) => queryByStatus(table, value)))
  return groups
    .flat()
    .sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
}

function decodePathId(encodedId) {
  try {
    return decodeURIComponent(encodedId)
  } catch {
    throw new HttpError(400, 'Path ID must be URL encoded.')
  }
}

function dynamicRoute(method, path) {
  const requestMatch = /^\/requests\/([^/]+)$/.exec(path)
  if (requestMatch) {
    return method === 'PATCH'
      ? { handler: (event) => patchRequest(event, decodePathId(requestMatch[1])) }
      : { allowedMethods: ['PATCH'] }
  }

  const deliveryMatch = /^\/deliveries\/([^/]+)\/(pickup|deliver|cancel|redirect)$/.exec(path)
  if (deliveryMatch) {
    if (method !== 'POST') return { allowedMethods: ['POST'] }

    const deliveryId = decodePathId(deliveryMatch[1])
    const handler = deliveryActions[deliveryMatch[2]]
    return handler ? { handler: (event) => handler(event, deliveryId) } : null
  }

  return null
}

async function listLocations() {
  return scanAll('locations')
}

async function listBundles(event) {
  return listByStatus('bundles', event.queryStringParameters?.status, bundleStatuses)
}

async function createBundle(event) {
  const claims = requireRole(event, ['hosts', 'admins'])
  const input = parseJsonBody(event)
  const collectionPointId = requireString(input.collectionPointId, 'collectionPointId')
  validateItemType(input.itemType)
  validatePositiveInteger(input.quantity, 'quantity')
  const note = validateNote(input.note)
  const collectionPoint = await requireLocation(collectionPointId, 'COLLECTION_POINT', 'collectionPointId')

  if (!hasRole(claims, 'admins')) {
    requireOwnLocation(claims, collectionPointId, 'collection point')
  }

  const createdAt = Date.now()
  const bundle = {
    bundleId: randomUUID(),
    collectionPointId,
    itemType: input.itemType,
    quantity: input.quantity,
    note,
    status: 'AVAILABLE',
    version: 1,
    createdAt,
  }
  const feedEvent = createFeedEvent(
    'BUNDLE_CREATED',
    `${bundle.quantity} ${bundle.itemType.toLowerCase()}${bundle.quantity === 1 ? '' : 's'} were added at ${collectionPoint.name}.`,
    'Collection point host',
  )

  await db.send(new TransactWriteCommand({
    TransactItems: [
      {
        ConditionCheck: {
          TableName: tableName('locations'),
          Key: { locationId: collectionPointId },
          ConditionExpression: '#type = :type',
          ExpressionAttributeNames: { '#type': 'type' },
          ExpressionAttributeValues: { ':type': 'COLLECTION_POINT' },
        },
      },
      {
        Put: {
          TableName: tableName('bundles'),
          Item: bundle,
          ConditionExpression: 'attribute_not_exists(bundleId)',
        },
      },
      feedEventTransactionItem(feedEvent),
    ],
  }))

  return jsonResponse(201, bundle)
}

async function listRequests(event) {
  return listByStatus('requests', event.queryStringParameters?.status, requestStatuses)
}

async function createRequest(event) {
  const claims = requireRole(event, ['shelters', 'admins'])
  const input = parseJsonBody(event)
  const shelterId = requireString(input.shelterId, 'shelterId')
  validateItemType(input.itemType)
  validatePositiveInteger(input.qtyNeeded, 'qtyNeeded')
  if (!urgencyLevels.includes(input.urgency)) invalid('urgency must be 1, 2, or 3.')
  const note = validateNote(input.note)
  const shelter = await requireLocation(shelterId, 'SHELTER', 'shelterId')

  if (!hasRole(claims, 'admins')) {
    requireOwnLocation(claims, shelterId, 'shelter')
  }

  const createdAt = Date.now()
  const request = {
    requestId: randomUUID(),
    shelterId,
    itemType: input.itemType,
    qtyNeeded: input.qtyNeeded,
    qtyOpen: input.qtyNeeded,
    qtyDelivered: 0,
    urgency: input.urgency,
    status: 'OPEN',
    version: 1,
    note,
    createdAt,
    updatedAt: createdAt,
  }
  const feedEvent = createFeedEvent(
    'REQUEST_CREATED',
    `${shelter.name} requested ${request.qtyNeeded} ${request.itemType.toLowerCase()}${request.qtyNeeded === 1 ? '' : 's'}.`,
    'Shelter',
  )

  await db.send(new TransactWriteCommand({
    TransactItems: [
      {
        ConditionCheck: {
          TableName: tableName('locations'),
          Key: { locationId: shelterId },
          ConditionExpression: '#type = :type',
          ExpressionAttributeNames: { '#type': 'type' },
          ExpressionAttributeValues: { ':type': 'SHELTER' },
        },
      },
      {
        Put: {
          TableName: tableName('requests'),
          Item: request,
          ConditionExpression: 'attribute_not_exists(requestId)',
        },
      },
      feedEventTransactionItem(feedEvent),
    ],
  }))

  return jsonResponse(201, request)
}

async function listFeed() {
  const result = await db.send(new QueryCommand({
    TableName: tableName('events'),
    KeyConditionExpression: '#feed = :feed',
    ExpressionAttributeNames: { '#feed': 'feed' },
    ExpressionAttributeValues: { ':feed': 'GLOBAL' },
    ScanIndexForward: false,
    Limit: feedLimit,
  }))
  return result.Items ?? []
}

async function listAllDeliveries(event) {
  requireRole(event, 'admins')
  const deliveries = await scanAll('deliveries')
  return deliveries.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
}

async function listMyDeliveries(event) {
  const claims = getClaims(event)
  if (hasRole(claims, 'admins')) return scanAll('deliveries')

  const items = await queryAll({
    TableName: tableName('deliveries'),
    IndexName: 'byVolunteer',
    KeyConditionExpression: '#volunteerId = :volunteerId',
    ExpressionAttributeNames: { '#volunteerId': 'volunteerId' },
    ExpressionAttributeValues: { ':volunteerId': claims.sub },
    ScanIndexForward: false,
  })
  return items
}

const routes = {
  'GET /locations': { handler: listLocations },
  'GET /bundles': { handler: listBundles },
  'POST /bundles': { handler: createBundle },
  'GET /requests': { handler: listRequests },
  'POST /requests': { handler: createRequest },
  'GET /matches': { handler: getMatches },
  'POST /deliveries': { handler: createDelivery, statusCode: 201 },
  'GET /deliveries': { handler: listAllDeliveries },
  'POST /checkin': { handler: deliveryActions.checkin },
  'GET /feed': { handler: listFeed },
  'GET /deliveries/mine': { handler: listMyDeliveries },
}

const allowedMethods = {
  '/locations': ['GET'],
  '/bundles': ['GET', 'POST'],
  '/requests': ['GET', 'POST'],
  '/matches': ['GET'],
  '/deliveries': ['GET', 'POST'],
  '/checkin': ['POST'],
  '/feed': ['GET'],
  '/deliveries/mine': ['GET'],
}

export async function handler(event) {
  const method = event?.requestContext?.http?.method?.toUpperCase()
  if (method === 'OPTIONS') return { statusCode: 200, body: '' }

  const path = event?.rawPath ?? event?.requestContext?.http?.path
  const isCheckinPath = path === '/checkin'

  try {
    if (!isCheckinPath) requireAuthenticated(event)

    if (typeof method !== 'string' || typeof path !== 'string') {
      throw new HttpError(400, 'Invalid API Gateway HTTP API event.')
    }
    if (isCheckinPath && method !== 'POST') {
      return jsonResponse(405, { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' }, { allow: 'POST' })
    }

    const route = routes[`${method} ${path}`] ?? dynamicRoute(method, path)
    if (route?.handler) {
      const response = await route.handler(event)
      return response && typeof response.statusCode === 'number'
        ? response
        : jsonResponse(route.statusCode ?? 200, response)
    }

    const methods = route?.allowedMethods ?? allowedMethods[path]
    if (methods) {
      return jsonResponse(405, { message: 'Method not allowed.' }, { allow: methods.join(', ') })
    }

    return jsonResponse(404, { message: 'Route not found.' })
  } catch (error) {
    if (error instanceof HttpError) {
      return isCheckinPath ? checkinErrorResponse(error) : errorResponse(error)
    }

    console.error(JSON.stringify({
      level: 'ERROR',
      message: 'Unhandled API error.',
      requestId: event?.requestContext?.requestId ?? null,
      method: method ?? null,
      path: path ?? null,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorMessage: error instanceof Error ? error.message : String(error),
    }))
    if (isCheckinPath) return checkinErrorResponse(error)
    return errorResponse(error)
  }
}
