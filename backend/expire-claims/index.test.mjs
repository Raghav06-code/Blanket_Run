import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ScanCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { createExpireClaimsHandler } from './index.mjs'

process.env.DELIVERIES_TABLE ??= 'br-deliveries'
process.env.BUNDLES_TABLE ??= 'br-bundles'
process.env.REQUESTS_TABLE ??= 'br-requests'

function makeState() {
  return {
    deliveries: [
      {
        deliveryId: 'delivery-expired',
        bundleId: 'bundle-1',
        requestId: 'request-1',
        volunteerId: 'volunteer-1',
        qty: 5,
        status: 'CLAIMED',
        claimExpiresAt: 1_799_999_000_000,
        updatedAt: 1_799_999_000_000,
      },
      {
        deliveryId: 'delivery-future',
        bundleId: 'bundle-2',
        requestId: 'request-2',
        volunteerId: 'volunteer-2',
        qty: 3,
        status: 'CLAIMED',
        claimExpiresAt: 1_800_001_000_000,
      },
      {
        deliveryId: 'delivery-picked-up',
        bundleId: 'bundle-3',
        requestId: 'request-3',
        volunteerId: 'volunteer-3',
        qty: 2,
        status: 'PICKED_UP',
        claimExpiresAt: 1_799_999_000_000,
      },
    ],
    bundles: [
      { bundleId: 'bundle-1', status: 'CLAIMED', claimedBy: 'volunteer-1', claimExpiresAt: 1_799_999_000_000, version: 1 },
      { bundleId: 'bundle-2', status: 'CLAIMED', claimedBy: 'volunteer-2', claimExpiresAt: 1_800_001_000_000, version: 1 },
      { bundleId: 'bundle-3', status: 'PICKED_UP', claimedBy: 'volunteer-3', version: 2 },
    ],
    requests: [
      { requestId: 'request-1', qtyNeeded: 5, qtyOpen: 0, qtyDelivered: 0, status: 'OPEN', version: 1 },
      { requestId: 'request-2', qtyNeeded: 3, qtyOpen: 0, qtyDelivered: 0, status: 'OPEN', version: 1 },
      { requestId: 'request-3', qtyNeeded: 2, qtyOpen: 0, qtyDelivered: 0, status: 'OPEN', version: 1 },
    ],
    transactions: [],
  }
}

function makeClient(state) {
  return {
    async send(command) {
      if (command instanceof ScanCommand) {
        assert.equal(command.input.TableName, 'br-deliveries')
        const timestamp = command.input.ExpressionAttributeValues[':now']
        return {
          Items: state.deliveries.filter((delivery) => (
            delivery.status === 'CLAIMED' && delivery.claimExpiresAt <= timestamp
          )),
        }
      }
      if (command instanceof TransactWriteCommand) {
        const items = command.input.TransactItems
        state.transactions.push(items)
        const delivery = state.deliveries.find((item) => item.deliveryId === items[0].Update.Key.deliveryId)
        const bundle = state.bundles.find((item) => item.bundleId === items[1].Update.Key.bundleId)
        const request = state.requests.find((item) => item.requestId === items[2].Update.Key.requestId)
        const volunteerId = items[1].Update.ExpressionAttributeValues[':volunteerId']
        const timestamp = items[0].Update.ExpressionAttributeValues[':now']
        const reasons = [
          delivery?.status === 'CLAIMED' && delivery.claimExpiresAt <= timestamp,
          bundle?.status === 'CLAIMED' && bundle.claimedBy === volunteerId,
          Boolean(request) && ['OPEN', 'CANCELLED'].includes(request.status),
        ].map((valid) => ({ Code: valid ? 'None' : 'ConditionalCheckFailed' }))

        if (reasons.some((reason) => reason.Code !== 'None')) {
          const error = new Error('Transaction canceled.')
          error.name = 'TransactionCanceledException'
          error.CancellationReasons = reasons
          throw error
        }

        delivery.status = 'EXPIRED'
        delivery.updatedAt = timestamp
        bundle.status = 'AVAILABLE'
        bundle.updatedAt = timestamp
        delete bundle.claimedBy
        delete bundle.claimExpiresAt
        bundle.version += 1
        request.qtyOpen += delivery.qty
        request.updatedAt = timestamp
        request.version += 1
        return {}
      }
      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
}

test('expires overdue claims atomically and is safe when the scheduled job runs again', async () => {
  const state = makeState()
  const logs = []
  const handler = createExpireClaimsHandler({
    client: makeClient(state),
    now: () => 1_800_000_000_000,
    log: (line) => logs.push(JSON.parse(line)),
  })

  assert.deepEqual(await handler(), { checked: 1, expired: 1, skipped: 0 })
  assert.equal(state.transactions.length, 1)
  assert.equal(state.transactions[0].length, 3)
  assert.equal(state.deliveries[0].status, 'EXPIRED')
  assert.equal(state.bundles[0].status, 'AVAILABLE')
  assert.equal(state.bundles[0].claimedBy, undefined)
  assert.equal(state.requests[0].qtyOpen, 5)
  assert.equal(state.requests[0].qtyNeeded,
    state.requests[0].qtyOpen + state.requests[0].qtyDelivered)
  assert.equal(state.deliveries[1].status, 'CLAIMED')
  assert.equal(state.deliveries[2].status, 'PICKED_UP')
  assert.equal(logs.at(-1).message, 'Expired-claims run completed.')

  assert.deepEqual(await handler(), { checked: 0, expired: 0, skipped: 0 })
  assert.equal(state.transactions.length, 1)
})

test('skips a claim whose bundle no longer belongs to its volunteer', async () => {
  const state = makeState()
  state.bundles[0].claimedBy = 'another-volunteer'
  const logs = []
  const handler = createExpireClaimsHandler({
    client: makeClient(state),
    now: () => 1_800_000_000_000,
    log: (line) => logs.push(JSON.parse(line)),
  })

  assert.deepEqual(await handler(), { checked: 1, expired: 0, skipped: 1 })
  assert.equal(state.deliveries[0].status, 'CLAIMED')
  assert.equal(state.requests[0].qtyOpen, 0)
  assert.equal(logs[0].level, 'INFO')
  assert.match(logs[0].message, /already changed/)
})
