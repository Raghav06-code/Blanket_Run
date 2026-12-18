import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { requireRole } from './auth.mjs'
import { db, tableName } from './db.mjs'
import { createFeedEvent, writeFeedEvent } from './feed-event.mjs'
import { HttpError, jsonResponse, parseJsonBody } from './http.mjs'

const activeStatuses = ['CLAIMED', 'PICKED_UP']

function validId(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, `${label} is required.`)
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

function throwTransactionConflict(error, messages) {
  if (error?.name === 'TransactionCanceledException') {
    const reasons = error.CancellationReasons ?? []
    const failedIndex = reasons.findIndex((reason) => reason.Code === 'ConditionalCheckFailed')
    if (failedIndex >= 0 && messages[failedIndex]) {
      throw new HttpError(409, messages[failedIndex])
    }
  }
  throw error
}

async function transact(client, items, messages, onTransactionCanceled) {
  try {
    await client.send(new TransactWriteCommand({ TransactItems: items }))
  } catch (error) {
    if (error?.name === 'TransactionCanceledException' && onTransactionCanceled) {
      throw onTransactionCanceled()
    }
    throwTransactionConflict(error, messages)
  }
}

async function findActiveClaim(client, volunteerId, bundleId) {
  let lastEvaluatedKey
  do {
    const result = await client.send(new QueryCommand({
      TableName: tableName('deliveries'),
      IndexName: 'byVolunteer',
      KeyConditionExpression: '#volunteerId = :volunteerId',
      FilterExpression: 'bundleId = :bundleId AND #s IN (:claimed, :pickedUp)',
      ExpressionAttributeNames: {
        '#volunteerId': 'volunteerId',
        '#s': 'status',
      },
      ExpressionAttributeValues: {
        ':volunteerId': volunteerId,
        ':bundleId': bundleId,
        ':claimed': 'CLAIMED',
        ':pickedUp': 'PICKED_UP',
      },
      ScanIndexForward: false,
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    const delivery = result.Items?.[0]
    if (delivery) return delivery
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)
  return undefined
}

function createCheckinError(statusCode, code, message) {
  const error = new HttpError(statusCode, message)
  error.code = code
  return error
}

function checkinErrorResponse(error) {
  const defaultCodes = {
    400: 'INVALID_REQUEST',
    401: 'AUTHENTICATION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'STATE_CHANGED',
  }
  return jsonResponse(error.statusCode, {
    code: error.code ?? defaultCodes[error.statusCode] ?? 'REQUEST_FAILED',
    message: error.message,
  })
}

export function createDeliveryActionHandlers({
  client = db,
  feedWriter = writeFeedEvent,
  now = Date.now,
} = {}) {
  async function getOwnedDelivery(event, deliveryId) {
    const claims = requireRole(event, 'volunteers')
    const delivery = await getItem(client, 'deliveries', { deliveryId })
    if (!delivery) throw new HttpError(404, 'Delivery not found.')
    if (delivery.volunteerId !== claims.sub) {
      throw new HttpError(403, 'Only the volunteer who owns this delivery can update it.')
    }
    return { claims, delivery }
  }

  async function performPickup(claims, delivery, { viaQr = false, timestamp = now() } = {}) {
    if (delivery.status !== 'CLAIMED') {
      throw viaQr
        ? createCheckinError(409, 'STATE_CHANGED', 'This pickup just changed. Refresh and try again.')
        : new HttpError(409, 'Only a claimed delivery can be picked up.')
    }
    if (delivery.needsReview) {
      throw viaQr
        ? createCheckinError(
          409,
          'NEEDS_REVIEW',
          'The shelter changed this request. Review the run before picking up.',
        )
        : new HttpError(409, 'Review this delivery before continuing.')
    }
    if (viaQr && typeof delivery.claimExpiresAt === 'number' && delivery.claimExpiresAt < timestamp) {
      throw createCheckinError(409, 'CLAIM_EXPIRED', 'This claim has expired.')
    }

    const bundle = await getItem(client, 'bundles', { bundleId: delivery.bundleId })
    if (!bundle) {
      throw viaQr
        ? createCheckinError(404, 'BUNDLE_NOT_FOUND', 'Bundle not found.')
        : new HttpError(404, 'Bundle not found.')
    }
    if (bundle.status !== 'CLAIMED' || bundle.claimedBy !== claims.sub) {
      throw viaQr
        ? createCheckinError(409, 'STATE_CHANGED', 'This pickup just changed. Refresh and try again.')
        : new HttpError(409, 'This bundle is no longer assigned to you.')
    }

    const deliveryUpdate = viaQr
      ? 'SET #status = :nextStatus, updatedAt = :updatedAt, pickedUpAt = :pickedUpAt, checkedInVia = :checkedInVia'
      : 'SET #status = :nextStatus, updatedAt = :updatedAt'
    const deliveryValues = {
      ':nextStatus': 'PICKED_UP',
      ':expectedStatus': 'CLAIMED',
      ':volunteerId': claims.sub,
      ':needsReview': false,
      ':updatedAt': timestamp,
      ...(viaQr ? { ':pickedUpAt': timestamp, ':checkedInVia': 'QR' } : {}),
    }

    await transact(client, [
      {
        Update: {
          TableName: tableName('deliveries'),
          Key: { deliveryId: delivery.deliveryId },
          UpdateExpression: deliveryUpdate,
          ConditionExpression: '#status = :expectedStatus AND volunteerId = :volunteerId AND needsReview = :needsReview',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: deliveryValues,
        },
      },
      {
        Update: {
          TableName: tableName('bundles'),
          Key: { bundleId: delivery.bundleId },
          UpdateExpression: 'SET #status = :nextStatus, updatedAt = :updatedAt ADD #version :one',
          ConditionExpression: '#status = :expectedStatus AND claimedBy = :volunteerId',
          ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
          ExpressionAttributeValues: {
            ':nextStatus': 'PICKED_UP',
            ':expectedStatus': 'CLAIMED',
            ':volunteerId': claims.sub,
            ':updatedAt': timestamp,
            ':one': 1,
          },
        },
      },
    ], [
      'This delivery changed before pickup.',
      'This bundle is no longer assigned to you.',
    ], viaQr
      ? () => createCheckinError(
        409,
        'STATE_CHANGED',
        'This pickup just changed. Refresh and try again.',
      )
      : undefined)

    const updatedDelivery = {
      ...delivery,
      status: 'PICKED_UP',
      updatedAt: timestamp,
      ...(viaQr ? { pickedUpAt: timestamp, checkedInVia: 'QR' } : {}),
    }
    if (viaQr) {
      const emailPrefix = typeof claims.email === 'string'
        ? claims.email.split('@')[0] || claims.sub
        : claims.sub
      await feedWriter(createFeedEvent(
        'DELIVERY_PICKED_UP',
        `${emailPrefix} checked in bundle ${delivery.bundleId} by QR`,
        emailPrefix,
      ))
    } else {
      await feedWriter(createFeedEvent(
        'DELIVERY_PICKED_UP',
        `A volunteer picked up ${delivery.qty} ${bundle.itemType.toLowerCase()}${delivery.qty === 1 ? '' : 's'}.`,
        'Volunteer',
      ))
    }
    return updatedDelivery
  }

  async function pickup(event, pathId) {
    const deliveryId = validId(pathId, 'Delivery ID')
    const { claims, delivery } = await getOwnedDelivery(event, deliveryId)
    return performPickup(claims, delivery)
  }

  async function checkin(event) {
    try {
      const claims = requireRole(event, ['volunteers', 'admins'])
      if (typeof event.body !== 'string' || event.body.length === 0) {
        throw createCheckinError(400, 'BUNDLE_ID_REQUIRED', 'bundleId is required.')
      }

      const input = parseJsonBody(event)
      if (typeof input.bundleId !== 'string' || input.bundleId.trim().length === 0) {
        throw createCheckinError(400, 'BUNDLE_ID_REQUIRED', 'bundleId is required.')
      }
      const bundleId = input.bundleId.trim()
      const indexedDelivery = await findActiveClaim(client, claims.sub, bundleId)
      if (!indexedDelivery) {
        throw createCheckinError(404, 'NO_ACTIVE_CLAIM', 'You have not claimed this bundle.')
      }
      const delivery = await getItem(client, 'deliveries', { deliveryId: indexedDelivery.deliveryId })
      if (!delivery || delivery.volunteerId !== claims.sub || delivery.bundleId !== bundleId
        || !activeStatuses.includes(delivery.status)) {
        throw createCheckinError(404, 'NO_ACTIVE_CLAIM', 'You have not claimed this bundle.')
      }
      if (delivery.status === 'PICKED_UP') {
        return jsonResponse(200, {
          deliveryId: delivery.deliveryId,
          status: 'PICKED_UP',
          alreadyCheckedIn: true,
        })
      }
      const updatedDelivery = await performPickup(claims, delivery, { viaQr: true })
      return jsonResponse(200, {
        deliveryId: updatedDelivery.deliveryId,
        status: 'PICKED_UP',
        alreadyCheckedIn: false,
        pickedUpAt: updatedDelivery.pickedUpAt,
        checkedInVia: updatedDelivery.checkedInVia,
      })
    } catch (error) {
      if (!(error instanceof HttpError)) throw error
      return checkinErrorResponse(error)
    }
  }

  async function deliver(event, pathId) {
    const deliveryId = validId(pathId, 'Delivery ID')
    const { claims, delivery } = await getOwnedDelivery(event, deliveryId)
    if (delivery.status !== 'PICKED_UP') {
      throw new HttpError(409, 'Only a picked-up delivery can be marked delivered.')
    }
    if (delivery.needsReview) {
      throw new HttpError(409, 'Review this delivery before continuing.')
    }

    const [bundle, request] = await Promise.all([
      getItem(client, 'bundles', { bundleId: delivery.bundleId }),
      getItem(client, 'requests', { requestId: delivery.requestId }),
    ])
    if (!bundle) throw new HttpError(404, 'Bundle not found.')
    if (!request) throw new HttpError(404, 'Request not found.')
    if (bundle.status !== 'PICKED_UP' || bundle.claimedBy !== claims.sub) {
      throw new HttpError(409, 'This bundle is no longer assigned to you.')
    }
    if (request.status !== 'OPEN') {
      throw new HttpError(409, 'This shelter request is no longer open.')
    }

    const timestamp = now()
    await transact(client, [
      {
        Update: {
          TableName: tableName('deliveries'),
          Key: { deliveryId },
          UpdateExpression: 'SET #status = :nextStatus, updatedAt = :updatedAt',
          ConditionExpression: '#status = :expectedStatus AND volunteerId = :volunteerId AND needsReview = :needsReview',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':nextStatus': 'DELIVERED',
            ':expectedStatus': 'PICKED_UP',
            ':volunteerId': claims.sub,
            ':needsReview': false,
            ':updatedAt': timestamp,
          },
        },
      },
      {
        Update: {
          TableName: tableName('bundles'),
          Key: { bundleId: delivery.bundleId },
          UpdateExpression: 'SET #status = :nextStatus, updatedAt = :updatedAt ADD #version :one',
          ConditionExpression: '#status = :expectedStatus AND claimedBy = :volunteerId',
          ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
          ExpressionAttributeValues: {
            ':nextStatus': 'DELIVERED',
            ':expectedStatus': 'PICKED_UP',
            ':volunteerId': claims.sub,
            ':updatedAt': timestamp,
            ':one': 1,
          },
        },
      },
      {
        Update: {
          TableName: tableName('requests'),
          Key: { requestId: delivery.requestId },
          UpdateExpression: 'SET updatedAt = :updatedAt ADD #qtyDelivered :quantity, #version :one',
          ConditionExpression: '#status = :open',
          ExpressionAttributeNames: { '#status': 'status', '#qtyDelivered': 'qtyDelivered', '#version': 'version' },
          ExpressionAttributeValues: {
            ':open': 'OPEN',
            ':quantity': delivery.qty,
            ':one': 1,
            ':updatedAt': timestamp,
          },
        },
      },
    ], [
      'This delivery changed before it could be completed.',
      'This bundle is no longer assigned to you.',
      'This shelter request is no longer open.',
    ])

    let fulfilled = false
    try {
      const result = await client.send(new UpdateCommand({
        TableName: tableName('requests'),
        Key: { requestId: delivery.requestId },
        UpdateExpression: 'SET #status = :fulfilled, updatedAt = :updatedAt ADD #version :one',
        ConditionExpression: '#status = :open AND #qtyDelivered >= #qtyNeeded',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#qtyDelivered': 'qtyDelivered',
          '#qtyNeeded': 'qtyNeeded',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':fulfilled': 'FULFILLED',
          ':open': 'OPEN',
          ':updatedAt': timestamp,
          ':one': 1,
        },
        ReturnValues: 'ALL_NEW',
      }))
      fulfilled = result.Attributes?.status === 'FULFILLED'
    } catch (error) {
      if (error?.name !== 'ConditionalCheckFailedException') throw error
    }

    const updatedDelivery = { ...delivery, status: 'DELIVERED', updatedAt: timestamp }
    await feedWriter(createFeedEvent(
      'DELIVERY_DELIVERED',
      `A volunteer delivered ${delivery.qty} ${bundle.itemType.toLowerCase()}${delivery.qty === 1 ? '' : 's'}.`,
      'Volunteer',
    ))
    if (fulfilled) {
      await feedWriter(createFeedEvent('REQUEST_FULFILLED', 'A shelter request was fulfilled.', 'Shelter'))
    }
    return updatedDelivery
  }

  async function cancel(event, pathId) {
    const deliveryId = validId(pathId, 'Delivery ID')
    const { claims, delivery } = await getOwnedDelivery(event, deliveryId)
    if (!activeStatuses.includes(delivery.status)) {
      throw new HttpError(409, 'Only an active delivery can be returned.')
    }

    const [bundle, request] = await Promise.all([
      getItem(client, 'bundles', { bundleId: delivery.bundleId }),
      getItem(client, 'requests', { requestId: delivery.requestId }),
    ])
    if (!bundle) throw new HttpError(404, 'Bundle not found.')
    if (!request) throw new HttpError(404, 'Request not found.')
    if (!activeStatuses.includes(bundle.status) || bundle.claimedBy !== claims.sub) {
      throw new HttpError(409, 'This bundle is no longer assigned to you.')
    }

    const timestamp = now()
    await transact(client, [
      {
        Update: {
          TableName: tableName('deliveries'),
          Key: { deliveryId },
          UpdateExpression: 'SET #status = :cancelled, needsReview = :noReview, reviewReason = :noReason, updatedAt = :updatedAt',
          ConditionExpression: '#status IN (:claimed, :pickedUp) AND volunteerId = :volunteerId',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':cancelled': 'CANCELLED',
            ':claimed': 'CLAIMED',
            ':pickedUp': 'PICKED_UP',
            ':volunteerId': claims.sub,
            ':noReview': false,
            ':noReason': null,
            ':updatedAt': timestamp,
          },
        },
      },
      {
        Update: {
          TableName: tableName('bundles'),
          Key: { bundleId: delivery.bundleId },
          UpdateExpression: 'SET #status = :available, updatedAt = :updatedAt REMOVE claimedBy, claimExpiresAt ADD #version :one',
          ConditionExpression: '#status IN (:claimed, :pickedUp) AND claimedBy = :volunteerId',
          ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
          ExpressionAttributeValues: {
            ':available': 'AVAILABLE',
            ':claimed': 'CLAIMED',
            ':pickedUp': 'PICKED_UP',
            ':volunteerId': claims.sub,
            ':updatedAt': timestamp,
            ':one': 1,
          },
        },
      },
      {
        Update: {
          TableName: tableName('requests'),
          Key: { requestId: delivery.requestId },
          UpdateExpression: 'SET #qtyOpen = #qtyOpen + :quantity, updatedAt = :updatedAt ADD #version :one',
          ConditionExpression: '#version = :requestVersion AND #status IN (:open, :cancelled)',
          ExpressionAttributeNames: { '#qtyOpen': 'qtyOpen', '#version': 'version', '#status': 'status' },
          ExpressionAttributeValues: {
            ':quantity': delivery.qty,
            ':updatedAt': timestamp,
            ':one': 1,
            ':requestVersion': request.version,
            ':open': 'OPEN',
            ':cancelled': 'CANCELLED',
          },
        },
      },
    ], [
      'This delivery is no longer active.',
      'This bundle is no longer assigned to you.',
      "This shelter's request just changed. Please review.",
    ])

    const updatedDelivery = {
      ...delivery,
      status: 'CANCELLED',
      needsReview: false,
      reviewReason: null,
      updatedAt: timestamp,
    }
    await feedWriter(createFeedEvent(
      'DELIVERY_CANCELLED',
      `A volunteer returned ${delivery.qty} ${bundle.itemType.toLowerCase()}${delivery.qty === 1 ? '' : 's'}.`,
      'Volunteer',
    ))
    return updatedDelivery
  }

  async function redirect(event, pathId) {
    const deliveryId = validId(pathId, 'Delivery ID')
    const claims = requireRole(event, 'volunteers')
    const input = parseJsonBody(event)
    const newRequestId = validId(input.newRequestId, 'newRequestId')
    const delivery = await getItem(client, 'deliveries', { deliveryId })
    if (!delivery) throw new HttpError(404, 'Delivery not found.')
    if (delivery.volunteerId !== claims.sub) {
      throw new HttpError(403, 'Only the volunteer who owns this delivery can update it.')
    }
    if (!activeStatuses.includes(delivery.status)) {
      throw new HttpError(409, 'Only an active delivery can be redirected.')
    }
    if (newRequestId === delivery.requestId) {
      throw new HttpError(400, 'Choose a different request for the redirect.')
    }

    const [bundle, oldRequest, newRequest] = await Promise.all([
      getItem(client, 'bundles', { bundleId: delivery.bundleId }),
      getItem(client, 'requests', { requestId: delivery.requestId }),
      getItem(client, 'requests', { requestId: newRequestId }),
    ])
    if (!bundle) throw new HttpError(404, 'Bundle not found.')
    if (!oldRequest) throw new HttpError(404, 'Original request not found.')
    if (!newRequest) throw new HttpError(404, 'New request not found.')
    if (!activeStatuses.includes(bundle.status) || bundle.claimedBy !== claims.sub) {
      throw new HttpError(409, 'This bundle is no longer assigned to you.')
    }
    if (newRequest.status !== 'OPEN'
      || newRequest.itemType !== bundle.itemType
      || newRequest.qtyOpen < delivery.qty) {
      throw new HttpError(409, 'The new request cannot accept this delivery.')
    }

    const timestamp = now()
    await transact(client, [
      {
        Update: {
          TableName: tableName('deliveries'),
          Key: { deliveryId },
          UpdateExpression: 'SET requestId = :newRequestId, requestVersionAtClaim = :newVersion, needsReview = :noReview, reviewReason = :noReason, updatedAt = :updatedAt',
          ConditionExpression: '#status IN (:claimed, :pickedUp) AND volunteerId = :volunteerId AND requestId = :oldRequestId',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':newRequestId': newRequestId,
            ':newVersion': newRequest.version,
            ':noReview': false,
            ':noReason': null,
            ':updatedAt': timestamp,
            ':claimed': 'CLAIMED',
            ':pickedUp': 'PICKED_UP',
            ':volunteerId': claims.sub,
            ':oldRequestId': delivery.requestId,
          },
        },
      },
      {
        Update: {
          TableName: tableName('requests'),
          Key: { requestId: delivery.requestId },
          UpdateExpression: 'SET #qtyOpen = #qtyOpen + :quantity, updatedAt = :updatedAt ADD #version :one',
          ConditionExpression: '#version = :requestVersion AND #status IN (:open, :cancelled)',
          ExpressionAttributeNames: { '#qtyOpen': 'qtyOpen', '#version': 'version', '#status': 'status' },
          ExpressionAttributeValues: {
            ':quantity': delivery.qty,
            ':updatedAt': timestamp,
            ':one': 1,
            ':requestVersion': oldRequest.version,
            ':open': 'OPEN',
            ':cancelled': 'CANCELLED',
          },
        },
      },
      {
        Update: {
          TableName: tableName('requests'),
          Key: { requestId: newRequestId },
          UpdateExpression: 'SET #qtyOpen = #qtyOpen - :quantity, updatedAt = :updatedAt ADD #version :one',
          ConditionExpression: '#status = :open AND #qtyOpen >= :quantity AND #version = :requestVersion AND #itemType = :itemType',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#qtyOpen': 'qtyOpen',
            '#version': 'version',
            '#itemType': 'itemType',
          },
          ExpressionAttributeValues: {
            ':open': 'OPEN',
            ':quantity': delivery.qty,
            ':requestVersion': newRequest.version,
            ':itemType': bundle.itemType,
            ':updatedAt': timestamp,
            ':one': 1,
          },
        },
      },
    ], [
      'This delivery is no longer active.',
      "This shelter's request just changed. Please review.",
      'The new request changed and can no longer accept this delivery.',
    ])

    const updatedDelivery = {
      ...delivery,
      requestId: newRequestId,
      requestVersionAtClaim: newRequest.version,
      needsReview: false,
      reviewReason: null,
      updatedAt: timestamp,
    }
    await feedWriter(createFeedEvent(
      'DELIVERY_REDIRECTED',
      'A volunteer redirected a delivery to another shelter.',
      'Volunteer',
    ))
    return updatedDelivery
  }

  return { pickup, checkin, deliver, cancel, redirect }
}

export const deliveryActions = createDeliveryActionHandlers()
