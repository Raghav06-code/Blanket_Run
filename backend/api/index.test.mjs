import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handler } from './index.mjs'

test('OPTIONS preflight returns an unauthenticated empty 200 response', async () => {
  const response = await handler({
    requestContext: { http: { method: 'OPTIONS' } },
  })

  assert.deepEqual(response, { statusCode: 200, body: '' })
})
