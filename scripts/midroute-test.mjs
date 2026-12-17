import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider'
import { createDocumentClient } from './aws.mjs'
import { createPasswordAuthCommand } from './cognito-auth.mjs'
import { printError, printLine, printTitle } from './console.mjs'
import { loadEnvFile, requiredFileEnv } from './env.mjs'
import { resetMidrouteFixtures } from './midroute-fixtures.mjs'

const bundleId = 'bnd-test-1'
const requestId = 'req-2001'
const pollIntervalMs = 500
const pollTimeoutMs = 15_000
const authorizationHeader = 'Authorization'

function apiBaseUrl(env) {
  const value = requiredFileEnv('API_URL', env).replace(/\/+$/, '')
  const url = new URL(value)
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost)) {
    throw new Error('API_URL must use HTTPS, except for a localhost test API.')
  }
  return value
}

function requiredShelterCredential(env, name, fallbackName) {
  const value = env[name] || env[fallbackName]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Set ${name} or ${fallbackName} in scripts/.env.`)
  }
  return value
}

async function signIn(client, username, password, clientId) {
  const result = await client.send(createPasswordAuthCommand({ clientId, username, password }))
  const idToken = result.AuthenticationResult?.IdToken
  if (!idToken) {
    throw new Error('Cognito did not return an ID token; check the user status and auth flow.')
  }
  return idToken
}

async function apiRequest(baseUrl, path, token, { method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      [authorizationHeader]: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  })
  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { status: response.status, data, text }
}

function responseDetail(response) {
  const message = response.data?.message
  return typeof message === 'string' ? message : response.text.trim().slice(0, 500)
}

function requireStatus(response, expectedStatus, action) {
  if (response.status !== expectedStatus) {
    const detail = responseDetail(response)
    throw new Error(`${action} returned HTTP ${response.status}${detail ? `: ${detail}` : '.'}`)
  }
  if (response.data === null) {
    throw new Error(`${action} returned HTTP ${expectedStatus} with an invalid JSON body.`)
  }
  return response.data
}

function maxFeedTimestamp(events) {
  return events.reduce((max, event) => (
    Number.isFinite(event.ts) ? Math.max(max, event.ts) : max
  ), 0)
}

function delay(durationMs) {
  return new Promise((resolve) => setTimeout(resolve, durationMs))
}

try {
  printTitle('Blanket Run mid-route request-change test')
  const environmentConfirmation = process.env.MIDROUTE_TEST_CONFIRM?.trim()
  const env = await loadEnvFile(new URL('./.env', import.meta.url))
  const confirmation = environmentConfirmation || env.MIDROUTE_TEST_CONFIRM
  if (confirmation !== 'I_OWN_THIS_API') {
    throw new Error('Set MIDROUTE_TEST_CONFIRM=I_OWN_THIS_API to run this cancellation test against the configured API.')
  }

  const baseUrl = apiBaseUrl(env)
  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION
  if (!region) throw new Error('Set AWS_REGION or AWS_DEFAULT_REGION in scripts/.env.')
  const clientId = requiredFileEnv('COGNITO_APP_CLIENT_ID', env)
  const volunteerUsername = requiredFileEnv('VOLUNTEER_1_USERNAME', env)
  const volunteerPassword = requiredFileEnv('VOLUNTEER_1_PASSWORD', env)
  const shelterUsername = requiredShelterCredential(env, 'SHELTER_USERNAME', 'DEMO_SHELTER_USERNAME')
  const shelterPassword = requiredShelterCredential(env, 'SHELTER_PASSWORD', 'DEMO_SHELTER_PASSWORD')

  printLine('Resetting the mid-route test bundle, request, and prior deliveries.', 'yellow')
  await resetMidrouteFixtures(createDocumentClient(), env)
  printLine('Mid-route test fixtures reset.', 'green')

  const cognito = new CognitoIdentityProviderClient({ region })
  const [volunteerToken, shelterToken] = await Promise.all([
    signIn(cognito, volunteerUsername, volunteerPassword, clientId),
    signIn(cognito, shelterUsername, shelterPassword, clientId),
  ])
  printLine('Volunteer and shelter users signed in.', 'yellow')

  const claimResponse = await apiRequest(baseUrl, '/deliveries', volunteerToken, {
    method: 'POST',
    body: { bundleId, requestId },
  })
  if (claimResponse.status === 409) {
    throw new Error(`Claim returned HTTP 409: ${responseDetail(claimResponse) || 'Conflict.'}`)
  }
  const delivery = requireStatus(claimResponse, 201, 'Claiming the test bundle')
  if (typeof delivery.deliveryId !== 'string' || !delivery.deliveryId) {
    throw new Error('The claim response did not include a deliveryId.')
  }

  const openRequests = requireStatus(
    await apiRequest(baseUrl, '/requests?status=OPEN', volunteerToken),
    200,
    'Reading open requests',
  )
  if (!Array.isArray(openRequests)) throw new Error('GET /requests did not return an array.')
  const request = openRequests.find((item) => item.requestId === requestId)
  if (!request || !Number.isSafeInteger(request.version)) {
    throw new Error(`Open request ${requestId} was not found or has no valid version.`)
  }

  const priorFeed = requireStatus(
    await apiRequest(baseUrl, '/feed', volunteerToken),
    200,
    'Reading the activity feed',
  )
  if (!Array.isArray(priorFeed)) throw new Error('GET /feed did not return an array.')
  const baselineFeedTimestamp = maxFeedTimestamp(priorFeed)

  const patchResponse = await apiRequest(baseUrl, `/requests/${encodeURIComponent(requestId)}`, shelterToken, {
    method: 'PATCH',
    body: { expectedVersion: request.version, status: 'CANCELLED' },
  })
  const cancelledRequest = requireStatus(patchResponse, 200, 'Cancelling the shelter request')
  if (cancelledRequest.status !== 'CANCELLED') {
    throw new Error(`Request ${requestId} was not returned as CANCELLED.`)
  }

  const deadline = Date.now() + pollTimeoutMs
  let flaggedDelivery
  let reviewEvent
  do {
    const [deliveries, events] = await Promise.all([
      apiRequest(baseUrl, '/deliveries/mine', volunteerToken),
      apiRequest(baseUrl, '/feed', volunteerToken),
    ])
    const myDeliveries = requireStatus(deliveries, 200, 'Polling volunteer deliveries')
    const feed = requireStatus(events, 200, 'Polling the activity feed')
    if (!Array.isArray(myDeliveries) || !Array.isArray(feed)) {
      throw new Error('Delivery and feed endpoints must return arrays.')
    }

    flaggedDelivery = myDeliveries.find((item) => (
      item.deliveryId === delivery.deliveryId
      && item.requestId === requestId
      && item.needsReview === true
      && typeof item.reviewReason === 'string'
      && item.reviewReason.toLowerCase().includes('cancelled')
    ))
    reviewEvent = feed.find((event) => (
      event.type === 'DELIVERY_REVIEW_REQUIRED'
      && event.ts > baselineFeedTimestamp
      && typeof event.message === 'string'
      && event.message.toLowerCase().includes('cancelled')
    ))
    if (flaggedDelivery && reviewEvent) break
    if (Date.now() >= deadline) break
    await delay(Math.min(pollIntervalMs, deadline - Date.now()))
  } while (true)

  if (!flaggedDelivery) {
    throw new Error(`Delivery ${delivery.deliveryId} was not flagged for review within 15 seconds.`)
  }
  if (!reviewEvent) {
    throw new Error('No new DELIVERY_REVIEW_REQUIRED event mentioning cancellation appeared within 15 seconds.')
  }

  printLine('Mid-route change test passed: delivery flagged needsReview after request cancellation.', 'green')
} catch (error) {
  printError(error)
  process.exitCode = 1
}
