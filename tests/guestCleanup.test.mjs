import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { cleanupGuests } from '../frontend/api/_lib/guestCleanup.ts'

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089')
const projectId = 'demo-nearu-participation'
const app = initializeApp({ projectId })
const db = getFirestore(app)
const now = Date.now()
const day = 86400000
const expired = Timestamp.fromMillis(now - day)
const photo = 'nearu/posts/12345678-1234-1234-1234-123456789abc'
let env
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8089 } })
  await env.clearFirestore()
})
after(async () => { await env?.cleanup(); await deleteApp(app) })

test('only an anonymous guest can record their own server time, not photo ownership', async () => {
  const client = env.authenticatedContext('guest', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
  const update = (id, data = { lastActiveAt: serverTimestamp() }) => setDoc(doc(client, 'guestSessions', id), data)
  await assertFails(update('other'))
  await assertFails(update('guest', { lastActiveAt: new Date(0) }))
  await assertSucceeds(update('guest'))
  await assertSucceeds(update('guest'))
  await assertFails(setDoc(doc(client, 'guestSessions/guest/uploads/bad'), { id: photo }))
  await db.doc('guestSessions/guest').update({ deleting: true })
  await assertFails(update('guest'))
  await assertFails(setDoc(doc(client, 'userProfiles/guest'), { helpedCount: 0, helpedByCount: 0, ratingSum: 0, ratingCount: 0 }))
})

test('24h boundary, linked accounts, counterpart data and retry after cloud failure', async () => {
  const deleted = []
  const auth = {
    async getUser(uid) {
      if (deleted.includes(uid)) throw Object.assign(new Error(), { code: 'auth/user-not-found' })
      return { providerData: uid === 'google' ? [{ providerId: 'google.com' }] : [] }
    },
    async deleteUser(uid) { deleted.push(uid) },
  }
  const batch = db.batch()
  for (const id of ['old', 'google', 'recent']) {
    batch.set(db.doc('guestSessions/' + id), { lastActiveAt: id === 'recent' ? Timestamp.fromMillis(now-day+1) : expired })
    batch.set(db.doc('userProfiles/' + id), { profileName: id })
  }
  batch.set(db.doc('directChats/pair'), {
    members:['old','recent'], requesterUid:'recent', names:{old:'a',recent:'b'},
    participantRoles:{old:'hero',recent:'citizen'},status:'closed',
  })
  batch.set(db.doc('userProfiles/old/ratings/pair'), {citizenUid:'recent'})
  batch.set(db.doc('heroLocations/old'), { latitude: 0 })
  batch.set(db.doc('heroPresence/old'), { updatedAt: expired })
  batch.set(db.doc('directChats/room'), {
    members: ['old','google'], requesterUid: 'old', names: {old:'secret', google:'keep'},
    participantRoles: {old:'citizen', google:'hero'}, status:'active',
  })
  for (const senderUid of ['old','google']) batch.set(db.doc('directChats/room/messages/'+senderUid), { senderUid })
  batch.set(db.doc('userProfiles/google/ratings/room'), { citizenUid:'old', outerPhotoUrl:'untrusted' })
  batch.set(db.doc('userProfiles/old/ratings/another'), { citizenUid:'google' })
  batch.set(db.doc('guestSessions/old/uploads/one'), { id: photo })
  batch.set(db.doc('helpPosts/post'), { authorUid:'old', acceptedHelperUid:'google', title:'secret' })
  batch.set(db.doc('helpPosts/post/private/location'), { location:'secret' })
  batch.set(db.doc('activeHelps/google'), { helpId:'post' })
  await batch.commit()

  const exists = async path => (await db.doc(path).get()).exists
  const result = await cleanupGuests(db, auth, async () => { throw Error('offline') }, now)
  assert.deepEqual(result, { deleted:0, failed:1 })
  assert.deepEqual(deleted, ['old'])
  assert.ok(await exists('guestSessions/old/uploads/one'))
  const photos = []
  assert.deepEqual(await cleanupGuests(db, auth, async id => photos.push(id), now), {deleted:1, failed:0})
  assert.deepEqual(photos, [photo])
  assert.deepEqual(deleted, ['old'])
  for (const path of ['heroLocations/old','heroPresence/old','userProfiles/old','directChats/room/messages/old',
    'userProfiles/google/ratings/room','helpPosts/post/private/location','activeHelps/google','guestSessions/old/uploads/one']) {
    assert.equal(await exists(path), false, path)
  }
  for (const path of ['userProfiles/google','userProfiles/recent','directChats/room/messages/google','userProfiles/old/ratings/another']) {
    assert.equal(await exists(path), true, path)
  }
  const room = (await db.doc('directChats/room').get()).data()
  assert.equal(room.status, 'closed')
  assert.equal(room.names.google, 'keep')
  assert.ok(!JSON.stringify(room).includes('secret'))
  assert.ok(!JSON.stringify((await db.doc('helpPosts/post').get()).data()).includes('secret'))
  assert.ok(await exists('userProfiles/old/ratings/pair'))
  await cleanupGuests(db, auth, async () => {}, now+1)
  assert.equal(await exists('userProfiles/old/ratings/pair'), false)
  assert.ok(await exists('userProfiles/old/ratings/another'))
})
