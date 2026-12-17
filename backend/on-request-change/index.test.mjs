import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { PublishCommand } from '@aws-sdk/client-sns'
import { marshall } from '@aws-sdk/util-dynamodb'
import { createRequestChangeHandler } from './index.mjs'

process.env.DELIVERIES_TABLE ??= 'br-deliveries'
process.env.EVENTS_TABLE ??= 'br-events'
process.env.TOPIC_ARN ??= 'arn:aws:sns:ap-south-1:123456789012:blanket-run-review'

function makeRecord(oldRequest, newRequest, eventName = 'MODIFY') {
  return {
    eventID: 'stream-event-1',
    eventName,
    dynamodb: {
      OldImage: marshall(oldRequest),
      NewImage: marshall(newRequest),
    },
  }
}

function makeState() {
  return {
    deliveries: [
      { deliveryId: 'delivery-1', requestId: 'request-1', status: 'CLAIMED', needsReview: false },
      { deliveryId: 'delivery-2', requestId: 'request-1', status: 'PICKED_UP', needsReview: false },
      { deliveryId: 'delivery-done', requestId: 'request-1', status: 'DELIVERED', needsReview: false },
      { deliveryId: 'delivery-other-request', requestId: 'request-2', status: 'CLAIMED', needsReview: false },
    ],
    feedEvents: [],
    messages: [],
    transactions: [],
  }
}

function makeDependencies(state) {
  const client = {
    async send(command) {
      if (command instanceof QueryCommand) {
        assert.equal(command.input.TableName, 'br-deliveries')
        assert.equal(command.input.IndexName, 'byRequest')
        const requestId = command.input.ExpressionAttributeValues[':requestId']
        return {
          Items: state.deliveries.filter((delivery) => delivery.requestId === requestId
            && ['CLAIMED', 'PICKED_UP'].includes(delivery.status)),
        }
      }

      if (command instanceof TransactWriteCommand) {
        const { TransactItems } = command.input
        state.transactions.push(TransactItems)
        const update = TransactItems[0].Update
        const delivery = state.deliveries.find((item) => item.deliveryId === update.Key.deliveryId)
        const eventId = update.ExpressionAttributeValues[':eventId']
        if (!['CLAIMED', 'PICKED_UP'].includes(delivery.status) || delivery.reviewEventId === eventId) {
          const error = new Error('Transaction canceled.')
          error.name = 'TransactionCanceledException'
          error.CancellationReasons = [{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }]
          throw error
        }

        const values = update.ExpressionAttributeValues
        delivery.needsReview = values[':true']
        delivery.reviewReason = values[':reason']
        delivery.reviewEventId = values[':eventId']
        delivery.updatedAt = values[':updatedAt']
        state.feedEvents.push(structuredClone(TransactItems[1].Put.Item))
        return {}
      }

      throw new Error(`Unexpected command: ${command.constructor.name}`)
    },
  }
  const publisher = {
    async send(command) {
      assert.ok(command instanceof PublishCommand)
      state.messages.push(command.input)
      return {}
    },
  }
  return { client, publisher }
}

test('flags active deliveries, writes feed events, publishes SNS, and ignores duplicate records', async () => {
  const state = makeState()
  const logs = []
  const { client, publisher } = makeDependencies(state)
  const handler = createRequestChangeHandler({
    client,
    publisher,
    now: () => 1_800_000_000_000,
    log: (line) => logs.push(JSON.parse(line)),
  })
  const oldRequest = { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: 4 }
  const cancelledRequest = { ...oldRequest, status: 'CANCELLED', itemType: 'JACKET', qtyOpen: -1 }
  const event = { Records: [makeRecord(oldRequest, cancelledRequest)] }

  assert.deepEqual(await handler(event), { flagged: 2 })
  assert.equal(state.transactions.length, 2)
  assert.equal(state.feedEvents.length, 2)
  assert.equal(state.messages.length, 2)
  assert.ok(state.deliveries[0].needsReview)
  assert.ok(state.deliveries[1].needsReview)
  assert.equal(state.deliveries[2].needsReview, false)
  assert.match(state.deliveries[0].reviewReason, /cancelled this request/)
  assert.match(state.deliveries[0].reviewReason, /item type changed/)
  assert.match(state.deliveries[0].reviewReason, /negative open quantity/)
  assert.equal(state.messages[0].TopicArn, process.env.TOPIC_ARN)
  assert.match(state.messages[0].Message, /delivery-1/)
  assert.equal(logs.length, 2)

  assert.deepEqual(await handler(event), { flagged: 0 })
  assert.equal(state.transactions.length, 4)
  assert.equal(state.feedEvents.length, 2)
  assert.equal(state.messages.length, 2)
})

test('processes each significant condition independently and skips irrelevant stream records', async (t) => {
  const scenarios = [
    {
      name: 'request cancellation',
      oldRequest: { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: 4 },
      newRequest: { requestId: 'request-1', status: 'CANCELLED', itemType: 'BLANKET', qtyOpen: 4 },
      expectedReason: /cancelled this request/,
    },
    {
      name: 'item type change',
      oldRequest: { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: 4 },
      newRequest: { requestId: 'request-1', status: 'OPEN', itemType: 'JACKET', qtyOpen: 4 },
      expectedReason: /item type changed/,
    },
    {
      name: 'negative open quantity',
      oldRequest: { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: 4 },
      newRequest: { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: -1 },
      expectedReason: /negative open quantity/,
    },
  ]

  for (const scenario of scenarios) {
    await t.test(scenario.name, async () => {
      const state = makeState()
      const dependencies = makeDependencies(state)
      const handler = createRequestChangeHandler(dependencies)
      await handler({ Records: [makeRecord(scenario.oldRequest, scenario.newRequest)] })
      assert.equal(state.messages.length, 2)
      assert.match(state.deliveries[0].reviewReason, scenario.expectedReason)
    })
  }

  const state = makeState()
  const dependencies = makeDependencies(state)
  const handler = createRequestChangeHandler(dependencies)
  const unchanged = { requestId: 'request-1', status: 'OPEN', itemType: 'BLANKET', qtyOpen: 4 }
  assert.deepEqual(await handler({
    Records: [
      makeRecord(unchanged, unchanged),
      makeRecord(unchanged, unchanged, 'INSERT'),
    ],
  }), { flagged: 0 })
  assert.equal(state.transactions.length, 0)
  assert.equal(state.messages.length, 0)
})
