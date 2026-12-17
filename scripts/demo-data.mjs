import { BatchWriteCommand, ScanCommand } from '@aws-sdk/lib-dynamodb'

const locationTypes = new Set(['COLLECTION_POINT', 'SHELTER'])
const tableVariables = {
  locations: 'LOCATIONS_TABLE',
  bundles: 'BUNDLES_TABLE',
  requests: 'REQUESTS_TABLE',
  deliveries: 'DELIVERIES_TABLE',
}
const testFixtureBundleIds = new Set(['bnd-test-1'])
const testFixtureRequestIds = new Set(['req-2001'])

function readDemoLocations(env) {
  let locations
  try {
    locations = JSON.parse(requiredEnvFrom(env, 'DEMO_LOCATIONS_JSON'))
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error('DEMO_LOCATIONS_JSON must be a valid JSON array.')
    }
    throw error
  }

  if (!Array.isArray(locations) || locations.length !== 8) {
    throw new Error('DEMO_LOCATIONS_JSON must contain exactly four collection points and four shelters.')
  }

  const counts = { COLLECTION_POINT: 0, SHELTER: 0 }
  const parsedLocations = locations.map((location) => {
    if (!location || !locationTypes.has(location.type)) {
      throw new Error('Each demo location needs type COLLECTION_POINT or SHELTER.')
    }
    if (typeof location.area !== 'string' || location.area.trim() === '') {
      throw new Error('Each demo location needs a real neighborhood name in area.')
    }
    if (!Number.isFinite(location.lat) || location.lat < -90 || location.lat > 90
      || !Number.isFinite(location.lng) || location.lng < -180 || location.lng > 180) {
      throw new Error(`Location ${location.area} needs valid latitude and longitude coordinates.`)
    }

    counts[location.type] += 1
    const index = String(counts[location.type]).padStart(2, '0')
    const isPoint = location.type === 'COLLECTION_POINT'
    let locationId
    if (isPoint) {
      locationId = index === '01' ? 'loc-cp-anna-nagar' : `demo-point-${index}`
    } else {
      locationId = index === '01' ? 'loc-sh-royapuram' : `demo-shelter-${index}`
    }
    return {
      locationId,
      type: location.type,
      name: `${isPoint ? 'Collection Point' : 'Night Shelter'} ${index}`,
      area: location.area.trim(),
      lat: location.lat,
      lng: location.lng,
      contact: 'Demo team',
    }
  })
  if (counts.COLLECTION_POINT !== 4 || counts.SHELTER !== 4) {
    throw new Error('DEMO_LOCATIONS_JSON must contain four locations of each type.')
  }
  return parsedLocations
}

