import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCheckinUrl, parseCheckinPayload } from './checkin.js'

const origin = 'https://blanket-run.example'

test('check-in QR URL encodes the bundle ID and contains only the app route and ID', () => {
  assert.equal(
    createCheckinUrl('bundle-123', origin),
    'https://blanket-run.example/checkin?b=bundle-123',
  )
})

test('scanner accepts an app check-in URL and a plain bundle ID', () => {
  const url = createCheckinUrl('bundle-123', origin)
  assert.equal(parseCheckinPayload(url, origin), 'bundle-123')
  assert.equal(parseCheckinPayload('bundle-123', origin), 'bundle-123')
})

test('scanner rejects external URLs, unrelated paths, and invalid payloads', () => {
  for (const payload of [
    'https://other.example/checkin?b=bundle-123',
    'https://blanket-run.example/not-checkin?b=bundle-123',
    'not a Blanket Run code',
    '',
  ]) {
    assert.throws(
      () => parseCheckinPayload(payload, origin),
      { message: 'This is not a Blanket Run code.' },
    )
  }
})
