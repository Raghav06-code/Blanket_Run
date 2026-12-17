import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  GetCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { createDeliveryActionHandlers } from './delivery-actions.mjs'
import { createRequestPatchHandler } from './requests.mjs'
import { HttpError } from './http.mjs'

process.env.BUNDLES_TABLE ??= 'br-bundles'
process.env.REQUESTS_TABLE ??= 'br-requests'
process.env.DELIVERIES_TABLE ??= 'br-deliveries'
process.env.EVENTS_TABLE ??= 'br-events'

const volunteerEvent = {
  requestContext: {
    authorizer: {
      jwt: {
        claims: { sub: 'volunteer-1', 'cognito:groups': '[volunteers]' },
      },
    },
  },
}

const shelterEvent = {
  requestContext: {
    authorizer: {
      jwt: {
        claims: {
          sub: 'shelter-user',
          'cognito:groups': '[shelters]',
          'custom:locationId': 'shelter-old',
        },
      },
    },
  },
}

function conditionalFailure() {
  const error = new Error('Condition failed.')
  error.name = 'ConditionalCheckFailedException'
  return error
}

function transactionFailure(reasons) {
  const error = new Error('Transaction canceled.')
  error.name = 'TransactionCanceledException'
  error.CancellationReasons = reasons
  return error
}

function makeState({
  deliveryStatus = 'CLAIMED',
  needsReview = false,
  oldRequestQtyNeeded = 12,
  oldRequestQtyOpen = 4,
  oldRequestQtyDelivered = 0,
} = {}) {
  return {
    delivery: {
      deliveryId: 'delivery-1',
      bundleId: 'bundle-1',
      requestId: 'request-old',
      volunteerId: 'volunteer-1',
      qty: 8,
      status: deliveryStatus,
      requestVersionAtClaim: 1,
      needsReview,
      reviewReason: needsReview ? 'Shelter request changed' : null,
      claimExpiresAt: 1234,
      createdAt: 1000,
      updatedAt: 1000,
    },
    bundle: {
      bundleId: 'bundle-1',
      itemType: 'BLANKET',
      quantity: 8,
      status: deliveryStatus,
      claimedBy: 'volunteer-1',
      claimExpiresAt: 1234,
      version: 2,
    },
    requests: {
      'request-old': {
        requestId: 'request-old',
        shelterId: 'shelter-old',
        itemType: 'BLANKET',
        qtyNeeded: oldRequestQtyNeeded,
        qtyOpen: oldRequestQtyOpen,
        qtyDelivered: oldRequestQtyDelivered,
        status: 'OPEN',
        version: 1,
      },
      'request-new': {
        requestId: 'request-new',
        shelterId: 'shelter-new',
        itemType: 'BLANKET',
        qtyNeeded: 10,
        qtyOpen: 10,
        qtyDelivered: 0,
        status: 'OPEN',
        version: 3,
      },
    },
    transactions: [],
  }
}

