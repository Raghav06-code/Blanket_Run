import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getClaims, requireAuthenticated, requireRole } from './auth.mjs'
import { HttpError } from './http.mjs'

function eventWithClaims(claims) {
  return { requestContext: { authorizer: { jwt: { claims } } } }
}

test('reads HTTP API JWT claims and accepts Cognito groups string claims', () => {
  const event = eventWithClaims({ sub: 'host-1', 'cognito:groups': '[volunteers, hosts]' })

  assert.equal(getClaims(event).sub, 'host-1')
  assert.equal(requireRole(event, ['hosts', 'admins']).sub, 'host-1')
})

test('a user without groups defaults to the volunteer role', () => {
  const event = eventWithClaims({ sub: 'volunteer-1' })

  assert.equal(requireRole(event, 'volunteers').sub, 'volunteer-1')
  assert.throws(() => requireRole(event, 'hosts'), (error) => error instanceof HttpError && error.statusCode === 403)
})

test('rejects unauthenticated requests and roles not present in the claim', () => {
  assert.throws(() => requireAuthenticated({}), (error) => error instanceof HttpError && error.statusCode === 401)
  assert.throws(
    () => requireRole(eventWithClaims({ sub: 'shelter-1', 'cognito:groups': '[shelters]' }), 'hosts'),
    (error) => error instanceof HttpError && error.statusCode === 403,
  )
})
