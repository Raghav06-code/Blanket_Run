import { ApiError } from './errors.js'

const now = Date.now()
const mockUserId = 'mock-volunteer'
let nextId = 1

const locations = [
  { locationId: 'point-central', type: 'COLLECTION_POINT', name: 'Anna Nagar', area: 'Anna Nagar', lat: 13.085, lng: 80.2101, contact: 'Anna Nagar collection team' },
  { locationId: 'point-east', type: 'COLLECTION_POINT', name: 'T. Nagar', area: 'T. Nagar', lat: 13.0418, lng: 80.2341, contact: 'T. Nagar collection team' },
  { locationId: 'point-west', type: 'COLLECTION_POINT', name: 'Adyar', area: 'Adyar', lat: 13.0012, lng: 80.2565, contact: 'Adyar collection team' },
  { locationId: 'point-south', type: 'COLLECTION_POINT', name: 'Velachery', area: 'Velachery', lat: 12.9815, lng: 80.218, contact: 'Velachery collection team' },
  { locationId: 'shelter-north', type: 'SHELTER', name: 'Royapuram', area: 'Royapuram', lat: 13.1137, lng: 80.2954, contact: 'Royapuram shelter desk' },
  { locationId: 'shelter-east', type: 'SHELTER', name: 'Perambur', area: 'Perambur', lat: 13.1167, lng: 80.2333, contact: 'Perambur shelter desk' },
  { locationId: 'shelter-west', type: 'SHELTER', name: 'Egmore', area: 'Egmore', lat: 13.0732, lng: 80.2609, contact: 'Egmore shelter desk' },
  { locationId: 'shelter-south', type: 'SHELTER', name: 'Mylapore', area: 'Mylapore', lat: 13.0368, lng: 80.2676, contact: 'Mylapore shelter desk' },
]

const bundles = [
  { bundleId: 'bundle-tight-10', collectionPointId: 'point-central', itemType: 'BLANKET', quantity: 10, note: 'Tightly packed blankets', status: 'AVAILABLE', version: 1, createdAt: now - 60_000 },
  { bundleId: 'bundle-blanket-04', collectionPointId: 'point-east', itemType: 'BLANKET', quantity: 4, note: 'Clean, folded blankets', status: 'AVAILABLE', version: 1, createdAt: now - 55_000 },
  { bundleId: 'bundle-jacket-06', collectionPointId: 'point-west', itemType: 'JACKET', quantity: 6, note: 'Mixed adult sizes', status: 'AVAILABLE', version: 1, createdAt: now - 50_000 },
  { bundleId: 'bundle-blanket-08', collectionPointId: 'point-south', itemType: 'BLANKET', quantity: 8, note: 'Warm fleece blankets', status: 'AVAILABLE', version: 1, createdAt: now - 45_000 },
  { bundleId: 'bundle-jacket-03', collectionPointId: 'point-central', itemType: 'JACKET', quantity: 3, note: 'Children sizes', status: 'AVAILABLE', version: 1, createdAt: now - 40_000 },
  { bundleId: 'bundle-blanket-05', collectionPointId: 'point-east', itemType: 'BLANKET', quantity: 5, note: 'Wool blend', status: 'AVAILABLE', version: 1, createdAt: now - 35_000 },
  { bundleId: 'bundle-jacket-07', collectionPointId: 'point-west', itemType: 'JACKET', quantity: 7, note: 'Warm adult coats', status: 'AVAILABLE', version: 1, createdAt: now - 30_000 },
  { bundleId: 'bundle-blanket-02', collectionPointId: 'point-south', itemType: 'BLANKET', quantity: 2, note: 'Thermal blankets', status: 'AVAILABLE', version: 1, createdAt: now - 25_000 },
  { bundleId: 'bundle-jacket-04', collectionPointId: 'point-central', itemType: 'JACKET', quantity: 4, note: 'Adult sizes', status: 'AVAILABLE', version: 1, createdAt: now - 20_000 },
  { bundleId: 'bundle-enroute-08', collectionPointId: 'point-east', itemType: 'BLANKET', quantity: 8, note: 'Delivery already en route', status: 'PICKED_UP', claimedBy: mockUserId, version: 2, createdAt: now - 15_000 },
  { bundleId: 'bundle-blanket-06', collectionPointId: 'point-west', itemType: 'BLANKET', quantity: 6, note: 'Warm winter blankets', status: 'AVAILABLE', version: 1, createdAt: now - 10_000 },
  { bundleId: 'bundle-jacket-05', collectionPointId: 'point-south', itemType: 'JACKET', quantity: 5, note: 'Mixed sizes', status: 'AVAILABLE', version: 1, createdAt: now - 5_000 },
]

