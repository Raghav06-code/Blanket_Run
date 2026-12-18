import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatBundleUpdated, getClaimedByLabel } from './hostDisplay.js'

test('bundle update times handle missing, malformed, old, and current timestamps', () => {
  const now = Date.UTC(2026, 11, 18)
  assert.equal(formatBundleUpdated(undefined, now), '—')
  assert.equal(formatBundleUpdated('not-a-date', now), '—')
  assert.match(formatBundleUpdated(Date.UTC(2020, 0, 1), now), /2020/)
  assert.equal(formatBundleUpdated(now - 60_000, now), 'Updated 1m ago')
  assert.match(formatBundleUpdated(Math.floor(Date.UTC(2025, 0, 1) / 1000), now), /2025/)
})

test('claimed-by display prefers identity details and never exposes a full fallback ID', () => {
  assert.equal(getClaimedByLabel({ claimedByName: 'Asha Menon', claimedBy: 'sub-123456789' }), 'Asha Menon')
  assert.equal(getClaimedByLabel({ claimedByEmail: 'asha@example.com', claimedBy: 'sub-123456789' }), 'asha@example.com')
  assert.equal(getClaimedByLabel({ claimedBy: '12345678-1234-1234-1234-123456789abc' }), 'Volunteer 12345678')
  assert.equal(getClaimedByLabel({}), '—')
})
