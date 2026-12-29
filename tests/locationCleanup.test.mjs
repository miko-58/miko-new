import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase/app'
import { getFirestore } from 'firebase/firestore'
import { removeStoredLocation, locationCleanupWarning } from '../frontend/src/lib/locationCleanup.ts'

// 実際の参照パスだけを使い、読み書きは記録用のトランザクションに置き換える。
const app = initializeApp({ projectId: 'demo-cleanup' })
const db = getFirestore(app)
after(() => deleteApp(app))

function transaction(profile = {}, present = false) {
  const writes = []
  return {
    writes,
    async get(ref) {
      if (ref.path === 'userProfiles/u') return { data: () => profile }
      assert.equal(ref.path, 'heroPresence/u')
      if (present instanceof Error) throw present
      return { exists: () => present }
    },
    delete(ref) { writes.push(ref.path) },
    update(ref, fields) { writes.push([ref.path, fields]) },
  }
}

test('declining without stored data performs no writes', async () => {
  const tx = transaction()
  await removeStoredLocation(db, tx, 'u', { reason: 'decline' })
  assert.deepEqual(tx.writes, [])
})

for (const [name, profile, present] of [
  ['current', {}, true],
  ['legacy', { heroLocation: { latitude: 0, longitude: 0 } }, false],
  ['legacy timestamp', { heroLocationUpdatedAt: 0 }, false],
]) {
  test('declining clears ' + name + ' without changing role', async () => {
    const tx = transaction(profile, present)
    await removeStoredLocation(db, tx, 'u', { reason: 'decline' })
    assert.deepEqual(tx.writes.slice(0, 2), ['heroLocations/u', 'heroPresence/u'])
    const [path, fields] = tx.writes[2]
    assert.equal(path, 'userProfiles/u')
    assert.deepEqual(Object.keys(fields).sort(), ['heroLocation', 'heroLocationUpdatedAt', 'updatedAt'])
  })
}

test('permission, auth and connectivity failures are not treated as missing data', async () => {
  for (const [code, expected] of [
    ['permission-denied', /アクセス権限/], ['unauthenticated', /再ログイン/],
    ['unavailable', /通信/], ['deadline-exceeded', /通信/], ['unknown', /確認できません/],
  ]) {
    const error = Object.assign(new Error(code), { code })
    const tx = transaction({}, error)
    await assert.rejects(removeStoredLocation(db, tx, 'u', { reason: 'decline' }), error)
    assert.deepEqual(tx.writes, [])
    assert.match(locationCleanupWarning(error), expected)
  }
})

test('explicit stop, logout and citizen switch always clear both records', async () => {
  for (const reason of ['stop', 'logout', 'citizen']) {
    const tx = transaction()
    await removeStoredLocation(db, tx, 'u', { reason })
    assert.deepEqual(tx.writes.slice(0, 2), ['heroLocations/u', 'heroPresence/u'])
    assert.equal(tx.writes[2][1].activeRole, reason === 'citizen' ? 'citizen' : undefined)
  }
})
