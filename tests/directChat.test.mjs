import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, addDoc } from 'firebase/firestore'
import { startDirectChat, endDirectChat, sendDirectMessage } from '../frontend/src/lib/directChat.ts'

let env
const clients = new Map()
const db = uid => {
  if (!clients.has(uid)) clients.set(uid, env.authenticatedContext(uid).firestore())
  return clients.get(uid)
}
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-nearu-participation', firestore: { host: '127.0.0.1', port: 8089, rules: readFileSync('firebase/firestore.rules', 'utf8') } })
})
after(async () => { await env?.cleanup() })
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async context => {
    await Promise.all([
      ['a', 'citizen'], ['b', 'hero'], ['c', 'citizen'], ['d', 'hero'],
    ].map(([uid, role]) => setDoc(doc(context.firestore(), 'userProfiles', uid), { profileName: uid, role })))
  })
})
test('each request creates a new room, with participant-only messages and member query', async () => {
  const id = await startDirectChat(db('a'), 'a', 'b')
  await sendDirectMessage(db('a'), id, 'a', 'こんにちは')
  await assertSucceeds(getDocs(collection(db('b'), 'directChats', id, 'messages')))
  await assertFails(getDoc(doc(db('c'), 'directChats', id)))
  await assertFails(getDocs(collection(db('c'), 'directChats', id, 'messages')))
  await assertFails(sendDirectMessage(db('c'), id, 'c', 'unauthorized'))
  await assertFails(sendDirectMessage(db('a'), id, 'b', 'spoof'))
  await endDirectChat(db('a'), 'a', id)
  const nextId = await startDirectChat(db('a'), 'a', 'b')
  assert.notEqual(nextId, id)
  const list = await getDocs(query(collection(db('a'), 'directChats'), where('members', 'array-contains', 'a')))
  assert.equal(list.size, 2)
  await assertFails(getDocs(collection(db('a'), 'directChats')))
})
test('a hero can receive simultaneous conversations from different citizens', async () => {
  const results = await Promise.allSettled([
    startDirectChat(db('a'), 'a', 'b'), startDirectChat(db('c'), 'c', 'b'),
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 2)
  await assert.rejects(startDirectChat(db('b'), 'b', 'd'))
  await assert.rejects(startDirectChat(db('d'), 'd', 'b'))
})
test('a citizen can have only one active request at a time', async () => {
  await startDirectChat(db('a'), 'a', 'b')
  await assert.rejects(startDirectChat(db('a'), 'a', 'd'), /現在のやり取りを終了/)
})
test('hero pairs cannot start a direct chat', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await Promise.all(['a', 'b'].map(uid => updateDoc(doc(context.firestore(), 'userProfiles', uid), { role: 'hero' })))
  })
  await assert.rejects(startDirectChat(db('a'), 'a', 'b'), /市民として/)

  const id = 'abcdefghijklmnopqrst'
  const batch = writeBatch(db('a'))
  batch.set(doc(db('a'), 'directChats', id), {
    members: ['a', 'b'], names: { a: 'a', b: 'b' }, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  await assertFails(batch.commit())
})
test('only a citizen can leave one rating and two result photos for a hero', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'userProfiles', 'a'), { role: 'citizen' }, { merge: true })
    await setDoc(doc(context.firestore(), 'userProfiles', 'b'), { role: 'hero' }, { merge: true })
  })
  const id = await startDirectChat(db('a'), 'a', 'b')
  const result = doc(db('a'), 'userProfiles', 'b', 'ratings', id)
  const data = {
    citizenUid: 'a', rating: 5,
    outerPhotoUrl: 'https://example.test/result-outer.jpg',
    innerPhotoUrl: 'https://example.test/result-inner.jpg',
    createdAt: serverTimestamp(),
  }
  await assertSucceeds(setDoc(result, data))
  await assertFails(setDoc(result, { ...data, rating: 1 }))
  await assertFails(setDoc(doc(db('b'), 'userProfiles', 'b', 'ratings', id), { ...data, citizenUid: 'b' }))
})
test('only the citizen requester can end, and a new request keeps the old history closed', async () => {
  const id = await startDirectChat(db('a'), 'a', 'b')
  await sendDirectMessage(db('a'), id, 'a', '残す履歴')
  await assert.rejects(endDirectChat(db('b'), 'b', id), /始めた市民だけ/)
  await endDirectChat(db('a'), 'a', id)
  assert.equal((await getDoc(doc(db('a'), 'directChats', id))).data().status, 'closed')
  await assertFails(sendDirectMessage(db('b'), id, 'b', 'closed'))
  await endDirectChat(db('a'), 'a', id) // 終了済みの再操作で他の会話へ影響しない。
  const next = await startDirectChat(db('a'), 'a', 'b')
  assert.notEqual(next, id)
  assert.equal((await getDocs(collection(db('a'), 'directChats', id, 'messages'))).size, 1)
  await assertFails(sendDirectMessage(db('b'), id, 'b', '再開'))
  await sendDirectMessage(db('b'), next, 'b', '新しい依頼')
})
test('direct writes cannot change participants or delete history', async () => {
  const id = await startDirectChat(db('a'), 'a', 'b')
  await assertFails(updateDoc(doc(db('b'), 'directChats', id), { status: 'closed', updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(doc(db('a'), 'directChats', id), { members: ['a', 'c'], updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(doc(db('a'), 'directChats', id)))
  const other = 'abcdefghijklmnopqrstu'
  const batch = writeBatch(db('a'))
  batch.set(doc(db('a'), 'directChats', other), { members: ['a', 'c'], names: { a: 'a', c: 'c' }, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  await assertFails(batch.commit())
  await assert.rejects(endDirectChat(db('c'), 'c', id))
  await assertSucceeds(updateDoc(doc(db('a'), 'directChats', id), { status: 'closed', updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(doc(db('a'), 'directChats', id), { status: 'active', updatedAt: serverTimestamp() }))
})
test('self chat, missing profile, invalid message and unauthenticated access fail', async () => {
  await assert.rejects(startDirectChat(db('a'), 'a', 'a'))
  await assert.rejects(startDirectChat(db('a'), 'a', 'missing'))
  const id = await startDirectChat(db('a'), 'a', 'b')
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'directChats', id)))
  for (const text of ['', '   ', 'x'.repeat(2001)]) {
    await assertFails(addDoc(collection(db('a'), 'directChats', id, 'messages'), { senderUid: 'a', text, createdAt: serverTimestamp() }))
  }
})
