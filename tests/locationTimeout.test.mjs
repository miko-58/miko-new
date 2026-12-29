import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanupLocations } from '../frontend/api/_lib/locationCleanup.ts'
import { locationExpiry, isVisible } from '../frontend/src/lib/locationExpiry.ts'

test('pins disappear at five minutes without a new snapshot', () => {
  const deadline = locationExpiry(1000)
  assert.equal(isVisible(deadline, 300999), true)
  assert.equal(isVisible(deadline, 301000), false)
  assert.equal(isVisible(locationExpiry(2000), 301000), true)
  assert.equal(isVisible(NaN, 0), false)
})

test('daily cleanup handles multiple pages, preserves refreshed coordinates and profiles', async () => {
  const now = 2_000_000
  const rows = new Map(Array.from({ length: 102 }, (_, i) => [String(i), now - 900_000]))
  rows.set('recent', now - 899_999)
  const deleted = []
  let calls = 0
  const db = {
    collection(name) {
      if (name === 'heroPresence') return { doc: id => name + '/' + id }
      assert.equal(name, 'heroLocations')
      return { where(field, op, cutoff) {
        assert.deepEqual([field, op, cutoff.toMillis()], ['updatedAt', '<=', now - 900_000])
        return { limit: size => ({ size, cutoff: cutoff.toMillis() }) }
      } }
    },
    async runTransaction(fn) {
      if (++calls === 2) rows.set('101', now)
      assert.ok(calls <= 2)
      return fn({
        get({ size, cutoff }) {
          const docs = [...rows].filter(([, time]) => time <= cutoff).slice(0, size)
            .map(([id]) => ({ id, ref: 'heroLocations/' + id }))
          return { docs, size: docs.length }
        },
        delete(ref) {
          deleted.push(ref)
          if (ref.startsWith('heroLocations/')) rows.delete(ref.split('/')[1])
        },
      })
    },
  }
  assert.equal(await cleanupLocations(db, now), 101)
  assert.deepEqual([...rows.keys()], ['101', 'recent'])
  assert.equal(deleted.length, 202)
  assert.equal(deleted.filter(path => path.startsWith('heroPresence/')).length, 101)
})

import { logoutWithLocationCleanup } from '../frontend/src/lib/locationLogout.ts'

test('cleanup finishes before logout when online', async () => {
  const order = []
  const confirmed = await logoutWithLocationCleanup(
    async () => { order.push('deleted') },
    async () => { order.push('signed out') },
  )
  assert.equal(confirmed, true)
  assert.deepEqual(order, ['deleted', 'signed out'])
})

test('permission errors still sign out and require a warning', async () => {
  let calls = 0
  const confirmed = await logoutWithLocationCleanup(
    async () => { throw new Error('permission-denied') },
    async () => { calls++ },
  )
  assert.equal(confirmed, false)
  assert.equal(calls, 1)
})

test('a stalled deletion cannot hold the session open or retry after logout', async () => {
  let signal
  const confirmed = await logoutWithLocationCleanup(
    s => { signal = s; return new Promise(() => {}) },
    async () => { assert.equal(signal.aborted, true) },
    5,
  )
  assert.equal(confirmed, false)
  assert.throws(() => signal.throwIfAborted())
})

test('auth failures are not reported as successful logout', async () => {
  await assert.rejects(logoutWithLocationCleanup(async () => {}, async () => {
    throw new Error('sign-out failed')
  }), /sign-out failed/)
})
