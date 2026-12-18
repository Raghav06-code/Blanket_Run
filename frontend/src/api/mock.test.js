import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from './errors.js'
import { mockApi } from './mock.js'

test('mock seed demonstrates both handoff races and preserves request stock', async () => {
  const locations = await mockApi.getLocations()
  const bundles = await mockApi.getBundles()
  const requests = await mockApi.getRequests()
  const checkinRequestStock = requests.map(({ requestId, qtyOpen, qtyDelivered }) => ({ requestId, qtyOpen, qtyDelivered }))
  const repeatedCheckin = await mockApi.checkinBundle('bundle-enroute-08')
  assert.equal(repeatedCheckin.status, 'PICKED_UP')
  assert.equal(repeatedCheckin.alreadyCheckedIn, true)
  assert.deepEqual(
    (await mockApi.getRequests()).map(({ requestId, qtyOpen, qtyDelivered }) => ({ requestId, qtyOpen, qtyDelivered })),
    checkinRequestStock,
  )

  assert.equal(locations.filter((location) => location.type === 'COLLECTION_POINT').length, 4)
  assert.equal(locations.filter((location) => location.type === 'SHELTER').length, 4)
  assert.deepEqual(
    locations.map(({ name, lat, lng }) => [name, lat, lng]),
    [
      ['Anna Nagar', 13.085, 80.2101],
      ['T. Nagar', 13.0418, 80.2341],
      ['Adyar', 13.0012, 80.2565],
      ['Velachery', 12.9815, 80.218],
      ['Royapuram', 13.1137, 80.2954],
      ['Perambur', 13.1167, 80.2333],
      ['Egmore', 13.0732, 80.2609],
      ['Mylapore', 13.0368, 80.2676],
    ],
  )
  assert.equal(bundles.length, 12)
  assert.equal(requests.length, 6)
  assert.equal(bundles.filter((bundle) => bundle.itemType === 'BLANKET' && bundle.quantity === 10).length, 1)
  assert.equal(requests.filter((request) => request.qtyNeeded === 10).length, 2)
  assert.equal((await mockApi.getMatches()).filter((match) => match.bundle.bundleId === 'bundle-tight-10').length, 2)

  const pickupTestDelivery = await mockApi.createDelivery({
    bundleId: 'bundle-blanket-04',
    requestId: 'request-enroute-west',
  })
  const stockBeforePickup = (await mockApi.getRequests())
    .find((request) => request.requestId === 'request-enroute-west')
  const pickupResult = await mockApi.checkinBundle('bundle-blanket-04')
  assert.equal(pickupResult.status, 'PICKED_UP')
  assert.equal(pickupResult.alreadyCheckedIn, false)
  const checkedInDelivery = (await mockApi.getMyDeliveries())
    .find((delivery) => delivery.deliveryId === pickupTestDelivery.deliveryId)
  assert.equal(checkedInDelivery.checkedInVia, 'QR')
  assert.ok(Number.isFinite(checkedInDelivery.pickedUpAt))
  const stockAfterPickup = (await mockApi.getRequests())
    .find((request) => request.requestId === 'request-enroute-west')
  assert.equal(stockAfterPickup.qtyOpen, stockBeforePickup.qtyOpen)
  assert.equal(stockAfterPickup.qtyDelivered, stockBeforePickup.qtyDelivered)
  await mockApi.cancelDelivery(pickupTestDelivery.deliveryId)

  const reviewTestDelivery = await mockApi.createDelivery({
    bundleId: 'bundle-blanket-04',
    requestId: 'request-enroute-west',
  })
  const change = await mockApi.simulateShelterChange()
  assert.equal(change.deliveries.length, 2)
  assert.equal(change.deliveries.every((delivery) => delivery.needsReview), true)
  await assert.rejects(
    mockApi.checkinBundle('bundle-blanket-04'),
    (error) => error instanceof ApiError && error.code === 'NEEDS_REVIEW',
  )
  await mockApi.cancelDelivery(reviewTestDelivery.deliveryId)

  const redirected = await mockApi.redirectDelivery('delivery-enroute-demo', { newRequestId: 'request-tight-east' })
  assert.equal(redirected.status, 'PICKED_UP')
  assert.equal(redirected.needsReview, false)
  let requestsAfterRedirect = await mockApi.getRequests()
  assert.equal(requestsAfterRedirect.find((request) => request.requestId === 'request-enroute-west').qtyOpen, 12)
  assert.equal(requestsAfterRedirect.find((request) => request.requestId === 'request-tight-east').qtyOpen, 2)

  await mockApi.cancelDelivery(redirected.deliveryId)
  assert.equal((await mockApi.getBundles()).find((bundle) => bundle.bundleId === 'bundle-enroute-08').status, 'AVAILABLE')
  requestsAfterRedirect = await mockApi.getRequests()
  assert.equal(requestsAfterRedirect.find((request) => request.requestId === 'request-tight-east').qtyOpen, 10)

  for (const request of await mockApi.getRequests()) {
    const deliveries = await mockApi.getMyDeliveries()
    const activeQuantity = deliveries
      .filter((delivery) => delivery.requestId === request.requestId && ['CLAIMED', 'PICKED_UP'].includes(delivery.status))
      .reduce((total, delivery) => total + delivery.qty, 0)
    assert.equal(request.qtyNeeded, request.qtyOpen + activeQuantity + request.qtyDelivered)
  }

  const armed = await mockApi.simulateOtherVolunteerClaim('bundle-tight-10', 'request-tight-north')
  assert.equal(armed.bundleId, 'bundle-tight-10')
  assert.equal((await mockApi.getBundles()).find((bundle) => bundle.bundleId === armed.bundleId).status, 'AVAILABLE')
  await assert.rejects(
    mockApi.createDelivery({ bundleId: armed.bundleId, requestId: armed.requestId }),
    (error) => error instanceof ApiError && error.status === 409,
  )

  const claimedBundle = (await mockApi.getBundles()).find((bundle) => bundle.bundleId === armed.bundleId)
  const affectedRequest = (await mockApi.getRequests()).find((request) => request.requestId === armed.requestId)
  assert.equal(claimedBundle.status, 'CLAIMED')
  assert.equal(claimedBundle.claimedBy, 'demo-other-volunteer')
  assert.equal(affectedRequest.qtyOpen, 0)

  const shelterRequest = (await mockApi.getRequests()).find((request) => request.requestId === 'request-tight-east')
  const updatedRequest = await mockApi.updateRequest(shelterRequest.requestId, {
    expectedVersion: shelterRequest.version,
    itemType: 'JACKET',
  })
  assert.equal(updatedRequest.itemType, 'JACKET')
  assert.equal(updatedRequest.qtyNeeded, updatedRequest.qtyOpen + updatedRequest.qtyDelivered)
})
