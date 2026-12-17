import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findStockViolations } from './audit.mjs'

test('audit accounts for active delivery stock and skips cancelled requests', () => {
  const requests = [
    { requestId: 'request-1', qtyNeeded: 10, qtyOpen: 2, qtyDelivered: 2, status: 'OPEN' },
    { requestId: 'request-cancelled', qtyNeeded: 5, qtyOpen: 0, qtyDelivered: 0, status: 'CANCELLED' },
  ]
  const deliveries = [
    { deliveryId: 'delivery-1', requestId: 'request-1', qty: 4, status: 'CLAIMED' },
    { deliveryId: 'delivery-2', requestId: 'request-1', qty: 2, status: 'PICKED_UP' },
    { deliveryId: 'delivery-done', requestId: 'request-1', qty: 2, status: 'DELIVERED' },
  ]

  assert.deepEqual(findStockViolations(requests, deliveries), [])
})

test('audit lists mismatches and active deliveries for missing requests', () => {
  const requests = [
    { requestId: 'request-1', qtyNeeded: 10, qtyOpen: 3, qtyDelivered: 1, status: 'OPEN' },
  ]
  const deliveries = [
    { deliveryId: 'delivery-1', requestId: 'request-1', qty: 4, status: 'CLAIMED' },
    { deliveryId: 'delivery-orphan', requestId: 'missing-request', qty: 2, status: 'PICKED_UP' },
  ]

  const violations = findStockViolations(requests, deliveries)
  assert.equal(violations.length, 2)
  assert.ok(violations.some((violation) => /accounted=8/.test(violation.message)))
  assert.ok(violations.some((violation) => /missing request/.test(violation.message)))
})
