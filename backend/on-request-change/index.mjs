import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns'
import {
  DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { unmarshall } from '@aws-sdk/util-dynamodb'

const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION
const documentClient = DynamoDBDocumentClient.from(
  new DynamoDBClient(region ? { region } : {}),
  { marshallOptions: { removeUndefinedValues: true } },
)
const snsClient = new SNSClient(region ? { region } : {})
const activeStatuses = new Set(['CLAIMED', 'PICKED_UP'])
let lastFeedTimestamp = 0

function requiredEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required environment variable ${name}.`)
  return value
}

function significantReason(oldRequest, newRequest) {
  const changes = []
  if (oldRequest.status !== 'CANCELLED' && newRequest.status === 'CANCELLED') {
    changes.push('the shelter cancelled this request')
  }
  if (oldRequest.itemType !== newRequest.itemType) {
    changes.push(`the requested item type changed to ${newRequest.itemType ?? 'an unknown type'}`)
  }
  if (typeof newRequest.qtyOpen === 'number' && newRequest.qtyOpen < 0) {
    changes.push('the request has an invalid negative open quantity')
  }
  if (changes.length === 0) return null

  return `Please review this delivery because ${changes.join(' and ')}. Choose another open request or return the bundle.`
}

function feedEvent(message, now) {
  const ts = Math.max(now(), lastFeedTimestamp + 1)
  lastFeedTimestamp = ts
  return {
    feed: 'GLOBAL',
    ts,
    type: 'DELIVERY_REVIEW_REQUIRED',
    message,
    actor: 'System',
  }
}

async function queryActiveDeliveries(client, requestId) {
  const deliveries = []
  let lastEvaluatedKey

  do {
    const result = await client.send(new QueryCommand({
      TableName: requiredEnv('DELIVERIES_TABLE'),
      IndexName: 'byRequest',
      KeyConditionExpression: '#requestId = :requestId',
      ExpressionAttributeNames: { '#requestId': 'requestId' },
      ExpressionAttributeValues: { ':requestId': requestId },
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    deliveries.push(...(result.Items ?? []))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return deliveries.filter((delivery) => activeStatuses.has(delivery.status))
}

function isAlreadyHandled(error) {
  return error?.name === 'TransactionCanceledException'
    && error.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed'
}

export function createRequestChangeHandler({
  client = documentClient,
  publisher = snsClient,
  now = Date.now,
  log = console.log,
} = {}) {
  async function flagDelivery(delivery, requestId, eventId, reason) {
    const timestamp = now()
    const eventMessage = `A delivery needs review after a shelter request changed. ${reason}`
    const event = feedEvent(eventMessage, now)
    const topicArn = requiredEnv('TOPIC_ARN')

    try {
      await client.send(new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: requiredEnv('DELIVERIES_TABLE'),
              Key: { deliveryId: delivery.deliveryId },
              UpdateExpression: 'SET needsReview = :true, reviewReason = :reason, reviewEventId = :eventId, updatedAt = :updatedAt',
              ConditionExpression: '#status IN (:claimed, :pickedUp) AND (attribute_not_exists(reviewEventId) OR reviewEventId <> :eventId)',
              ExpressionAttributeNames: { '#status': 'status' },
              ExpressionAttributeValues: {
                ':true': true,
                ':reason': reason,
                ':eventId': eventId,
                ':updatedAt': timestamp,
                ':claimed': 'CLAIMED',
                ':pickedUp': 'PICKED_UP',
              },
            },
          },
          {
            Put: {
              TableName: requiredEnv('EVENTS_TABLE'),
              Item: event,
              ConditionExpression: 'attribute_not_exists(#feed) AND attribute_not_exists(#ts)',
              ExpressionAttributeNames: { '#feed': 'feed', '#ts': 'ts' },
            },
          },
        ],
      }))
    } catch (error) {
      if (isAlreadyHandled(error)) {
        log(JSON.stringify({
          level: 'INFO',
          message: 'Request-change record was already applied to the delivery.',
          requestId,
          deliveryId: delivery.deliveryId,
        }))
        return false
      }
      throw error
    }

    await publisher.send(new PublishCommand({
      TopicArn: topicArn,
      Subject: 'Blanket Run delivery needs review',
      Message: `A shelter request changed after you claimed a delivery. Please review delivery ${delivery.deliveryId} in Blanket Run. ${reason}`,
    }))
    log(JSON.stringify({
      level: 'INFO',
      message: 'Delivery flagged for review and notification published.',
      requestId,
      deliveryId: delivery.deliveryId,
    }))
    return true
  }

  return async function handler(event) {
    if (!Array.isArray(event?.Records)) {
      throw new TypeError('DynamoDB Streams event must contain a Records array.')
    }

    let flagged = 0
    for (const record of event.Records) {
      if (record.eventName !== 'MODIFY') continue
      const oldImage = record.dynamodb?.OldImage
      const newImage = record.dynamodb?.NewImage
      if (!oldImage || !newImage) {
        throw new Error(`MODIFY stream record ${record.eventID ?? 'without an event ID'} requires OldImage and NewImage.`)
      }

      const oldRequest = unmarshall(oldImage)
      const newRequest = unmarshall(newImage)
      const reason = significantReason(oldRequest, newRequest)
      if (!reason) continue
      const eventId = record.eventID
      if (typeof eventId !== 'string' || eventId.length === 0) {
        throw new Error('MODIFY stream record has no eventID for idempotency.')
      }

      const requestId = newRequest.requestId
      if (typeof requestId !== 'string' || requestId.length === 0) {
        throw new Error(`MODIFY stream record ${record.eventID ?? 'without an event ID'} has no requestId.`)
      }

      const deliveries = await queryActiveDeliveries(client, requestId)
      for (const delivery of deliveries) {
        if (typeof delivery.deliveryId !== 'string' || !delivery.deliveryId) {
          throw new Error(`Active delivery for request ${requestId} has no deliveryId.`)
        }
        if (await flagDelivery(delivery, requestId, eventId, reason)) flagged += 1
      }
    }

    return { flagged }
  }
}

export const handler = createRequestChangeHandler()