const requests = [
  { requestId: 'request-tight-north', shelterId: 'shelter-north', itemType: 'BLANKET', qtyNeeded: 10, qtyOpen: 10, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Cold-night capacity is full', createdAt: now - 80_000, updatedAt: now - 80_000 },
  { requestId: 'request-tight-east', shelterId: 'shelter-east', itemType: 'BLANKET', qtyNeeded: 10, qtyOpen: 10, qtyDelivered: 0, urgency: 2, status: 'OPEN', version: 1, note: 'Ten blankets needed for new arrivals', createdAt: now - 70_000, updatedAt: now - 70_000 },
  { requestId: 'request-enroute-west', shelterId: 'shelter-west', itemType: 'BLANKET', qtyNeeded: 12, qtyOpen: 4, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Please use the west entrance', createdAt: now - 65_000, updatedAt: now - 65_000 },
  { requestId: 'request-south-jackets', shelterId: 'shelter-south', itemType: 'JACKET', qtyNeeded: 8, qtyOpen: 8, qtyDelivered: 0, urgency: 2, status: 'OPEN', version: 1, note: 'Adult and teen sizes welcome', createdAt: now - 60_000, updatedAt: now - 60_000 },
  { requestId: 'request-north-jackets', shelterId: 'shelter-north', itemType: 'JACKET', qtyNeeded: 15, qtyOpen: 15, qtyDelivered: 0, urgency: 1, status: 'OPEN', version: 1, note: 'Lower urgency, ongoing need', createdAt: now - 50_000, updatedAt: now - 50_000 },
  { requestId: 'request-east-blankets', shelterId: 'shelter-east', itemType: 'BLANKET', qtyNeeded: 6, qtyOpen: 6, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Additional blankets for tonight', createdAt: now - 40_000, updatedAt: now - 40_000 },
]

const deliveries = [
  {
    deliveryId: 'delivery-enroute-demo',
    bundleId: 'bundle-enroute-08',
    requestId: 'request-enroute-west',
    volunteerId: mockUserId,
    qty: 8,
    status: 'PICKED_UP',
    requestVersionAtClaim: 1,
    needsReview: false,
    reviewReason: null,
    claimExpiresAt: now + 20 * 60_000,
    createdAt: now - 3 * 60_000,
    updatedAt: now - 2 * 60_000,
  },
]

const feed = [
  { feed: 'GLOBAL', ts: now - 3 * 60_000, type: 'DELIVERY_PICKED_UP', message: 'A volunteer is en route with 8 blankets.', actor: 'Volunteer' },
  { feed: 'GLOBAL', ts: now - 5 * 60_000, type: 'BUNDLE_CREATED', message: 'A 10-blanket bundle is available at Anna Nagar.', actor: 'Collection point host' },
]

const clone = (value) => structuredClone(value)
const createId = (prefix) => `${prefix}-${Date.now()}-${nextId++}`
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0
const activeDeliveryStatuses = new Set(['CLAIMED', 'PICKED_UP'])
const bundleStatuses = new Set(['AVAILABLE', 'CLAIMED', 'PICKED_UP', 'DELIVERED'])
const requestStatuses = new Set(['OPEN', 'FULFILLED', 'CANCELLED'])
const simulatedClaims = new Map()

function invalid(message) {
  throw new ApiError(400, message)
}

function getById(records, key, id, label) {
  const record = records.find((item) => item[key] === id)
  if (!record) throw new ApiError(404, `${label} not found`)
  return record
}

function recordEvent(type, message, actor = 'Volunteer') {
  feed.unshift({ feed: 'GLOBAL', ts: Date.now(), type, message, actor })
}

function activeQuantityForRequest(requestId) {
  return deliveries
    .filter((delivery) => delivery.requestId === requestId && activeDeliveryStatuses.has(delivery.status))
    .reduce((total, delivery) => total + delivery.qty, 0)
}

async function createDeliveryForVolunteer(input, volunteerId) {
  const bundle = getById(bundles, 'bundleId', input?.bundleId, 'Bundle')
  const request = getById(requests, 'requestId', input?.requestId, 'Request')

  if (bundle.status !== 'AVAILABLE') throw new ApiError(409, 'Another volunteer has already claimed this bundle.')
  if (request.status !== 'OPEN' || request.qtyOpen < bundle.quantity) {
    throw new ApiError(409, 'The request no longer has enough open quantity for this bundle.')
  }
  if (bundle.itemType !== request.itemType) throw new ApiError(409, 'Bundle and request item types do not match.')

  const timestamp = Date.now()
  const delivery = {
    deliveryId: createId('delivery'),
    bundleId: bundle.bundleId,
    requestId: request.requestId,
    volunteerId,
    qty: bundle.quantity,
    status: 'CLAIMED',
    requestVersionAtClaim: request.version,
    needsReview: false,
    reviewReason: null,
    claimExpiresAt: timestamp + 30 * 60_000,
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  bundle.status = 'CLAIMED'
  bundle.claimedBy = volunteerId
  bundle.claimExpiresAt = delivery.claimExpiresAt
  bundle.version += 1
  request.qtyOpen -= bundle.quantity
  deliveries.unshift(delivery)
  recordEvent('DELIVERY_CLAIMED', `A volunteer claimed ${bundle.quantity} ${bundle.itemType.toLowerCase()}s.`, volunteerId)
  return clone(delivery)
}

function getDeliveryAndRecords(deliveryId) {
  const delivery = getById(deliveries, 'deliveryId', deliveryId, 'Delivery')
  const bundle = getById(bundles, 'bundleId', delivery.bundleId, 'Bundle')
  const request = getById(requests, 'requestId', delivery.requestId, 'Request')
  return { delivery, bundle, request }
}

function updateRequestDeliveryStatus(deliveryId, nextStatus) {
  const { delivery, bundle, request } = getDeliveryAndRecords(deliveryId)
  const expectedStatus = nextStatus === 'PICKED_UP' ? 'CLAIMED' : 'PICKED_UP'
  if (delivery.status !== expectedStatus) throw new ApiError(409, `Delivery must be ${expectedStatus.toLowerCase()} before this action.`)

  delivery.status = nextStatus
  delivery.updatedAt = Date.now()
  bundle.status = nextStatus === 'PICKED_UP' ? 'PICKED_UP' : 'DELIVERED'
  bundle.version += 1

  if (nextStatus === 'DELIVERED') {
    request.qtyDelivered += delivery.qty
    if (request.qtyDelivered === request.qtyNeeded) request.status = 'FULFILLED'
  }

  recordEvent(`DELIVERY_${nextStatus}`, `A delivery of ${delivery.qty} ${bundle.itemType.toLowerCase()}s was ${nextStatus.toLowerCase()}.`)
  return clone(delivery)
}

export const mockIdentity = {
  sub: mockUserId,
  username: 'volunteer@blanketrun.local',
  role: 'volunteers',
  groups: ['volunteers'],
}

export const mockApi = {
  async getLocations() {
    return clone(locations)
  },

  async getBundles(status) {
    if (status !== undefined && !bundleStatuses.has(status)) invalid('status is not a valid bundle status.')
    return clone(status ? bundles.filter((bundle) => bundle.status === status) : bundles)
  },

  async createBundle(input) {
    if (!input || !['BLANKET', 'JACKET'].includes(input.itemType) || !isPositiveInteger(input.quantity)) {
      invalid('itemType and a positive integer quantity are required.')
    }
    if (typeof input.collectionPointId !== 'string') invalid('collectionPointId is required.')
    if (input.note !== undefined && typeof input.note !== 'string') invalid('note must be a string.')
    const point = getById(locations, 'locationId', input.collectionPointId, 'Collection point')
    if (point.type !== 'COLLECTION_POINT') invalid('Bundles must belong to a collection point.')

    const bundle = {
      bundleId: createId('bundle'),
      collectionPointId: point.locationId,
      itemType: input.itemType,
      quantity: input.quantity,
      note: input.note ?? '',
      status: 'AVAILABLE',
      version: 1,
      createdAt: Date.now(),
    }
    bundles.unshift(bundle)
    recordEvent('BUNDLE_CREATED', `${bundle.quantity} ${bundle.itemType.toLowerCase()}s were added at ${point.name}.`, 'Collection point host')
    return clone(bundle)
  },

  async getRequests(status) {
    if (status !== undefined && !requestStatuses.has(status)) invalid('status is not a valid request status.')
    return clone(status ? requests.filter((request) => request.status === status) : requests)
  },

  async createRequest(input) {
    if (!input || !['BLANKET', 'JACKET'].includes(input.itemType) || !isPositiveInteger(input.qtyNeeded)) {
      invalid('itemType and a positive integer qtyNeeded are required.')
    }
    if (![1, 2, 3].includes(input.urgency)) invalid('urgency must be 1, 2, or 3.')
    if (typeof input.shelterId !== 'string') invalid('shelterId is required.')
    if (input.note !== undefined && typeof input.note !== 'string') invalid('note must be a string.')
    const shelter = getById(locations, 'locationId', input.shelterId, 'Shelter')
    if (shelter.type !== 'SHELTER') invalid('Requests must belong to a shelter.')

    const timestamp = Date.now()
    const request = {
      requestId: createId('request'),
      shelterId: shelter.locationId,
      itemType: input.itemType,
      qtyNeeded: input.qtyNeeded,
      qtyOpen: input.qtyNeeded,
      qtyDelivered: 0,
      urgency: input.urgency,
      status: 'OPEN',
      version: 1,
      note: input.note ?? '',
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    requests.unshift(request)
    recordEvent('REQUEST_CREATED', `${shelter.name} requested ${request.qtyNeeded} ${request.itemType.toLowerCase()}s.`, 'Shelter')
    return clone(request)
  },

  async updateRequest(requestId, input) {
    const request = getById(requests, 'requestId', requestId, 'Request')
    if (!input || !Number.isInteger(input.expectedVersion)) invalid('expectedVersion is required.')
    if (request.version !== input.expectedVersion) throw new ApiError(409, 'This request changed. Refresh and try again.')
    if (input.itemType !== undefined && !['BLANKET', 'JACKET'].includes(input.itemType)) invalid('itemType must be BLANKET or JACKET.')
    if (input.urgency !== undefined && ![1, 2, 3].includes(input.urgency)) invalid('urgency must be 1, 2, or 3.')
    if (input.note !== undefined && typeof input.note !== 'string') invalid('note must be a string.')
    if (input.qtyNeeded !== undefined && !isPositiveInteger(input.qtyNeeded)) invalid('qtyNeeded must be a positive integer.')
    if (input.status !== undefined && input.status !== 'CANCELLED') invalid('Only cancellation is supported for request status updates.')

    const delivered = request.qtyDelivered
    const active = activeQuantityForRequest(requestId)
    const nextQtyNeeded = input.qtyNeeded === undefined ? request.qtyNeeded : input.qtyNeeded
    if (nextQtyNeeded < delivered + active) {
      throw new ApiError(409, 'qtyNeeded cannot be less than delivered and currently active quantities.')
    }
    if (input.status === 'CANCELLED' && active > 0) {
      throw new ApiError(409, 'A request with active deliveries cannot be cancelled.')
    }

    request.qtyNeeded = nextQtyNeeded
    request.qtyOpen = nextQtyNeeded - delivered - active
    if (input.itemType !== undefined) request.itemType = input.itemType
    if (input.note !== undefined) request.note = input.note
    if (input.urgency !== undefined) request.urgency = input.urgency
    if (input.status === 'CANCELLED') request.status = 'CANCELLED'
    request.version += 1
    request.updatedAt = Date.now()

    for (const delivery of deliveries) {
      if (delivery.requestId === requestId && activeDeliveryStatuses.has(delivery.status)) {
        delivery.needsReview = true
        delivery.reviewReason = 'Shelter request changed after claim'
        delivery.updatedAt = request.updatedAt
      }
    }
    recordEvent('REQUEST_UPDATED', 'A shelter updated a request.', 'Shelter')
    return clone(request)
  },

  async getMatches() {
    const matches = []
    for (const request of requests) {
      if (request.status !== 'OPEN') continue
      for (const bundle of bundles) {
        if (bundle.status !== 'AVAILABLE' || bundle.itemType !== request.itemType || bundle.quantity > request.qtyOpen) continue
        matches.push({
          bundle: clone(bundle),
          request: clone(request),
          collectionPoint: clone(getById(locations, 'locationId', bundle.collectionPointId, 'Collection point')),
          shelter: clone(getById(locations, 'locationId', request.shelterId, 'Shelter')),
        })
      }
    }
    return matches
  },

  async createDelivery(input) {
    if (typeof input?.bundleId !== 'string' || typeof input?.requestId !== 'string') {
      invalid('bundleId and requestId are required.')
    }
    const simulatedRequestId = simulatedClaims.get(input.bundleId)
    if (simulatedRequestId) {
      simulatedClaims.delete(input.bundleId)
      await createDeliveryForVolunteer(
        { bundleId: input.bundleId, requestId: simulatedRequestId },
        'demo-other-volunteer',
      )
      throw new ApiError(409, 'Another volunteer claimed this bundle just before you. We refreshed the matches.')
    }
    return createDeliveryForVolunteer(input, mockUserId)
  },

  async getMyDeliveries() {
    return clone(deliveries.filter((delivery) => delivery.volunteerId === mockUserId))
  },

  async getDeliveries() {
    return clone(deliveries)
  },

  async checkinBundle(bundleId) {
    if (typeof bundleId !== 'string' || bundleId.trim().length === 0) {
      throw new ApiError(400, 'bundleId is required.', 'BUNDLE_ID_REQUIRED')
    }

    const delivery = deliveries.find((item) => (
      item.volunteerId === mockUserId
      && item.bundleId === bundleId
      && activeDeliveryStatuses.has(item.status)
    ))
    if (!delivery) {
      throw new ApiError(404, 'You have not claimed this bundle.', 'NO_ACTIVE_CLAIM')
    }
    if (delivery.status === 'PICKED_UP') {
      return {
        deliveryId: delivery.deliveryId,
        status: 'PICKED_UP',
        alreadyCheckedIn: true,
      }
    }
    if (delivery.needsReview) {
      throw new ApiError(
        409,
        'The shelter changed this request. Review the run before picking up.',
        'NEEDS_REVIEW',
      )
    }
    if (delivery.claimExpiresAt < Date.now()) {
      throw new ApiError(409, 'This claim has expired.', 'CLAIM_EXPIRED')
    }

    const bundle = bundles.find((item) => item.bundleId === bundleId)
    if (!bundle || bundle.status !== 'CLAIMED' || bundle.claimedBy !== mockUserId) {
      throw new ApiError(409, 'This pickup just changed. Refresh and try again.', 'STATE_CHANGED')
    }

    const timestamp = Date.now()
    const emailPrefix = mockIdentity.username.split('@')[0]
    delivery.status = 'PICKED_UP'
    delivery.updatedAt = timestamp
    delivery.pickedUpAt = timestamp
    delivery.checkedInVia = 'QR'
    bundle.status = 'PICKED_UP'
    bundle.updatedAt = timestamp
    bundle.version += 1
    recordEvent(
      'DELIVERY_PICKED_UP',
      `${emailPrefix} checked in bundle ${bundleId} by QR`,
      emailPrefix,
    )
    return {
      deliveryId: delivery.deliveryId,
      status: 'PICKED_UP',
      alreadyCheckedIn: false,
      pickedUpAt: timestamp,
      checkedInVia: 'QR',
    }
  },

  async pickupDelivery(deliveryId) {
    return updateRequestDeliveryStatus(deliveryId, 'PICKED_UP')
  },

  async deliverDelivery(deliveryId) {
    return updateRequestDeliveryStatus(deliveryId, 'DELIVERED')
  },

  async cancelDelivery(deliveryId) {
    const { delivery, bundle, request } = getDeliveryAndRecords(deliveryId)
    if (!activeDeliveryStatuses.has(delivery.status)) {
      throw new ApiError(409, 'Only an active delivery can be returned.')
    }
    request.qtyOpen += delivery.qty
    delivery.status = 'CANCELLED'
    delivery.needsReview = false
    delivery.reviewReason = null
    delivery.updatedAt = Date.now()
    bundle.status = 'AVAILABLE'
    delete bundle.claimedBy
    delete bundle.claimExpiresAt
    bundle.version += 1
    recordEvent('DELIVERY_CANCELLED', 'A volunteer released a claimed bundle.')
    return clone(delivery)
  },

  async redirectDelivery(deliveryId, input) {
    if (typeof input?.newRequestId !== 'string') invalid('newRequestId is required to redirect a delivery.')
    const { delivery, bundle, request: oldRequest } = getDeliveryAndRecords(deliveryId)
    if (!activeDeliveryStatuses.has(delivery.status)) throw new ApiError(409, 'Only an active delivery can be redirected.')
    const nextRequest = getById(requests, 'requestId', input.newRequestId, 'Request')
    if (nextRequest.requestId === oldRequest.requestId) invalid('Choose a different request for the redirect.')
    if (nextRequest.status !== 'OPEN' || nextRequest.itemType !== bundle.itemType || nextRequest.qtyOpen < delivery.qty) {
      throw new ApiError(409, 'The new request cannot accept this delivery.')
    }

    const redirectedStatus = delivery.status
    oldRequest.qtyOpen += delivery.qty
    nextRequest.qtyOpen -= delivery.qty
    delivery.status = 'CANCELLED'
    delivery.needsReview = false
    delivery.reviewReason = null
    delivery.updatedAt = Date.now()
    const redirected = {
      ...delivery,
      deliveryId: createId('delivery'),
      requestId: nextRequest.requestId,
      status: redirectedStatus,
      requestVersionAtClaim: nextRequest.version,
      needsReview: false,
      reviewReason: null,
      updatedAt: Date.now(),
    }
    deliveries.unshift(redirected)
    bundle.status = redirected.status === 'PICKED_UP' ? 'PICKED_UP' : 'CLAIMED'
    bundle.version += 1
    recordEvent('DELIVERY_REDIRECTED', 'A volunteer redirected a delivery to another shelter.')
    return clone(redirected)
  },

  async getFeed() {
    return clone([...feed].sort((a, b) => b.ts - a.ts))
  },

  async simulateOtherVolunteerClaim(bundleId = 'bundle-tight-10', requestId = 'request-tight-north') {
    const bundle = getById(bundles, 'bundleId', bundleId, 'Bundle')
    const request = getById(requests, 'requestId', requestId, 'Request')
    if (bundle.status !== 'AVAILABLE') throw new ApiError(409, 'This bundle is no longer available to simulate.')
    if (request.status !== 'OPEN' || request.itemType !== bundle.itemType || request.qtyOpen < bundle.quantity) {
      throw new ApiError(409, 'This bundle no longer fits the selected request.')
    }
    simulatedClaims.set(bundleId, requestId)
    return { bundleId, requestId }
  },

  async simulateShelterChange() {
    const request = getById(requests, 'requestId', 'request-enroute-west', 'Request')
    request.note = 'Updated: use the east entrance; staff will meet the volunteer.'
    request.version += 1
    request.updatedAt = Date.now()
    const flaggedDeliveries = []

    for (const delivery of deliveries) {
      if (delivery.requestId === request.requestId && activeDeliveryStatuses.has(delivery.status)) {
        delivery.needsReview = true
        delivery.reviewReason = 'Shelter request changed after claim'
        delivery.updatedAt = request.updatedAt
        flaggedDeliveries.push(clone(delivery))
      }
    }

    recordEvent('REQUEST_UPDATED', 'A shelter changed instructions while a volunteer was en route.', 'Shelter')
    return { request: clone(request), deliveries: flaggedDeliveries }
  },
}
