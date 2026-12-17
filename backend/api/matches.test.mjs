import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  GetCommand,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { createMatchesHandler } from './matches.mjs'
import { HttpError } from './http.mjs'

process.env.BUNDLES_TABLE ??= 'br-bundles'
process.env.REQUESTS_TABLE ??= 'br-requests'
process.env.DELIVERIES_TABLE ??= 'br-deliveries'
process.env.LOCATIONS_TABLE ??= 'br-locations'

const volunteerEvent = {
  requestContext: {
    authorizer: {
      jwt: {
        claims: { sub: 'volunteer-1', 'cognito:groups': '[volunteers]' },
      },
    },
  },
}

function createMatchState() {
  return {
    bundles: [
      { bundleId: 'bundle-1', collectionPointId: 'point-1', itemType: 'BLANKET', quantity: 10, status: 'AVAILABLE' },
      { bundleId: 'bundle-2', collectionPointId: 'point-1', itemType: 'BLANKET', quantity: 12, status: 'AVAILABLE' },
      { bundleId: 'bundle-claimed', collectionPointId: 'point-1', itemType: 'BLANKET', quantity: 8, status: 'CLAIMED', claimedBy: 'volunteer-1' },
    ],
    requests: [
      { requestId: 'request-urgent', shelterId: 'shelter-near', itemType: 'BLANKET', qtyOpen: 10, urgency: 3, status: 'OPEN' },
      { requestId: 'request-medium', shelterId: 'shelter-far', itemType: 'BLANKET', qtyOpen: 20, urgency: 2, status: 'OPEN' },
      { requestId: 'request-too-small', shelterId: 'shelter-near', itemType: 'BLANKET', qtyOpen: 9, urgency: 3, status: 'OPEN' },
      { requestId: 'request-wrong-type', shelterId: 'shelter-near', itemType: 'JACKET', qtyOpen: 20, urgency: 3, status: 'OPEN' },
      { requestId: 'request-closed', shelterId: 'shelter-near', itemType: 'BLANKET', qtyOpen: 20, urgency: 3, status: 'FULFILLED' },
    ],
    locations: [
      { locationId: 'point-1', type: 'COLLECTION_POINT', name: 'Point One', lat: 0, lng: 0 },
      { locationId: 'shelter-near', type: 'SHELTER', name: 'Sunrise Shelter', lat: 0, lng: 2.4 / 111.195 },
      { locationId: 'shelter-far', type: 'SHELTER', name: 'Harbor Shelter', lat: 0, lng: 1 },
    ],
    deliveries: [
      { deliveryId: 'delivery-1', bundleId: 'bundle-claimed', requestId: 'request-medium', volunteerId: 'volunteer-1', qty: 8, status: 'PICKED_UP' },
      { deliveryId: 'delivery-other', bundleId: 'bundle-claimed', requestId: 'request-medium', volunteerId: 'volunteer-2', qty: 8, status: 'CLAIMED' },
    ],
  }
}

function createClient(state) {
  return {
    async send(command) {
      if (command instanceof QueryCommand) {
        const { TableName, ExpressionAttributeValues } = command.input
        const status = ExpressionAttributeValues[':status']
        const items = TableName === 'br-bundles' ? state.bundles : state.requests
        return { Items: items.filter((item) => item.status === status) }
      }
      if (command instanceof ScanCommand) return { Items: state.locations }
      if (command instanceof GetCommand) {
        const { TableName, Key } = command.input
        const Item = TableName === 'br-deliveries'
          ? state.deliveries.find((delivery) => delivery.deliveryId === Key.deliveryId)
          : state.bundles.find((bundle) => bundle.bundleId === Key.bundleId)
        return { Item: Item ? structuredClone(Item) : undefined }
      }
      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
}

test('ranks eligible available bundle and open request pairs with distance and why text', async () => {
  const state = createMatchState()
  const handler = createMatchesHandler({ client: createClient(state) })
  const matches = await handler(volunteerEvent)

  assert.equal(matches.length, 3)
  assert.equal(matches[0].bundle.bundleId, 'bundle-1')
  assert.equal(matches[0].request.requestId, 'request-urgent')
  assert.equal(matches[0].distanceKm, 2.4)
  assert.equal(matches[0].score, 96.6)
  assert.equal(matches[0].why, 'Sunrise Shelter needs 10 blankets (urgent), 2.4 km away')
  assert.ok(matches[0].score > matches[1].score)
  assert.ok(matches.every((match) => match.bundle.status === 'AVAILABLE'))
})

test('redirect mode matches the active delivery bundle and excludes its current request', async () => {
  const state = createMatchState()
  const handler = createMatchesHandler({ client: createClient(state) })
  const matches = await handler({
    ...volunteerEvent,
    queryStringParameters: { forDeliveryId: 'delivery-1' },
  })

  assert.equal(matches.length, 2)
  assert.ok(matches.every((match) => match.bundle.bundleId === 'bundle-claimed'))
  assert.ok(matches.every((match) => match.request.requestId !== 'request-medium'))
})

test('excludeDeliveryId removes that delivery destination from suggestions', async () => {
  const state = createMatchState()
  const handler = createMatchesHandler({ client: createClient(state) })
  const matches = await handler({
    ...volunteerEvent,
    queryStringParameters: { excludeDeliveryId: 'delivery-1' },
  })

  assert.ok(matches.every((match) => match.request.requestId !== 'request-medium'))
})

test('rejects attempts to use another volunteer delivery as a match source', async () => {
  const state = createMatchState()
  const handler = createMatchesHandler({ client: createClient(state) })

  await assert.rejects(
    handler({
      ...volunteerEvent,
      queryStringParameters: { forDeliveryId: 'delivery-other' },
    }),
    (error) => error instanceof HttpError && error.statusCode === 403,
  )
})

test('returns at most ten deterministically ranked matches', async () => {
  const state = createMatchState()
  state.requests = Array.from({ length: 12 }, (_, index) => ({
    requestId: `request-${String(index).padStart(2, '0')}`,
    shelterId: 'shelter-near',
    itemType: 'BLANKET',
    qtyOpen: 10,
    urgency: 3,
    status: 'OPEN',
  }))
  const handler = createMatchesHandler({ client: createClient(state) })

  const first = await handler(volunteerEvent)
  const second = await handler(volunteerEvent)

  assert.equal(first.length, 10)
  assert.deepEqual(
    first.map(({ bundle, request }) => `${bundle.bundleId}:${request.requestId}`),
    second.map(({ bundle, request }) => `${bundle.bundleId}:${request.requestId}`),
  )
})
