import { useEffect, useState } from 'react'
import { fetchAuthSession } from 'aws-amplify/auth'

const rolePriority = ['admins', 'hosts', 'shelters', 'volunteers']

function getRoles(groupsClaim) {
  const recognized = rolePriority.filter((group) => {
    if (Array.isArray(groupsClaim)) return groupsClaim.includes(group)
    return typeof groupsClaim === 'string' && groupsClaim.includes(group)
  })
  return recognized.length ? recognized : ['volunteers']
}

export function useRole(user, mockMode = false) {
  const userKey = user?.userId ?? user?.username ?? null
  const [state, setState] = useState({ userKey: null, roles: [], locationId: null, error: null })

  useEffect(() => {
    if (mockMode || !userKey) return undefined

    let active = true
    fetchAuthSession()
      .then(({ tokens }) => {
        if (!active) return
        const claims = tokens?.idToken?.payload
        const roles = getRoles(claims?.['cognito:groups'])
        setState({ userKey, roles, locationId: claims?.['custom:locationId'] ?? null, error: null })
      })
      .catch((error) => {
        if (active) setState({ userKey, roles: [], locationId: null, error })
      })

    return () => {
      active = false
    }
  }, [userKey, mockMode])

  const roles = mockMode ? getRoles(user?.groups) : state.userKey === userKey ? state.roles : []
  const locationId = mockMode
    ? user?.locationId ?? null
    : state.userKey === userKey
      ? state.locationId
      : null
  const error = state.userKey === userKey ? state.error : null
  return {
    roles,
    locationId,
    primaryRole: roles[0] ?? null,
    isLoading: !mockMode && Boolean(userKey) && state.userKey !== userKey && !error,
    error,
    hasRole: (allowedRoles) => roles.some((role) => allowedRoles.includes(role)),
  }
}
