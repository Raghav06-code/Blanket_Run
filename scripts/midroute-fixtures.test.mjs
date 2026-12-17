import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BatchWriteCommand,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { resetMidrouteFixtures } from './midroute-fixtures.mjs'

test('fixture reset removes prior deliveries in batches before restoring bundle and request', async () => {
  const timestamp = 1_800_000_000_000
  const deliveries = Array.from({ length: 26 }, (_, index) => ({
    deliveryId: `delivery-${index}`,
    bundleId: index % 2 === 0 ? 'bnd-test-1' : 'other-bundle',
    requestId: index % 2 === 0 ? 'other-request' : 'req-2001',
  }))
  deliveries.push({
    deliveryId: 'unrelated-delivery',
    bundleId: 'other-bundle',
    requestId: 'other-request',
  })

  const calls = []
  let scanPage = 0
  const client = {
    async send(command) {
      calls.push(command)
      if (command instanceof ScanCommand) {
        assert.equal(command.input.TableName, 'deliveries')
        assert.match(command.input.ProjectionExpression, /deliveryId/)
        assert.equal(command.input.FilterExpression, undefined)
        scanPage += 1
        if (scanPage === 1) {
          return {
            Items: deliveries.slice(0, 14),
            LastEvaluatedKey: { deliveryId: 'delivery-13' },
          }
        }
        return { Items: deliveries.slice(14) }
      }
      if (command instanceof BatchWriteCommand || command instanceof PutCommand) return {}
      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
  const env = {
    DELIVERIES_TABLE: 'deliveries',
    BUNDLES_TABLE: 'bundles',
    REQUESTS_TABLE: 'requests',
  }

  await resetMidrouteFixtures(client, env, () => timestamp)

  const batchWrites = calls.filter((command) => command instanceof BatchWriteCommand)
  const batchSizes = batchWrites.map((command) => command.input.RequestItems.deliveries.length)
  const deletedIds = batchWrites.flatMap((command) => command.input.RequestItems.deliveries)
    .map((item) => item.DeleteRequest.Key.deliveryId)
  const puts = calls.filter((command) => command instanceof PutCommand)
  const firstPutIndex = calls.findIndex((command) => command instanceof PutCommand)
  const lastDeleteIndex = calls.findIndex((command) => command instanceof BatchWriteCommand)

  assert.deepEqual(batchSizes, [25, 1])
  assert.equal(new Set(deletedIds).size, 26)
  assert.ok(!deletedIds.includes('unrelated-delivery'))
  assert.ok(lastDeleteIndex < firstPutIndex)
  assert.deepEqual(puts.map((command) => command.input.Item), [
    {
      bundleId: 'bnd-test-1',
      collectionPointId: 'loc-cp-anna-nagar',
      itemType: 'BLANKET',
      quantity: 10,
      note: 'Midroute test bundle',
      status: 'AVAILABLE',
      version: 1,
      createdAt: timestamp,
    },
    {
      requestId: 'req-2001',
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
  ])
})
