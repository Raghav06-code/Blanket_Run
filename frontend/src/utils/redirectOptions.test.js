import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getRedirectOptions } from './redirectOptions.js'

test('redirect candidates must fit and sort by urgency, then distance', () => {
  const options = getRedirectOptions({
    currentRequestId: 'current',
    itemType: 'BLANKET',
    quantity: 8,
    collectionPoint: { lat: 18.5, lng: 73.8 },
    locations: [
      { locationId: 'near', type: 'SHELTER', lat: 18.501, lng: 73.801 },
      { locationId: 'far', type: 'SHELTER', lat: 18.6, lng: 73.9 },
      { locationId: 'small', type: 'SHELTER', lat: 18.502, lng: 73.802 },
    ],
    requests: [
      { requestId: 'current', shelterId: 'far', itemType: 'BLANKET', qtyOpen: 20, urgency: 3, status: 'OPEN' },
      { requestId: 'nearest-medium', shelterId: 'near', itemType: 'BLANKET', qtyOpen: 8, urgency: 2, status: 'OPEN' },
      { requestId: 'high-urgency', shelterId: 'far', itemType: 'BLANKET', qtyOpen: 10, urgency: 3, status: 'OPEN' },
      { requestId: 'too-small', shelterId: 'small', itemType: 'BLANKET', qtyOpen: 7, urgency: 3, status: 'OPEN' },
      { requestId: 'wrong-type', shelterId: 'near', itemType: 'JACKET', qtyOpen: 10, urgency: 3, status: 'OPEN' },
    ],
  })

  assert.deepEqual(options.map((option) => option.request.requestId), ['high-urgency', 'nearest-medium'])
  assert.ok(options[0].distanceKm > options[1].distanceKm)
})
