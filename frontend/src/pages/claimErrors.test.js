import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError } from '../api/errors.js'
import { getFriendlyClaimError } from './claimErrors.js'

test('claim errors use server messages for conflicts and validation without exposing network errors', () => {
  assert.equal(getFriendlyClaimError(new ApiError(409, 'Bundle was just claimed.')), 'Bundle was just claimed.')
  assert.equal(getFriendlyClaimError(new ApiError(422, 'This bundle is too large.')), 'This bundle is too large.')
  assert.match(getFriendlyClaimError(new TypeError('Failed to fetch')), /connection was interrupted/i)
  assert.doesNotMatch(getFriendlyClaimError(new TypeError('Failed to fetch')), /Failed to fetch/)
})
