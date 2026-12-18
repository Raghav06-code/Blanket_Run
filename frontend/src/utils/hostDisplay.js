import { relativeTime } from './relativeTime.js'

const DAY_MS = 24 * 60 * 60 * 1000
const RELATIVE_TIME_LIMIT_MS = 365 * DAY_MS
const MIN_PLAUSIBLE_TIMESTAMP = Date.UTC(2000, 0, 1)

function toTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const timestamp = value > 0 && value < 100_000_000_000 ? value * 1000 : value
    return Number.isFinite(new Date(timestamp).getTime()) ? timestamp : null
  }

  if (typeof value !== 'string' || value.trim() === '') return null
  const numericValue = Number(value)
  if (Number.isFinite(numericValue)) return toTimestamp(numericValue)
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

export function formatBundleUpdated(value, now = Date.now()) {
  const timestamp = toTimestamp(value)
  if (timestamp === null || timestamp < MIN_PLAUSIBLE_TIMESTAMP || timestamp > now + DAY_MS) {
    return '—'
  }
  if (now - timestamp > RELATIVE_TIME_LIMIT_MS) {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(timestamp)
  }
  return relativeTime(timestamp, now)
}

export function getClaimedByLabel(bundle) {
  const name = bundle.claimedByName ?? bundle.volunteerName
  if (typeof name === 'string' && name.trim()) return name.trim()

  const email = bundle.claimedByEmail ?? bundle.volunteerEmail
  if (typeof email === 'string' && email.trim()) return email.trim()

  const claimedBy = typeof bundle.claimedBy === 'string' ? bundle.claimedBy.trim() : ''
  if (!claimedBy) return '—'
  if (claimedBy.includes('@')) return claimedBy
  return `Volunteer ${claimedBy.slice(0, 8)}`
}
