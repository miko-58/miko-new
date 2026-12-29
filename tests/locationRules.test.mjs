import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { removeStoredLocation } from '../frontend/src/lib/locationCleanup.ts'
import { collection, deleteDoc, runTransaction, doc, getDocFromServer, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore'

let env
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nearu-participation',
    firestore: { host: '127.0.0.1', port: 8089, rules: readFileSync('firebase/firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    await setDoc(doc(db, 'userProfiles/hero'), { activeRole: 'hero' })
    await setDoc(doc(db, 'userProfiles/legacy'), { activeRole: 'hero', heroLocation: { latitude: 1 } })
  })
})
after(async () => { await env?.cleanup() })

test('only the hero can publish, and coordinates require an authenticated fresh single read', async () => {
  const owner = env.authenticatedContext('hero').firestore()
  const viewer = env.authenticatedContext('viewer').firestore()
  const coords = { latitude: 1, longitude: 2 }
  function publish(db, updatedAt) {
    const batch = writeBatch(db)
    batch.set(doc(db, 'heroLocations/hero'), { ...coords, updatedAt })
    batch.set(doc(db, 'heroPresence/hero'), { updatedAt })
    return batch.commit()
  }
  await assertFails(publish(viewer, serverTimestamp()))
  await assertFails(publish(owner, new Date(Date.now() + 600000)))
  await assertFails(updateDoc(doc(owner, 'userProfiles/hero'), { heroLocation: coords }))
  await assertFails(getDocFromServer(doc(viewer, 'userProfiles/legacy')))
  await assertSucceeds(publish(owner, serverTimestamp()))
  await assertSucceeds(getDocFromServer(doc(viewer, 'heroLocations/hero')))
  await assertFails(deleteDoc(doc(owner, 'heroPresence/hero')))
  await assertFails(getDocFromServer(doc(env.unauthenticatedContext().firestore(), 'heroLocations/hero')))
  await assertFails(getDocs(collection(viewer, 'heroLocations')))
  await env.withSecurityRulesDisabled(context =>
    updateDoc(doc(context.firestore(), 'heroLocations/hero'), { updatedAt: new Date(Date.now() - 301000) }))
  await assertFails(getDocFromServer(doc(viewer, 'heroLocations/hero')))
  const decline = () => runTransaction(owner, tx => removeStoredLocation(owner, tx, 'hero', { reason: 'decline' }))
  await assertSucceeds(decline())
  await assertSucceeds(decline())
  await assertSucceeds(publish(owner, serverTimestamp()))
  await updateDoc(doc(owner, 'userProfiles/hero'), { activeRole: 'citizen' })
  await assertFails(getDocFromServer(doc(viewer, 'heroLocations/hero')))
})
