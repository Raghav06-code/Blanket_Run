import {
  BatchWriteCommand,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { requiredFileEnv } from './env.mjs'

const bundleId = 'bnd-test-1'
const requestId = 'req-2001'

function chunks(items, size) {
  const groups = []
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size))
  }
  return groups
}

async function deletePriorDeliveries(client, table) {
  const deliveryIds = new Set()
  let lastEvaluatedKey
  do {
    const result = await client.send(new ScanCommand({
      TableName: table,
      ProjectionExpression: 'deliveryId, bundleId, requestId',
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    for (const delivery of result.Items ?? []) {
      if (delivery.bundleId === bundleId || delivery.requestId === requestId) {
        deliveryIds.add(delivery.deliveryId)
      }
    }
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  for (const group of chunks([...deliveryIds], 25)) {
    let pending = group.map((deliveryId) => ({ DeleteRequest: { Key: { deliveryId } } }))
    for (let attempt = 0; pending.length > 0 && attempt < 8; attempt += 1) {
      const result = await client.send(new BatchWriteCommand({
        RequestItems: { [table]: pending },
      }))
      pending = result.UnprocessedItems?.[table] ?? []
      if (pending.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(100 * (2 ** attempt), 2000)))
      }
    }
    if (pending.length > 0) {
      throw new Error(`DynamoDB left ${pending.length} unprocessed test delivery deletes.`)
    }
  }
}

export async function resetMidrouteFixtures(client, env, now = Date.now) {
  const timestamp = now()
  const deliveriesTable = requiredFileEnv('DELIVERIES_TABLE', env)
  await deletePriorDeliveries(client, deliveriesTable)

  await client.send(new PutCommand({
    TableName: requiredFileEnv('BUNDLES_TABLE', env),
    Item: {
      bundleId,
      collectionPointId: 'loc-cp-anna-nagar',
      itemType: 'BLANKET',
      quantity: 10,
      note: 'Midroute test bundle',
      status: 'AVAILABLE',
      version: 1,
      createdAt: timestamp,
    },
  }))
  await client.send(new PutCommand({
    TableName: requiredFileEnv('REQUESTS_TABLE', env),
    Item: {
      requestId,
      shelterId: 'loc-sh-royapuram',
      itemType: 'BLANKET',
      qtyNeeded: 10,
      qtyOpen: 10,
      qtyDelivered: 0,
      urgency: 2,
      status: 'OPEN',
      version: 1,
      note: 'Midroute test request',
      updatedAt: timestamp,
      createdAt: timestamp,
    },
  }))
}
