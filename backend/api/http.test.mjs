import assert from 'node:assert/strict'
import { test } from 'node:test'
import { errorResponse, HttpError, jsonResponse, parseJsonBody } from './http.mjs'

test('JSON responses use a consistent JSON content type', () => {
  const response = jsonResponse(200, { ok: true })

  assert.equal(response.statusCode, 200)
  assert.match(response.headers['content-type'], /^application\/json/)
  assert.deepEqual(JSON.parse(response.body), { ok: true })
})

test('HTTP errors preserve status and expose only a message object', () => {
  const response = errorResponse(new HttpError(403, 'Forbidden'))

  assert.equal(response.statusCode, 403)
  assert.deepEqual(JSON.parse(response.body), { message: 'Forbidden' })
  assert.deepEqual(JSON.parse(errorResponse(new Error('secret detail')).body), { message: 'Internal server error.' })
})

test('request bodies accept JSON objects and reject malformed or non-object JSON', () => {
  assert.deepEqual(parseJsonBody({ body: '{"quantity":2}' }), { quantity: 2 })
  assert.throws(() => parseJsonBody({ body: '{' }), (error) => error instanceof HttpError && error.statusCode === 400)
  assert.throws(() => parseJsonBody({ body: '[]' }), (error) => error instanceof HttpError && error.statusCode === 400)
})
