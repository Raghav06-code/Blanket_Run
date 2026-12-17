import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatDistance, rankMatches } from './matchRanking.js'

const matches = [
  {
    bundle: { bundleId: 'bundle-far', status: 'AVAILABLE', itemType: 'BLANKET', quantity: 5 },
    request: { requestId: 'request-low', status: 'OPEN', itemType: 'BLANKET', urgency: 1, qtyOpen: 10 },
    collectionPoint: { lat: 18.5, lng: 73.8 },
    shelter: { lat: 18.6, lng: 73.9 },
  },
  {
    bundle: { bundleId: 'bundle-best', status: 'AVAILABLE', itemType: 'BLANKET', quantity: 10 },
    request: { requestId: 'request-high', status: 'OPEN', itemType: 'BLANKET', urgency: 3, qtyOpen: 10 },
    collectionPoint: { lat: 18.5, lng: 73.8 },
    shelter: { lat: 18.501, lng: 73.801 },
  },
  {
    bundle: { bundleId: 'bundle-wrong-type', status: 'AVAILABLE', itemType: 'JACKET', quantity: 2 },
    request: { requestId: 'request-blankets', status: 'OPEN', itemType: 'BLANKET', urgency: 3, qtyOpen: 10 },
    collectionPoint: { lat: 18.5, lng: 73.8 },
    shelter: { lat: 18.51, lng: 73.81 },
  },
]

test('rankMatches prioritizes urgency, coverage, and proximity with plain-language reasons', () => {
  const ranked = rankMatches(matches)

  assert.equal(ranked.length, 2)
  assert.equal(ranked[0].bundle.bundleId, 'bundle-best')
  assert.equal(ranked[0].score, 100)
  assert.match(ranked[0].why, /High urgency; covers all 10 open blankets;/)
  assert.match(ranked[1].why, /Lower urgency; covers 5 of 10 open blankets;/)
  assert.equal(formatDistance(null), 'Distance unavailable')
  assert.equal(formatDistance(0.45), '450 m')
})
