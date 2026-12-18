import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { createDeliveryActionHandlers } from './delivery-actions.mjs'

process.env.BUNDLES_TABLE ??= 'br-bundles'
process.env.DELIVERIES_TABLE ??= 'br-deliveries'

const volunteerEvent = {
  requestContext: {
    authorizer: {
      jwt: {
        claims: {
          sub: 'volunteer-1',
          email: 'asha@example.com',
          'cognito:groups': '[volunteers]',
        },
      },
    },
  },
}

function makeState({
  volunteerId = 'volunteer-1',
  status = 'CLAIMED',
  needsReview = false,
  claimExpiresAt = 5000,
} = {}) {
  return {
    delivery: {
      deliveryId: 'delivery-1',
      bundleId: 'bundle-1',
      requestId: 'request-1',
      volunteerId,
      qty: 8,
      status,
      needsReview,
      claimExpiresAt,
      updatedAt: 1000,
    },
    bundle: {
      bundleId: 'bundle-1',
      itemType: 'BLANKET',
      status: status === 'PICKED_UP' ? 'PICKED_UP' : 'CLAIMED',
      claimedBy: volunteerId,
      version: 2,
    },
    request: {
      qtyOpen: 4,
      qtyDelivered: 2,
    },
    queryInputs: [],
    transactions: [],
    failTransaction: false,
  }
}

function transactionFailure() {
  const error = new Error('Transaction canceled.')
  error.name = 'TransactionCanceledException'
  error.CancellationReasons = [{ Code: 'ConditionalCheckFailed' }]
  return error
}

function makeMockClient(state) {
  return {
    async send(command) {
      if (command instanceof QueryCommand) {
        state.queryInputs.push(command.input)
        const values = command.input.ExpressionAttributeValues
        const indexedStatus = state.indexedDeliveryStatus ?? state.delivery.status
        if (values[':volunteerId'] !== state.delivery.volunteerId
          || values[':bundleId'] !== state.delivery.bundleId
          || ![values[':claimed'], values[':pickedUp']].includes(indexedStatus)) {
          return { Items: [] }
        }
        return {
          Items: [{
            ...structuredClone(state.delivery),
            status: indexedStatus,
          }],
        }
      }

      if (command instanceof GetCommand) {
        if (command.input.TableName === 'br-deliveries') {
          return { Item: structuredClone(state.delivery) }
        }
        assert.equal(command.input.TableName, 'br-bundles')
        return { Item: structuredClone(state.bundle) }
      }

      if (command instanceof TransactWriteCommand) {
        state.transactions.push(command.input.TransactItems)
        if (state.failTransaction) throw transactionFailure()

        const [deliveryUpdate, bundleUpdate] = command.input.TransactItems
        assert.equal(deliveryUpdate.Update.TableName, 'br-deliveries')
        assert.equal(bundleUpdate.Update.TableName, 'br-bundles')
        assert.match(deliveryUpdate.Update.UpdateExpression, /pickedUpAt = :pickedUpAt/)
        assert.match(deliveryUpdate.Update.UpdateExpression, /checkedInVia = :checkedInVia/)
        assert.match(deliveryUpdate.Update.ConditionExpression, /volunteerId = :volunteerId/)
        assert.match(bundleUpdate.Update.ConditionExpression, /claimedBy = :volunteerId/)

        const deliveryValues = deliveryUpdate.Update.ExpressionAttributeValues
        const bundleValues = bundleUpdate.Update.ExpressionAttributeValues
        assert.equal(state.delivery.status, deliveryValues[':expectedStatus'])
        assert.equal(state.delivery.volunteerId, deliveryValues[':volunteerId'])
        assert.equal(state.delivery.needsReview, deliveryValues[':needsReview'])
        assert.equal(state.bundle.status, bundleValues[':expectedStatus'])
        assert.equal(state.bundle.claimedBy, bundleValues[':volunteerId'])

        state.delivery.status = deliveryValues[':nextStatus']
        state.delivery.updatedAt = deliveryValues[':updatedAt']
        state.delivery.pickedUpAt = deliveryValues[':pickedUpAt']
        state.delivery.checkedInVia = deliveryValues[':checkedInVia']
        state.bundle.status = bundleValues[':nextStatus']
        state.bundle.updatedAt = bundleValues[':updatedAt']
        state.bundle.version += bundleValues[':one']
        return {}
      }

      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
}

function makeCheckin(state, { now = 2000 } = {}) {
  const events = []
  return {
    action: createDeliveryActionHandlers({
      client: makeMockClient(state),
      feedWriter: async (event) => events.push(event),
      now: () => now,
    }).checkin,
    events,
  }
}

function checkinEvent(overrides = {}) {
  return {
    ...volunteerEvent,
    body: JSON.stringify({ bundleId: 'bundle-1' }),
    ...overrides,
  }
}

function responseBody(response) {
  return JSON.parse(response.body)
}

test('check-in hides bundles not actively claimed by the caller', async () => {
  const state = makeState()
  const { action } = makeCheckin(state)
  const otherVolunteerResponse = await action(checkinEvent({
    requestContext: {
      authorizer: {
        jwt: {
          claims: { ...volunteerEvent.requestContext.authorizer.jwt.claims, sub: 'volunteer-2' },
        },
      },
    },
  }))
  const missingBundleResponse = await action(checkinEvent({
    body: JSON.stringify({ bundleId: 'missing-bundle' }),
  }))

  assert.equal(otherVolunteerResponse.statusCode, 404)
  assert.deepEqual(responseBody(otherVolunteerResponse), {
    code: 'NO_ACTIVE_CLAIM',
    message: 'You have not claimed this bundle.',
  })
  assert.deepEqual(missingBundleResponse, otherVolunteerResponse)
  assert.equal(state.transactions.length, 0)
})

test('check-in atomically picks up the caller’s bundle without changing request stock', async () => {
  const state = makeState()
  const initialStock = structuredClone(state.request)
  const { action, events } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 200)
  assert.deepEqual(responseBody(response), {
    deliveryId: 'delivery-1',
    status: 'PICKED_UP',
    alreadyCheckedIn: false,
    pickedUpAt: 2000,
    checkedInVia: 'QR',
  })
  assert.equal(state.transactions.length, 1)
  assert.equal(state.transactions[0].length, 2)
  assert.equal(state.delivery.status, 'PICKED_UP')
  assert.equal(state.bundle.status, 'PICKED_UP')
  assert.deepEqual(state.request, initialStock)
  assert.equal(state.queryInputs[0].TableName, 'br-deliveries')
  assert.equal(state.queryInputs[0].IndexName, 'byVolunteer')
  assert.equal(state.queryInputs[0].ExpressionAttributeNames['#s'], 'status')
  assert.deepEqual(events.map(({ message }) => message), [
    'asha checked in bundle bundle-1 by QR',
  ])
})

test('a repeated check-in is idempotent', async () => {
  const state = makeState({ status: 'PICKED_UP' })
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 200)
  assert.deepEqual(responseBody(response), {
    deliveryId: 'delivery-1',
    status: 'PICKED_UP',
    alreadyCheckedIn: true,
  })
  assert.equal(state.transactions.length, 0)
})

