import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { createClaimHandler } from './claim.mjs'
import { HttpError } from './http.mjs'

process.env.BUNDLES_TABLE ??= 'br-bundles'
process.env.REQUESTS_TABLE ??= 'br-requests'
process.env.DELIVERIES_TABLE ??= 'br-deliveries'
process.env.EVENTS_TABLE ??= 'br-events'

const requestEvent = {
  requestContext: {
    authorizer: {
      jwt: {
        claims: {
          sub: 'volunteer-1',
          'cognito:groups': '[volunteers]',
        },
      },
    },
  },
  body: JSON.stringify({ bundleId: 'bundle-1', requestId: 'request-1' }),
}

function canceled(reasons) {
  const error = new Error('Transaction canceled.')
  error.name = 'TransactionCanceledException'
  error.CancellationReasons = reasons
  return error
}

function createMockLedger() {
  const bundle = {
    bundleId: 'bundle-1',
    itemType: 'BLANKET',
    quantity: 4,
    status: 'AVAILABLE',
    version: 1,
  }
  const request = {
    requestId: 'request-1',
    itemType: 'BLANKET',
    qtyOpen: 4,
    status: 'OPEN',
    version: 7,
  }
  const deliveries = []
  const transactions = []

  const client = {
    async send(command) {
      if (command instanceof GetCommand) {
        return {
          Item: structuredClone(command.input.TableName === 'br-bundles' ? bundle : request),
        }
      }

      if (command instanceof TransactWriteCommand) {
        const { TransactItems } = command.input
        transactions.push(TransactItems)
        assert.equal(TransactItems.length, 3)

        const bundleUpdate = TransactItems[0].Update
        const requestUpdate = TransactItems[1].Update
        const deliveryPut = TransactItems[2].Put
        const bundleValues = bundleUpdate.ExpressionAttributeValues
        const requestValues = requestUpdate.ExpressionAttributeValues

        assert.match(bundleUpdate.ConditionExpression, /#status = :available/)
        assert.match(bundleUpdate.ConditionExpression, /#quantity = :quantity/)
        assert.match(requestUpdate.ConditionExpression, /#status = :open/)
        assert.match(requestUpdate.ConditionExpression, /#qtyOpen >= :quantity/)
        assert.match(requestUpdate.ConditionExpression, /#version = :requestVersion/)
        assert.equal(bundleUpdate.UpdateExpression.includes('claimedBy = :volunteerId'), true)
        assert.equal(bundleUpdate.UpdateExpression.includes('claimExpiresAt = :expiresAt'), true)
        assert.equal(requestUpdate.UpdateExpression.includes('#qtyOpen = #qtyOpen - :quantity'), true)

        if (bundle.status !== 'AVAILABLE' || bundle.quantity !== bundleValues[':quantity']) {
          throw canceled([{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }, { Code: 'None' }])
        }
        if (request.status !== 'OPEN'
          || request.qtyOpen < requestValues[':quantity']
          || request.version !== requestValues[':requestVersion']) {
          throw canceled([{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }, { Code: 'None' }])
        }

        bundle.status = bundleValues[':claimed']
        bundle.claimedBy = bundleValues[':volunteerId']
        bundle.claimExpiresAt = bundleValues[':expiresAt']
        bundle.version += 1
        request.qtyOpen -= requestValues[':quantity']
        request.version += 1
        request.updatedAt = requestValues[':updatedAt']
        deliveries.push(structuredClone(deliveryPut.Item))
        return {}
      }

      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }

  return { bundle, request, deliveries, transactions, client }
}

test('only one concurrent volunteer claim succeeds for the same bundle', async () => {
  const ledger = createMockLedger()
  const feedEvents = []
  const handler = createClaimHandler({
    client: ledger.client,
    feedWriter: async (event) => feedEvents.push(event),
    now: () => 1_800_000_000_000,
    createId: () => 'delivery-1',
  })

  const results = await Promise.allSettled([
    handler(requestEvent),
    handler(requestEvent),
  ])
  const successes = results.filter((result) => result.status === 'fulfilled')
  const failures = results.filter((result) => result.status === 'rejected')

  assert.equal(successes.length, 1)
  assert.equal(failures.length, 1)
  assert.ok(failures[0].reason instanceof HttpError)
  assert.equal(failures[0].reason.statusCode, 409)
  assert.equal(failures[0].reason.message, 'Someone just claimed this bundle.')
  assert.equal(ledger.transactions.length, 2)
  assert.equal(ledger.bundle.status, 'CLAIMED')
  assert.equal(ledger.bundle.claimedBy, 'volunteer-1')
  assert.equal(ledger.bundle.claimExpiresAt, 1_800_000_000_000 + 2 * 60 * 60 * 1000)
  assert.equal(ledger.request.qtyOpen, 0)
  assert.equal(ledger.request.version, 8)
  assert.equal(ledger.deliveries.length, 1)
  assert.equal(ledger.deliveries[0].requestVersionAtClaim, 7)
  assert.equal(ledger.deliveries[0].needsReview, false)
  assert.equal(feedEvents.length, 1)
  assert.equal(feedEvents[0].type, 'DELIVERY_CLAIMED')
})

test('twenty concurrent claims return one success and nineteen conflicts', async () => {
  const ledger = createMockLedger()
  const handler = createClaimHandler({
    client: ledger.client,
    feedWriter: async () => {},
  })

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () => handler(requestEvent)),
  )
  const successes = results.filter((result) => result.status === 'fulfilled')
  const failures = results.filter((result) => result.status === 'rejected')

  assert.equal(successes.length, 1)
  assert.equal(failures.length, 19)
  assert.ok(failures.every((result) => result.reason instanceof HttpError
    && result.reason.statusCode === 409
    && result.reason.message === 'Someone just claimed this bundle.'))
})

test('returns 422 when bundle and request item types differ', async () => {
  const ledger = createMockLedger()
  ledger.request.itemType = 'JACKET'
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 422
      && error.message === 'The bundle and shelter request need different item types.',
  )
  assert.equal(ledger.transactions.length, 0)
})

test('returns 422 when the bundle is larger than the request open quantity', async () => {
  const ledger = createMockLedger()
  ledger.request.qtyOpen = 3
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 422
      && error.message === "The bundle is larger than the request's remaining need.",
  )
  assert.equal(ledger.transactions.length, 0)
})

test('returns 409 for an already claimed bundle before checking the request quantity', async () => {
  const ledger = createMockLedger()
  ledger.bundle.status = 'CLAIMED'
  ledger.request.qtyOpen = 0
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 409
      && error.message === 'Someone just claimed this bundle.',
  )
  assert.equal(ledger.transactions.length, 0)
})

test('retries TransactionConflict at any transaction index with jittered backoff', async () => {
  const ledger = createMockLedger()
  const send = ledger.client.send.bind(ledger.client)
  let attempts = 0
  ledger.client.send = async (command) => {
    if (command instanceof TransactWriteCommand) {
      attempts += 1
      if (attempts < 3) {
        throw canceled([{ Code: 'None' }, { Code: 'None' }, { Code: 'TransactionConflict' }])
      }
    }
    return send(command)
  }
  const handler = createClaimHandler({
    client: ledger.client,
  })

  await handler(requestEvent)

  assert.equal(attempts, 3)
  assert.equal(ledger.deliveries.length, 1)
})

test('maps a bundle condition failure after a transaction retry to 409', async () => {
  const ledger = createMockLedger()
  const send = ledger.client.send.bind(ledger.client)
  let attempts = 0
  ledger.client.send = async (command) => {
    if (command instanceof TransactWriteCommand) {
      attempts += 1
      if (attempts === 1) {
        throw canceled([{ Code: 'None' }, { Code: 'TransactionConflict' }, { Code: 'None' }])
      }
      throw canceled([{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }, { Code: 'None' }])
    }
    return send(command)
  }
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 409
      && error.message === 'Someone just claimed this bundle.',
  )
  assert.equal(attempts, 2)
})

