import { randomUUID } from 'node:crypto'
import {
  GetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { requireRole } from './auth.mjs'
import { db, tableName } from './db.mjs'
import { createFeedEvent, writeFeedEvent } from './feed-event.mjs'
import { HttpError, parseJsonBody } from './http.mjs'

const claimDurationMs = 2 * 60 * 60 * 1000
const maxTransactionAttempts = 5

function wait(durationMs) {
  return new Promise((resolve) => setTimeout(resolve, durationMs))
}

function requireId(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, `${field} is required.`)
  }
  return value.trim()
}

function conflictMessage(error) {
  if (error?.name !== 'TransactionCanceledException') return null

  const reasons = error.CancellationReasons ?? []
  if (reasons[0]?.Code === 'ConditionalCheckFailed') {
    return { message: 'Someone just claimed this bundle.', retryable: false }
  }
  if (reasons[1]?.Code === 'ConditionalCheckFailed') {
    return { message: "This shelter's request just changed. Please review.", retryable: false }
  }
  if (reasons.some((reason) => reason?.Code === 'TransactionConflict')) {
    return { message: 'Someone just claimed this bundle.', retryable: true }
  }
  return null
}

export function createClaimHandler({
  client = db,
  feedWriter = writeFeedEvent,
  now = Date.now,
  createId = randomUUID,
} = {}) {
  return async function createDelivery(event) {
    const claims = requireRole(event, ['volunteers', 'admins'])
    const input = parseJsonBody(event)
    const bundleId = requireId(input.bundleId, 'bundleId')
    const requestId = requireId(input.requestId, 'requestId')
    const [bundleResult, requestResult] = await Promise.all([
      client.send(new GetCommand({
        TableName: tableName('bundles'),
        Key: { bundleId },
      })),
      client.send(new GetCommand({
        TableName: tableName('requests'),
        Key: { requestId },
      })),
    ])
    const bundle = bundleResult.Item
    const request = requestResult.Item

    if (!bundle) throw new HttpError(404, 'Bundle not found.')
    if (!request) throw new HttpError(404, 'Request not found.')
    if (bundle.itemType !== request.itemType) {
      throw new HttpError(422, 'The bundle and shelter request need different item types.')
    }
    if (bundle.status !== 'AVAILABLE') {
      throw new HttpError(409, 'Someone just claimed this bundle.')
    }
    if (!Number.isSafeInteger(bundle.quantity) || !Number.isSafeInteger(request.qtyOpen)
      || bundle.quantity <= 0 || request.qtyOpen < 0 || bundle.quantity > request.qtyOpen) {
      throw new HttpError(422, "The bundle is larger than the request's remaining need.")
    }

    const timestamp = now()
    const claimExpiresAt = timestamp + claimDurationMs
    const delivery = {
      deliveryId: createId(),
      bundleId,
      requestId,
      volunteerId: claims.sub,
      qty: bundle.quantity,
      status: 'CLAIMED',
      requestVersionAtClaim: request.version,
      needsReview: false,
      reviewReason: null,
      claimExpiresAt,
      createdAt: timestamp,
      updatedAt: timestamp,
    }

    const transactItems = [
      {
        Update: {
          TableName: tableName('bundles'),
          Key: { bundleId },
          UpdateExpression: 'SET #status = :claimed, claimedBy = :volunteerId, claimExpiresAt = :expiresAt, #version = #version + :one',
          ConditionExpression: '#status = :available AND #quantity = :quantity',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#quantity': 'quantity',
            '#version': 'version',
          },
          ExpressionAttributeValues: {
            ':claimed': 'CLAIMED',
            ':available': 'AVAILABLE',
            ':volunteerId': claims.sub,
            ':expiresAt': claimExpiresAt,
            ':quantity': bundle.quantity,
            ':one': 1,
          },
        },
      },
      {
        Update: {
          TableName: tableName('requests'),
          Key: { requestId },
          UpdateExpression: 'SET #qtyOpen = #qtyOpen - :quantity, #version = #version + :one, updatedAt = :updatedAt',
          ConditionExpression: '#status = :open AND #qtyOpen >= :quantity AND #version = :requestVersion',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#qtyOpen': 'qtyOpen',
            '#version': 'version',
          },
          ExpressionAttributeValues: {
            ':open': 'OPEN',
            ':quantity': bundle.quantity,
            ':requestVersion': request.version,
            ':one': 1,
            ':updatedAt': timestamp,
          },
        },
      },
      {
        Put: {
          TableName: tableName('deliveries'),
          Item: delivery,
        },
      },
    ]

    for (let attempt = 0; attempt < maxTransactionAttempts; attempt += 1) {
      try {
        await client.send(new TransactWriteCommand({ TransactItems: transactItems }))
        break
      } catch (error) {
        const conflict = conflictMessage(error)
        if (!conflict) throw error
        if (!conflict.retryable) throw new HttpError(409, conflict.message)
        if (attempt === maxTransactionAttempts - 1) {
          throw new HttpError(409, 'Someone just claimed this bundle.')
        }

        const maxDelayMs = Math.min(250, 25 * (2 ** attempt))
        await wait(Math.floor(Math.random() * maxDelayMs))
      }
    }

    await feedWriter(createFeedEvent(
      'DELIVERY_CLAIMED',
      `A volunteer claimed ${delivery.qty} ${bundle.itemType.toLowerCase()}${delivery.qty === 1 ? '' : 's'}.`,
      'Volunteer',
    ))

    return delivery
  }
}

export const createDelivery = createClaimHandler()
