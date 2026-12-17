import { HttpError } from './http.mjs'

export function getClaims(event) {
  const claims = event?.requestContext?.authorizer?.jwt?.claims
  return claims && typeof claims === 'object' ? claims : {}
}

function hasAnyGroup(claims) {
  const groups = claims['cognito:groups']
  if (Array.isArray(groups)) return groups.length > 0
  if (typeof groups === 'string') return groups.replace(/[\[\]\s,]/g, '').length > 0
  return false
}

export function hasRole(claims, role) {
  const groups = claims['cognito:groups']
  if (Array.isArray(groups)) return groups.includes(role)
  if (typeof groups === 'string') return groups.includes(role)
  return false
}

export function requireAuthenticated(event) {
  const claims = getClaims(event)
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
    throw new HttpError(401, 'Authentication is required.')
  }
  return claims
}

export function requireRole(event, allowedRoles) {
  const claims = requireAuthenticated(event)
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles]
  const permitted = roles.some((role) => hasRole(claims, role))
    || (!hasAnyGroup(claims) && roles.includes('volunteers'))

  if (!permitted) throw new HttpError(403, 'You do not have permission to perform this action.')
  return claims
}
