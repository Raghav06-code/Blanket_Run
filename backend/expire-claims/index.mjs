import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  ScanCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'

const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION
const documentClient = DynamoDBDocumentClient.from(
  new DynamoDBClient(region ? { region } : {}),
  { marshallOptions: { removeUndefinedValues: true } },
)

function requiredEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required environment variable ${name}.`)
  return value
}

function logLine(log, level, message, fields = {}) {
  log(JSON.stringify({ level, message, ...fields }))
}

async function findExpiredClaims(client, timestamp) {
  const deliveries = []
  let lastEvaluatedKey

  do {
    const result = await client.send(new ScanCommand({
      TableName: requiredEnv('DELIVERIES_TABLE'),
      FilterExpression: '#status = :claimed AND claimExpiresAt <= :now',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':claimed': 'CLAIMED',
        ':now': timestamp,
      },
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    deliveries.push(...(result.Items ?? []))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  return deliveries
}

function isRetryableCancellation(error) {
  if (error?.name !== 'TransactionCanceledException') return false
  const codes = (error.CancellationReasons ?? [])
    .map((reason) => reason.Code)
    .filter((code) => code && code !== 'None')
  return codes.length > 0
    && codes.every((code) => code === 'ConditionalCheckFailed' || code === 'TransactionConflict')
}

export function createExpireClaimsHandler({
  client = documentClient,
  now = Date.now,
  log = console.log,
} = {}) {
  return async function handler() {
    const timestamp = now()
    const deliveries = await findExpiredClaims(client, timestamp)
    let expired = 0
    let skipped = 0

    for (const delivery of deliveries) {
      const { deliveryId, bundleId, requestId, volunteerId, qty, claimExpiresAt } = delivery
      if ([deliveryId, bundleId, requestId, volunteerId].some((value) => typeof value !== 'string' || !value)
        || !Number.isSafeInteger(qty)
        || qty <= 0
        || !Number.isFinite(claimExpiresAt)) {
        throw new Error(`Expired claim ${deliveryId ?? 'without an ID'} has invalid ledger fields.`)
      }

      try {
        await client.send(new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: requiredEnv('DELIVERIES_TABLE'),
                Key: { deliveryId },
                UpdateExpression: 'SET #status = :expired, updatedAt = :now',
                ConditionExpression: '#status = :claimed AND claimExpiresAt <= :now',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':expired': 'EXPIRED',
                  ':claimed': 'CLAIMED',
                  ':now': timestamp,
                },
              },
            },
            {
              Update: {
                TableName: requiredEnv('BUNDLES_TABLE'),
                Key: { bundleId },
                UpdateExpression: 'SET #status = :available, updatedAt = :now REMOVE claimedBy, claimExpiresAt ADD #version :one',
                ConditionExpression: '#status = :claimed AND claimedBy = :volunteerId',
                ExpressionAttributeNames: {
                  '#status': 'status',
                  '#version': 'version',
                },
                ExpressionAttributeValues: {
                  ':available': 'AVAILABLE',
                  ':claimed': 'CLAIMED',
                  ':volunteerId': volunteerId,
                  ':now': timestamp,
                  ':one': 1,
                },
              },
            },
            {
              Update: {
                TableName: requiredEnv('REQUESTS_TABLE'),
                Key: { requestId },
                UpdateExpression: 'SET #qtyOpen = #qtyOpen + :qty, updatedAt = :now ADD #version :one',
                ConditionExpression: 'attribute_exists(requestId) AND #status IN (:open, :cancelled)',
                ExpressionAttributeNames: {
                  '#qtyOpen': 'qtyOpen',
                  '#status': 'status',
                  '#version': 'version',
                },
                ExpressionAttributeValues: {
                  ':qty': qty,
                  ':now': timestamp,
                  ':one': 1,
                  ':open': 'OPEN',
                  ':cancelled': 'CANCELLED',
                },
              },
            },
          ],
        }))
        expired += 1
        logLine(log, 'INFO', 'Expired claim released.', { deliveryId, bundleId, requestId, qty })
      } catch (error) {
        if (!isRetryableCancellation(error)) {
          logLine(log, 'ERROR', 'Unable to release expired claim.', {
            deliveryId,
            errorName: error instanceof Error ? error.name : 'UnknownError',
            errorMessage: error instanceof Error ? error.message : String(error),
          })
          throw error
        }

        skipped += 1
        logLine(log, 'INFO', 'Expired claim was already changed or is being processed.', { deliveryId })
      }
    }

    logLine(log, 'INFO', 'Expired-claims run completed.', {
      checked: deliveries.length,
      expired,
      skipped,
    })
    return { checked: deliveries.length, expired, skipped }
  }
}

export const handler = createExpireClaimsHandler()
