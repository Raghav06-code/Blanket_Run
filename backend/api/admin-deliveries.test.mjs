import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb'
import { db } from './db.mjs'
import { handler } from './index.mjs'

process.env.DELIVERIES_TABLE ??= 'br-deliveries'

function getDeliveriesEvent(groups, path = '/deliveries') {
  return {
    rawPath: path,
    requestContext: {
      http: { method: 'GET' },
      authorizer: {
        jwt: {
          claims: { sub: 'account-1', 'cognito:groups': groups },
        },
      },
    },
  }
}

test('GET /deliveries is restricted to admins', async (t) => {
  let scanned = false
  t.mock.method(db, 'send', async () => {
    scanned = true
    return { Items: [] }
  })

  const response = await handler(getDeliveriesEvent('[volunteers]'))

  assert.equal(response.statusCode, 403)
  assert.equal(scanned, false)
})

test('GET /deliveries returns the full list for admins', async (t) => {
  const deliveries = [
    { deliveryId: 'delivery-1', status: 'CLAIMED', needsReview: true, createdAt: 10 },
    { deliveryId: 'delivery-2', status: 'DELIVERED', needsReview: false, createdAt: 20 },
  ]
  let scanCommand
  t.mock.method(db, 'send', async (command) => {
    scanCommand = command
    return { Items: deliveries }
  })

  const response = await handler(getDeliveriesEvent('[admins]'))

  assert.equal(response.statusCode, 200)
  assert.ok(scanCommand instanceof ScanCommand)
  assert.equal(scanCommand.input.TableName, 'br-deliveries')
  assert.deepEqual(JSON.parse(response.body), [deliveries[1], deliveries[0]])
})

test('GET /deliveries/mine returns all deliveries for admins', async (t) => {
  const deliveries = [{ deliveryId: 'delivery-1', status: 'CLAIMED' }]
  let scanCommand
  t.mock.method(db, 'send', async (command) => {
    scanCommand = command
    return { Items: deliveries }
  })

  const response = await handler(getDeliveriesEvent('[admins]', '/deliveries/mine'))

  assert.equal(response.statusCode, 200)
  assert.ok(scanCommand instanceof ScanCommand)
  assert.equal(scanCommand.input.TableName, 'br-deliveries')
  assert.deepEqual(JSON.parse(response.body), deliveries)
})

test('GET /deliveries/mine still queries only the caller for volunteers', async (t) => {
  const deliveries = [{ deliveryId: 'delivery-1', volunteerId: 'volunteer-1' }]
  let queryCommand
  t.mock.method(db, 'send', async (command) => {
    queryCommand = command
    return { Items: deliveries }
  })

  const response = await handler(getDeliveriesEvent('[volunteers]', '/deliveries/mine'))

  assert.equal(response.statusCode, 200)
  assert.ok(queryCommand instanceof QueryCommand)
  assert.equal(queryCommand.input.TableName, 'br-deliveries')
  assert.equal(queryCommand.input.IndexName, 'byVolunteer')
  assert.deepEqual(queryCommand.input.ExpressionAttributeValues, { ':volunteerId': 'account-1' })
  assert.deepEqual(JSON.parse(response.body), deliveries)
})