function makeMockClient(state) {
  return {
    async send(command) {
      if (command instanceof GetCommand) {
        const { TableName, Key } = command.input
        let Item
        if (TableName === 'br-deliveries') Item = state.delivery
        if (TableName === 'br-bundles') Item = state.bundle
        if (TableName === 'br-requests') Item = state.requests[Key.requestId]
        return { Item: Item ? structuredClone(Item) : undefined }
      }

      if (command instanceof UpdateCommand) {
        const request = state.requests[command.input.Key.requestId]
        const values = command.input.ExpressionAttributeValues

        if (command.input.ConditionExpression.includes('#qtyDelivered >= #qtyNeeded')) {
          if (request.status !== values[':open'] || request.qtyDelivered < request.qtyNeeded) {
            throw conditionalFailure()
          }
          request.status = values[':fulfilled']
          request.updatedAt = values[':updatedAt']
          request.version += values[':one']
          return { Attributes: structuredClone(request) }
        }

        if (request.version !== values[':expectedVersion'] || request.status !== values[':open']) {
          throw conditionalFailure()
        }
        request.qtyNeeded = values[':qtyNeeded']
        request.qtyOpen += values[':delta']
        if (values[':itemType'] !== undefined) request.itemType = values[':itemType']
        if (values[':urgency'] !== undefined) request.urgency = values[':urgency']
        if (values[':note'] !== undefined) request.note = values[':note']
        if (values[':cancelled'] !== undefined) request.status = values[':cancelled']
        request.updatedAt = values[':updatedAt']
        request.version += values[':one']
        return { Attributes: structuredClone(request) }
      }

      if (command instanceof TransactWriteCommand) {
        const { TransactItems } = command.input
        state.transactions.push(TransactItems)
        const reasons = TransactItems.map(({ Update }) => {
          const { TableName, Key, ConditionExpression, ExpressionAttributeValues: values } = Update
          const item = TableName === 'br-deliveries'
            ? state.delivery
            : TableName === 'br-bundles'
              ? state.bundle
              : state.requests[Key.requestId]

          let valid = Boolean(item)
          if (ConditionExpression.includes('#status = :expectedStatus')) {
            valid = valid && item.status === values[':expectedStatus']
          }
          if (ConditionExpression.includes('#status = :open')) {
            valid = valid && item.status === values[':open']
          }
          if (ConditionExpression.includes('#status IN')) {
            const allowedStatuses = [values[':claimed'], values[':pickedUp'], values[':open'], values[':cancelled']]
              .filter((status) => status !== undefined)
            valid = valid && allowedStatuses.includes(item.status)
          }
          if (values[':volunteerId'] !== undefined) {
            const owner = TableName === 'br-bundles' ? item.claimedBy : item.volunteerId
            valid = valid && owner === values[':volunteerId']
          }
          if (values[':needsReview'] !== undefined) valid = valid && item.needsReview === values[':needsReview']
          if (values[':oldRequestId'] !== undefined) valid = valid && item.requestId === values[':oldRequestId']
          if (values[':requestVersion'] !== undefined) valid = valid && item.version === values[':requestVersion']
          if (ConditionExpression.includes('#qtyOpen >= :quantity')) {
            valid = valid && item.qtyOpen >= values[':quantity']
          }
          if (values[':itemType'] !== undefined) valid = valid && item.itemType === values[':itemType']
          return { Code: valid ? 'None' : 'ConditionalCheckFailed' }
        })

        if (reasons.some((reason) => reason.Code !== 'None')) {
          throw transactionFailure(reasons)
        }

        for (const { Update } of TransactItems) {
          const { TableName, Key, UpdateExpression, ExpressionAttributeValues: values } = Update
          const item = TableName === 'br-deliveries'
            ? state.delivery
            : TableName === 'br-bundles'
              ? state.bundle
              : state.requests[Key.requestId]

          if (values[':nextStatus'] !== undefined) item.status = values[':nextStatus']
          if (values[':cancelled'] !== undefined) item.status = values[':cancelled']
          if (values[':available'] !== undefined) item.status = values[':available']
          if (values[':newRequestId'] !== undefined) item.requestId = values[':newRequestId']
          if (values[':newVersion'] !== undefined) item.requestVersionAtClaim = values[':newVersion']
          if (values[':noReview'] !== undefined) item.needsReview = values[':noReview']
          if (values[':noReason'] !== undefined) item.reviewReason = values[':noReason']
          if (values[':updatedAt'] !== undefined) item.updatedAt = values[':updatedAt']

          if (UpdateExpression.includes('#qtyOpen = #qtyOpen + :quantity')) {
            item.qtyOpen += values[':quantity']
          }
          if (UpdateExpression.includes('#qtyOpen = #qtyOpen - :quantity')) {
            item.qtyOpen -= values[':quantity']
          }
          if (UpdateExpression.includes('ADD #qtyDelivered :quantity')) {
            item.qtyDelivered += values[':quantity']
          }
          if (UpdateExpression.includes('ADD #version :one')) item.version += values[':one']
          if (UpdateExpression.includes('REMOVE claimedBy')) delete item.claimedBy
          if (UpdateExpression.includes('REMOVE claimExpiresAt')) delete item.claimExpiresAt
        }
        return {}
      }

      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
}

function assertStockInvariant(state) {
  for (const request of Object.values(state.requests)) {
    const activeQty = state.delivery.requestId === request.requestId
      && ['CLAIMED', 'PICKED_UP'].includes(state.delivery.status)
      ? state.delivery.qty
      : 0
    assert.equal(request.qtyNeeded, request.qtyOpen + activeQty + request.qtyDelivered)
  }
}

function eventWithBody(body) {
  return { ...volunteerEvent, body: JSON.stringify(body) }
}

test('PATCH request applies quantity delta and rejects edits by another shelter', async () => {
  const request = {
    requestId: 'request-old',
    shelterId: 'shelter-old',
    itemType: 'BLANKET',
    qtyNeeded: 12,
    qtyOpen: 4,
    qtyDelivered: 0,
    status: 'OPEN',
    version: 1,
  }
  const feedEvents = []
  const client = {
    async send(command) {
      if (command instanceof GetCommand) return { Item: structuredClone(request) }
      if (command instanceof UpdateCommand) {
        assert.match(command.input.UpdateExpression, /#qtyOpen = #qtyOpen \+ :delta/)
        assert.equal(command.input.ConditionExpression, '#version = :expectedVersion AND #status = :open')
        const values = command.input.ExpressionAttributeValues
        request.qtyNeeded = values[':qtyNeeded']
        request.qtyOpen += values[':delta']
        request.version += values[':one']
        request.updatedAt = values[':updatedAt']
        return { Attributes: structuredClone(request) }
      }
      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
  const patch = createRequestPatchHandler({
    client,
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 2000,
  })

  const updated = await patch({
    ...shelterEvent,
    body: JSON.stringify({ expectedVersion: 1, qtyNeeded: 15 }),
  }, 'request-old')

  assert.equal(updated.qtyNeeded, 15)
  assert.equal(updated.qtyOpen, 7)
  assert.equal(updated.version, 2)
  assert.equal(updated.qtyNeeded, updated.qtyOpen + 8 + updated.qtyDelivered)
  assert.equal(feedEvents[0].type, 'REQUEST_UPDATED')

  await assert.rejects(
    patch({
      ...shelterEvent,
      requestContext: {
        authorizer: {
          jwt: {
            claims: {
              sub: 'other-shelter',
              'cognito:groups': '[shelters]',
              'custom:locationId': 'shelter-other',
            },
          },
        },
      },
      body: JSON.stringify({ expectedVersion: 2, qtyNeeded: 15 }),
    }, 'request-old'),
    (error) => error instanceof HttpError && error.statusCode === 403,
  )
})

test('PATCH rejects a quantity below reserved stock without changing the ledger', async () => {
  const request = {
    requestId: 'request-old',
    shelterId: 'shelter-old',
    qtyNeeded: 12,
    qtyOpen: 4,
    status: 'OPEN',
    version: 1,
  }
  let updateCalls = 0
  const patch = createRequestPatchHandler({
    client: {
      async send(command) {
        if (command instanceof GetCommand) return { Item: structuredClone(request) }
        updateCalls += 1
        return {}
      },
    },
  })

  await assert.rejects(
    patch({
      ...shelterEvent,
      body: JSON.stringify({ expectedVersion: 1, qtyNeeded: 5 }),
    }, 'request-old'),
    (error) => error instanceof HttpError && error.statusCode === 409,
  )
  assert.equal(updateCalls, 0)
  assert.equal(request.qtyNeeded, 12)
})

test('PATCH cancellation sets CANCELLED while preserving the stock invariant', async () => {
  const request = {
    requestId: 'request-old',
    shelterId: 'shelter-old',
    qtyNeeded: 12,
    qtyOpen: 4,
    qtyDelivered: 0,
    status: 'OPEN',
    version: 1,
  }
  const feedEvents = []
  const patch = createRequestPatchHandler({
    client: {
      async send(command) {
        if (command instanceof GetCommand) return { Item: structuredClone(request) }
        const values = command.input.ExpressionAttributeValues
        assert.equal(values[':cancelled'], 'CANCELLED')
        request.status = values[':cancelled']
        request.qtyOpen += values[':delta']
        request.version += values[':one']
        return { Attributes: structuredClone(request) }
      },
    },
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 4000,
  })

  const updated = await patch({
    ...shelterEvent,
    body: JSON.stringify({ expectedVersion: 1, status: 'CANCELLED' }),
  }, 'request-old')

  assert.equal(updated.status, 'CANCELLED')
  assert.equal(updated.qtyNeeded, updated.qtyOpen + 8 + updated.qtyDelivered)
  assert.equal(feedEvents[0].type, 'REQUEST_CANCELLED')
})

test('pickup atomically advances delivery and bundle without changing request stock', async () => {
  const state = makeState()
  const feedEvents = []
  const actions = createDeliveryActionHandlers({
    client: makeMockClient(state),
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 2000,
  })

  const delivery = await actions.pickup(volunteerEvent, 'delivery-1')

  assert.equal(state.transactions[0].length, 2)
  assert.equal(delivery.status, 'PICKED_UP')
  assert.equal(state.delivery.status, 'PICKED_UP')
  assert.equal(state.bundle.status, 'PICKED_UP')
  assertStockInvariant(state)
  assert.equal(feedEvents[0].type, 'DELIVERY_PICKED_UP')
})

test('delivery updates delivered stock and closes a fully satisfied request idempotently', async () => {
  const state = makeState({
    deliveryStatus: 'PICKED_UP',
    oldRequestQtyNeeded: 8,
    oldRequestQtyOpen: 0,
  })
  const feedEvents = []
  const actions = createDeliveryActionHandlers({
    client: makeMockClient(state),
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 3000,
  })

  const delivery = await actions.deliver(volunteerEvent, 'delivery-1')

  assert.equal(state.transactions[0].length, 3)
  assert.equal(delivery.status, 'DELIVERED')
  assert.equal(state.delivery.status, 'DELIVERED')
  assert.equal(state.bundle.status, 'DELIVERED')
  assert.equal(state.requests['request-old'].qtyDelivered, 8)
  assert.equal(state.requests['request-old'].status, 'FULFILLED')
  assertStockInvariant(state)
  assert.deepEqual(feedEvents.map((event) => event.type), ['DELIVERY_DELIVERED', 'REQUEST_FULFILLED'])
})

test('cancel restores request capacity and makes only the caller-owned bundle available', async () => {
  const state = makeState({ deliveryStatus: 'PICKED_UP' })
  const feedEvents = []
  const actions = createDeliveryActionHandlers({
    client: makeMockClient(state),
    feedWriter: async (event) => feedEvents.push(event),
  })

  const delivery = await actions.cancel(volunteerEvent, 'delivery-1')

  assert.equal(state.transactions[0].length, 3)
  assert.equal(delivery.status, 'CANCELLED')
  assert.equal(state.bundle.status, 'AVAILABLE')
  assert.equal(state.bundle.claimedBy, undefined)
  assert.equal(state.requests['request-old'].qtyOpen, 12)
  assertStockInvariant(state)
  assert.equal(feedEvents[0].type, 'DELIVERY_CANCELLED')
})

test('redirect atomically moves the active reservation and clears review state', async () => {
  const state = makeState({ needsReview: true })
  const feedEvents = []
  const actions = createDeliveryActionHandlers({
    client: makeMockClient(state),
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 4000,
  })

  const delivery = await actions.redirect(eventWithBody({ newRequestId: 'request-new' }), 'delivery-1')

  assert.equal(state.transactions[0].length, 3)
  assert.equal(delivery.requestId, 'request-new')
  assert.equal(delivery.requestVersionAtClaim, 3)
  assert.equal(delivery.needsReview, false)
  assert.equal(state.requests['request-old'].qtyOpen, 12)
  assert.equal(state.requests['request-new'].qtyOpen, 2)
  assertStockInvariant(state)
  assert.equal(feedEvents[0].type, 'DELIVERY_REDIRECTED')
})

test('only the owning volunteer can change a delivery', async () => {
  const state = makeState()
  const actions = createDeliveryActionHandlers({ client: makeMockClient(state) })
  const otherVolunteer = {
    ...volunteerEvent,
    requestContext: {
      authorizer: {
        jwt: {
          claims: { sub: 'volunteer-2', 'cognito:groups': '[volunteers]' },
        },
      },
    },
  }

  await assert.rejects(
    actions.pickup(otherVolunteer, 'delivery-1'),
    (error) => error instanceof HttpError && error.statusCode === 403,
  )
  assert.equal(state.transactions.length, 0)
})
