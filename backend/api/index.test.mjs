import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handler } from './index.mjs'

test('OPTIONS preflight returns an unauthenticated empty 200 response', async () => {
  const response = await handler({
    requestContext: { http: { method: 'OPTIONS' } },
  })

  assert.deepEqual(response, { statusCode: 200, body: '' })
})

test('POST /checkin returns coded errors for missing bundle IDs', async () => {
  const response = await handler({
    rawPath: '/checkin',
    requestContext: {
      http: { method: 'POST' },
      authorizer: {
        jwt: {
          claims: { sub: 'volunteer-1', 'cognito:groups': '[volunteers]' },
        },
      },
    },
    body: '{}',
  })

  assert.equal(response.statusCode, 400)
  assert.deepEqual(JSON.parse(response.body), {
    code: 'BUNDLE_ID_REQUIRED',
    message: 'bundleId is required.',
  })
})

test('POST /checkin returns a coded authentication error', async () => {
  const response = await handler({
    rawPath: '/checkin',
    requestContext: { http: { method: 'POST' } },
    body: JSON.stringify({ bundleId: 'bundle-1' }),
  })

  assert.equal(response.statusCode, 401)
  assert.deepEqual(JSON.parse(response.body), {
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Authentication is required.',
  })
})
