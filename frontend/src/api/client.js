import { fetchAuthSession, signOut } from 'aws-amplify/auth'
import { isMockMode } from '../auth/amplifyConfig.js'
import { ApiError, SESSION_EXPIRED_EVENT } from './errors.js'
import { mockApi } from './mock.js'

const apiUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '')
const sessionExpiredMessage = 'Your sign-in session has expired. Please sign in again.'
let signOutPromise = null

async function signOutExpiredSession() {
  if (!signOutPromise) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }
    signOutPromise = signOut()
  }
  try {
    await signOutPromise
  } finally {
    signOutPromise = null
  }
}

export async function request(path, { method = 'GET', body } = {}) {
  if (!apiUrl) throw new ApiError(0, 'VITE_API_URL is not configured.')

  const session = await fetchAuthSession()
  const idToken = session.tokens?.idToken?.toString()
  if (!idToken) {
    await signOutExpiredSession()
    throw new ApiError(401, sessionExpiredMessage)
  }

  const headers = new Headers({ Authorization: `Bearer ${idToken}` })
  const options = { method, headers }
  if (body !== undefined) {
    headers.set('content-type', 'application/json')
    options.body = JSON.stringify(body)
  }

  const response = await fetch(`${apiUrl}${path}`, options)
  const text = await response.text()
  let data = null

  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      if (response.ok) throw new ApiError(response.status, 'The API returned an invalid JSON response.')
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      await signOutExpiredSession()
      throw new ApiError(401, sessionExpiredMessage)
    }
    const responseMessage = typeof data?.message === 'string' && data.message.trim()
      ? data.message
      : null
    const message = responseMessage
      ?? (response.status === 403
        ? 'Your account does not have permission to do that. Check that you are signed in with the right role.'
        : `Request failed (${response.status}).`)
    throw new ApiError(
      response.status,
      message,
      typeof data?.code === 'string' ? data.code : undefined,
    )
  }

  return data
}

const liveApi = {
  getLocations: () => request('/locations'),
  getBundles: (status) => request(`/bundles${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  createBundle: (input) => request('/bundles', { method: 'POST', body: input }),
  getRequests: (status) => request(`/requests${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  createRequest: (input) => request('/requests', { method: 'POST', body: input }),
  updateRequest: (requestId, input) => request(`/requests/${encodeURIComponent(requestId)}`, { method: 'PATCH', body: input }),
  getMatches: () => request('/matches'),
  createDelivery: (input) => request('/deliveries', { method: 'POST', body: input }),
  getDeliveries: () => request('/deliveries/mine'),
  checkinBundle: (bundleId) => request('/checkin', { method: 'POST', body: { bundleId } }),
  getMyDeliveries: () => request('/deliveries/mine'),
  pickupDelivery: (deliveryId) => request(`/deliveries/${encodeURIComponent(deliveryId)}/pickup`, { method: 'POST' }),
  deliverDelivery: (deliveryId) => request(`/deliveries/${encodeURIComponent(deliveryId)}/deliver`, { method: 'POST' }),
  cancelDelivery: (deliveryId) => request(`/deliveries/${encodeURIComponent(deliveryId)}/cancel`, { method: 'POST' }),
  redirectDelivery: (deliveryId, input) => request(`/deliveries/${encodeURIComponent(deliveryId)}/redirect`, { method: 'POST', body: input }),
  getFeed: () => request('/feed'),
}

const api = isMockMode ? mockApi : liveApi

export const getLocations = (...args) => api.getLocations(...args)
export const getBundles = (...args) => api.getBundles(...args)
export const createBundle = (...args) => api.createBundle(...args)
export const getRequests = (...args) => api.getRequests(...args)
export const createRequest = (...args) => api.createRequest(...args)
export const updateRequest = (...args) => api.updateRequest(...args)
export const getMatches = (...args) => api.getMatches(...args)
export const createDelivery = (...args) => api.createDelivery(...args)
export const getDeliveries = (...args) => api.getDeliveries(...args)
export const checkinBundle = (...args) => api.checkinBundle(...args)
export const getMyDeliveries = (...args) => api.getMyDeliveries(...args)
export const pickupDelivery = (...args) => api.pickupDelivery(...args)
export const deliverDelivery = (...args) => api.deliverDelivery(...args)
export const cancelDelivery = (...args) => api.cancelDelivery(...args)
export const redirectDelivery = (...args) => api.redirectDelivery(...args)
export const getFeed = (...args) => api.getFeed(...args)

export const mockControls = isMockMode
  ? {
      simulateOtherVolunteerClaim: (...args) => mockApi.simulateOtherVolunteerClaim(...args),
      simulateShelterChange: () => mockApi.simulateShelterChange(),
    }
  : null

export { ApiError }