test('returns 409 after exhausting transaction conflict retries', async () => {
  const ledger = createMockLedger()
  let attempts = 0
  ledger.client.send = async (command) => {
    if (command instanceof GetCommand) {
      return { Item: structuredClone(command.input.TableName === 'br-bundles' ? ledger.bundle : ledger.request) }
    }
    if (command instanceof TransactWriteCommand) {
      attempts += 1
      throw canceled([{ Code: 'None' }, { Code: 'TransactionConflict' }, { Code: 'None' }])
    }
    throw new Error(`Unexpected command: ${command.constructor.name}`)
  }
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 409
      && error.message === 'Someone just claimed this bundle.',
  )
  assert.equal(attempts, 5)
})

test('maps a request version condition failure to a friendly 409', async () => {
  const ledger = createMockLedger()
  const send = ledger.client.send.bind(ledger.client)
  ledger.client.send = async (command) => {
    if (command instanceof TransactWriteCommand) ledger.request.version += 1
    return send(command)
  }
  const handler = createClaimHandler({ client: ledger.client })

  await assert.rejects(
    handler(requestEvent),
    (error) => error instanceof HttpError
      && error.statusCode === 409
      && error.message === "This shelter's request just changed. Please review.",
  )
  assert.equal(ledger.bundle.status, 'AVAILABLE')
  assert.equal(ledger.request.qtyOpen, 4)
  assert.equal(ledger.deliveries.length, 0)
})
