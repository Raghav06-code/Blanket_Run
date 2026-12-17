import { ApiError } from '../api/errors.js'

export function getFriendlyClaimError(error) {
  if (error instanceof ApiError && error.status === 409) {
    return error.message || 'Another volunteer claimed this bundle. We’ve refreshed the available matches.'
  }
  if (error instanceof ApiError && error.status === 422) {
    return error.message || 'This bundle does not fit the shelter request. Choose another match.'
  }
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status >= 500) {
      return 'We couldn’t reach the ledger just now. Check your connection and try again.'
    }
    return error.message || 'We couldn’t claim this bundle. Please try another match.'
  }
  return 'Your connection was interrupted. Check your connection and try again.'
}
