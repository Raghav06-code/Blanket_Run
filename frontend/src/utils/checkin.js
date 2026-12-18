const bundleIdPattern = /^[A-Za-z0-9._-]{1,200}$/
const invalidCodeMessage = 'This is not a Blanket Run code.'

function validBundleId(value) {
  return typeof value === 'string'
    && bundleIdPattern.test(value)
    && value !== '.'
    && value !== '..'
}

function checkinOrigin(origin) {
  if (typeof origin !== 'string' || origin.length === 0) {
    throw new TypeError('An app origin is required to build a check-in URL.')
  }
  return new URL(origin).origin
}

export function createCheckinUrl(bundleId, origin = globalThis.location?.origin) {
  if (!validBundleId(bundleId)) throw new TypeError('A valid bundle ID is required.')
  return `${checkinOrigin(origin)}/checkin?b=${encodeURIComponent(bundleId)}`
}

export function parseCheckinPayload(value, origin = globalThis.location?.origin) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(invalidCodeMessage)
  }

  const rawValue = value.trim()
  if (rawValue.includes('://')) {
    try {
      const url = new URL(rawValue)
      const expectedOrigin = checkinOrigin(origin)
      const bundleId = url.searchParams.get('b')
      if (url.origin === expectedOrigin && url.pathname === '/checkin' && validBundleId(bundleId)) {
        return bundleId
      }
    } catch {
      throw new Error(invalidCodeMessage)
    }
    throw new Error(invalidCodeMessage)
  }

  if (validBundleId(rawValue)) return rawValue
  throw new Error(invalidCodeMessage)
}

export { invalidCodeMessage }