function requiredEnvFrom(env, name) {
  const value = env[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Set ${name} in the environment before running this script.`)
  }
  return value.trim()
}

function tableName(env, key) {
  return requiredEnvFrom(env, tableVariables[key])
}

export function buildDemoData({ env = process.env, timestamp = Date.now() } = {}) {
  const locations = readDemoLocations(env)
  const points = locations.filter((location) => location.type === 'COLLECTION_POINT')
  const shelters = locations.filter((location) => location.type === 'SHELTER')
  const createdAt = (offset) => timestamp - offset

  const bundles = [
    { bundleId: 'demo-bundle-tight-10', collectionPointId: points[0].locationId, itemType: 'BLANKET', quantity: 10, note: 'Tightly packed blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(60_000) },
    { bundleId: 'demo-bundle-blanket-04', collectionPointId: points[1].locationId, itemType: 'BLANKET', quantity: 4, note: 'Clean, folded blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(55_000) },
    { bundleId: 'demo-bundle-jacket-06', collectionPointId: points[2].locationId, itemType: 'JACKET', quantity: 6, note: 'Mixed adult sizes', status: 'AVAILABLE', version: 1, createdAt: createdAt(50_000) },
    { bundleId: 'demo-bundle-blanket-08', collectionPointId: points[3].locationId, itemType: 'BLANKET', quantity: 8, note: 'Warm fleece blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(45_000) },
    { bundleId: 'demo-bundle-jacket-03', collectionPointId: points[0].locationId, itemType: 'JACKET', quantity: 3, note: 'Children sizes', status: 'AVAILABLE', version: 1, createdAt: createdAt(40_000) },
    { bundleId: 'demo-bundle-blanket-05', collectionPointId: points[1].locationId, itemType: 'BLANKET', quantity: 5, note: 'Wool blend', status: 'AVAILABLE', version: 1, createdAt: createdAt(35_000) },
    { bundleId: 'demo-bundle-jacket-07', collectionPointId: points[2].locationId, itemType: 'JACKET', quantity: 7, note: 'Warm adult coats', status: 'AVAILABLE', version: 1, createdAt: createdAt(30_000) },
    { bundleId: 'demo-bundle-blanket-02', collectionPointId: points[3].locationId, itemType: 'BLANKET', quantity: 2, note: 'Thermal blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(25_000) },
    { bundleId: 'demo-bundle-jacket-04', collectionPointId: points[0].locationId, itemType: 'JACKET', quantity: 4, note: 'Adult sizes', status: 'AVAILABLE', version: 1, createdAt: createdAt(20_000) },
    { bundleId: 'demo-bundle-blanket-06', collectionPointId: points[2].locationId, itemType: 'BLANKET', quantity: 6, note: 'Warm winter blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(15_000) },
    { bundleId: 'demo-bundle-jacket-05', collectionPointId: points[3].locationId, itemType: 'JACKET', quantity: 5, note: 'Mixed sizes', status: 'AVAILABLE', version: 1, createdAt: createdAt(10_000) },
    { bundleId: 'demo-bundle-blanket-03', collectionPointId: points[1].locationId, itemType: 'BLANKET', quantity: 3, note: 'Lightweight blankets', status: 'AVAILABLE', version: 1, createdAt: createdAt(5_000) },
  ]

  const requests = [
    { requestId: 'demo-request-tight-north', shelterId: shelters[0].locationId, itemType: 'BLANKET', qtyNeeded: 10, qtyOpen: 10, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Cold-night capacity is full', createdAt: createdAt(80_000), updatedAt: createdAt(80_000) },
    { requestId: 'demo-request-tight-east', shelterId: shelters[1].locationId, itemType: 'BLANKET', qtyNeeded: 10, qtyOpen: 10, qtyDelivered: 0, urgency: 2, status: 'OPEN', version: 1, note: 'Ten blankets needed for new arrivals', createdAt: createdAt(70_000), updatedAt: createdAt(70_000) },
    { requestId: 'demo-request-west-blankets', shelterId: shelters[2].locationId, itemType: 'BLANKET', qtyNeeded: 12, qtyOpen: 12, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Please use the west entrance', createdAt: createdAt(65_000), updatedAt: createdAt(65_000) },
    { requestId: 'demo-request-south-jackets', shelterId: shelters[3].locationId, itemType: 'JACKET', qtyNeeded: 8, qtyOpen: 8, qtyDelivered: 0, urgency: 2, status: 'OPEN', version: 1, note: 'Adult and teen sizes welcome', createdAt: createdAt(60_000), updatedAt: createdAt(60_000) },
    { requestId: 'demo-request-north-jackets', shelterId: shelters[0].locationId, itemType: 'JACKET', qtyNeeded: 15, qtyOpen: 15, qtyDelivered: 0, urgency: 1, status: 'OPEN', version: 1, note: 'Lower urgency, ongoing need', createdAt: createdAt(50_000), updatedAt: createdAt(50_000) },
    { requestId: 'demo-request-east-blankets', shelterId: shelters[1].locationId, itemType: 'BLANKET', qtyNeeded: 6, qtyOpen: 6, qtyDelivered: 0, urgency: 3, status: 'OPEN', version: 1, note: 'Additional blankets for tonight', createdAt: createdAt(40_000), updatedAt: createdAt(40_000) },
  ]

  return { locations, bundles, requests, deliveries: [] }
}

function chunks(items, size) {
  const groups = []
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size))
  }
  return groups
}

async function writeBatch(client, table, requests) {
  let pending = requests
  for (let attempt = 0; pending.length > 0 && attempt < 8; attempt += 1) {
    const result = await client.send(new BatchWriteCommand({
      RequestItems: { [table]: pending },
    }))
    pending = result.UnprocessedItems?.[table] ?? []
    if (pending.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(100 * (2 ** attempt), 2000)))
    }
  }
  if (pending.length > 0) {
    throw new Error(`DynamoDB left ${pending.length} unprocessed writes for ${table}.`)
  }
}

export async function putDemoData(client, data, env = process.env) {
  for (const [key, items] of Object.entries({
    locations: data.locations,
    bundles: data.bundles,
    requests: data.requests,
    deliveries: data.deliveries,
  })) {
    const table = tableName(env, key)
    for (const group of chunks(items, 25)) {
      await writeBatch(client, table, group.map((Item) => ({ PutRequest: { Item } })))
    }
  }
}

export async function deleteDemoData(client, data, env = process.env) {
  const deliveryTable = tableName(env, 'deliveries')
  const bundleIds = new Set([
    ...data.bundles.map((bundle) => bundle.bundleId),
    ...testFixtureBundleIds,
  ])
  const requestIds = new Set([
    ...data.requests.map((request) => request.requestId),
    ...testFixtureRequestIds,
  ])
  const isDemoDelivery = (delivery) => (
    bundleIds.has(delivery.bundleId)
    || requestIds.has(delivery.requestId)
    || delivery.bundleId?.startsWith('demo-')
    || delivery.requestId?.startsWith('demo-')
  )
  const demoDeliveries = data.deliveries.filter(isDemoDelivery)
  let lastEvaluatedKey
  do {
    const result = await client.send(new ScanCommand({
      TableName: deliveryTable,
      ProjectionExpression: 'deliveryId, bundleId, requestId',
      ...(lastEvaluatedKey ? { ExclusiveStartKey: lastEvaluatedKey } : {}),
    }))
    demoDeliveries.push(...(result.Items ?? []).filter(isDemoDelivery))
    lastEvaluatedKey = result.LastEvaluatedKey
  } while (lastEvaluatedKey)

  const uniqueDeliveryKeys = new Map(
    demoDeliveries.map((delivery) => [delivery.deliveryId, { deliveryId: delivery.deliveryId }]),
  )
  for (const group of chunks([...uniqueDeliveryKeys.values()], 25)) {
    await writeBatch(client, deliveryTable, group.map((Key) => ({ DeleteRequest: { Key } })))
  }

  const tables = {
    bundles: ['bundleId', data.bundles],
    requests: ['requestId', data.requests],
    locations: ['locationId', data.locations],
  }
  for (const [tableKey, [partitionKey, items]] of Object.entries(tables)) {
    const table = tableName(env, tableKey)
    for (const group of chunks(items, 25)) {
      const requests = group.map((item) => ({
        DeleteRequest: {
          Key: { [partitionKey]: item[partitionKey] },
        },
      }))
      await writeBatch(client, table, requests)
    }
  }
}
