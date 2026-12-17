import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDemoData, deleteDemoData } from './demo-data.mjs'

const locations = [
  ...Array.from({ length: 4 }, (_, index) => ({
    type: 'COLLECTION_POINT',
    area: `Point Area ${index + 1}`,
    lat: 18 + index * 0.01,
    lng: 73 + index * 0.01,
  })),
  ...Array.from({ length: 4 }, (_, index) => ({
    type: 'SHELTER',
    area: `Shelter Area ${index + 1}`,
    lat: 18.1 + index * 0.01,
    lng: 73.1 + index * 0.01,
  })),
]

test('demo fixture has deterministic IDs and the exact tight blanket case', () => {
  const env = { DEMO_LOCATIONS_JSON: JSON.stringify(locations) }
  const first = buildDemoData({ env, timestamp: 1_800_000_000_000 })
  const second = buildDemoData({ env, timestamp: 1_800_000_000_000 })

  assert.deepEqual(first, second)
  const tightBundles = first.bundles.filter((bundle) => bundle.itemType === 'BLANKET' && bundle.quantity === 10)
  const tightRequests = first.requests.filter((request) => request.itemType === 'BLANKET' && request.qtyNeeded === 10)
  assert.equal(tightBundles.length, 1)
  assert.equal(tightRequests.length, 2)
  assert.ok(tightRequests.every((request) => request.qtyOpen === 10))
  assert.equal(first.locations.find((location) => location.type === 'COLLECTION_POINT').locationId, 'loc-cp-anna-nagar')
  assert.equal(first.locations.find((location) => location.type === 'SHELTER').locationId, 'loc-sh-royapuram')
  assert.ok(first.bundles.every((bundle) => bundle.status !== 'AVAILABLE' || !Object.hasOwn(bundle, 'claimExpiresAt')))
  assert.ok(first.requests.every((request) => (
    request.qtyOpen === request.qtyNeeded && request.qtyDelivered === 0 && request.version === 1
  )))
  const timestamps = [
    ...first.bundles.map((bundle) => bundle.createdAt),
    ...first.requests.flatMap((request) => [request.createdAt, request.updatedAt]),
  ]
  assert.ok(timestamps.every((value) => Number.isSafeInteger(value) && value >= 1_000_000_000_000))
  assert.ok(first.locations.every((location) => location.area.startsWith('Point Area') || location.area.startsWith('Shelter Area')))
})

test('demo locations require four collection points and four shelters', () => {
  assert.throws(
    () => buildDemoData({ env: { DEMO_LOCATIONS_JSON: JSON.stringify(locations.slice(0, 7)) } }),
    /exactly four collection points and four shelters/,
  )
})

test('reset deletes demo and mid-route fixture deliveries before removing fixtures', async () => {
  const env = {
    DEMO_LOCATIONS_JSON: JSON.stringify(locations),
    LOCATIONS_TABLE: 'locations',
    BUNDLES_TABLE: 'bundles',
    REQUESTS_TABLE: 'requests',
    DELIVERIES_TABLE: 'deliveries',
  }
  const data = buildDemoData({ env, timestamp: 1_800_000_000_000 })
  const calls = []
  let scanPage = 0
  const scanItems = [
    {
      deliveryId: 'random-api-delivery-id',
      bundleId: 'demo-bundle-tight-10',
      requestId: 'unrelated-request',
    },
    {
      deliveryId: 'random-api-request-delivery-id',
      bundleId: 'unrelated-bundle',
      requestId: 'demo-request-tight-north',
    },
    {
      deliveryId: 'stale-midroute-delivery',
      bundleId: 'bnd-test-1',
      requestId: 'req-2001',
    },
    {
      deliveryId: 'unknown-demo-delivery',
      bundleId: 'demo-custom-bundle',
      requestId: 'unrelated-request',
    },
    {
      deliveryId: 'keep-this-delivery',
      bundleId: 'regular-bundle',
      requestId: 'regular-request',
    },
  ]
  const client = {
    async send(command) {
      calls.push(command.input)
      if (command.input.TableName === 'deliveries' && command.input.ProjectionExpression) {
        scanPage += 1
        if (scanPage === 1) {
          return {
            Items: scanItems.slice(0, 3),
            LastEvaluatedKey: { deliveryId: 'page-1' },
          }
        }
        return { Items: scanItems.slice(3) }
      }
      return {}
    },
  }

  await deleteDemoData(client, data, env)

  const scanCalls = calls.filter((call) => call.TableName === 'deliveries' && call.ProjectionExpression)
  const deliveryDeletes = calls.find((call) => call.RequestItems?.deliveries)?.RequestItems.deliveries
  const deletedIds = new Set(deliveryDeletes.map((item) => item.DeleteRequest.Key.deliveryId))
  const deliveryDeleteIndex = calls.findIndex((call) => call.RequestItems?.deliveries)
  const bundleDeleteIndex = calls.findIndex((call) => call.RequestItems?.bundles)
  assert.equal(scanCalls.length, 2)
  assert.ok(scanCalls.every((call) => !call.FilterExpression))
  assert.deepEqual([...deletedIds].sort(), [
    'random-api-delivery-id',
    'random-api-request-delivery-id',
    'stale-midroute-delivery',
    'unknown-demo-delivery',
  ])
  assert.ok(deliveryDeleteIndex < bundleDeleteIndex)
  assert.ok(calls.some((call) => call.RequestItems?.requests))
  assert.ok(calls.some((call) => call.RequestItems?.locations))
})