test('a stale byVolunteer index result is verified against the current delivery state', async () => {
  const state = makeState({ status: 'PICKED_UP' })
  state.indexedDeliveryStatus = 'CLAIMED'
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 200)
  assert.equal(responseBody(response).alreadyCheckedIn, true)
  assert.equal(state.transactions.length, 0)
})

test('check-in is blocked when the delivery needs review', async () => {
  const state = makeState({ needsReview: true })
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 409)
  assert.deepEqual(responseBody(response), {
    code: 'NEEDS_REVIEW',
    message: 'The shelter changed this request. Review the run before picking up.',
  })
  assert.equal(state.transactions.length, 0)
})

test('check-in is blocked after the claim expires', async () => {
  const state = makeState({ claimExpiresAt: 1999 })
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 409)
  assert.deepEqual(responseBody(response), {
    code: 'CLAIM_EXPIRED',
    message: 'This claim has expired.',
  })
  assert.equal(state.transactions.length, 0)
})

test('missing bundle ID returns a stable coded error', async () => {
  const state = makeState()
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent({ body: JSON.stringify({}) }))

  assert.equal(response.statusCode, 400)
  assert.deepEqual(responseBody(response), {
    code: 'BUNDLE_ID_REQUIRED',
    message: 'bundleId is required.',
  })
  assert.equal(state.queryInputs.length, 0)
})

test('cancelled pickup transaction returns the stable state-changed error', async () => {
  const state = makeState()
  state.failTransaction = true
  const { action } = makeCheckin(state)
  const response = await action(checkinEvent())

  assert.equal(response.statusCode, 409)
  assert.deepEqual(responseBody(response), {
    code: 'STATE_CHANGED',
    message: 'This pickup just changed. Refresh and try again.',
  })
  assert.deepEqual(state.request, { qtyOpen: 4, qtyDelivered: 2 })
})
