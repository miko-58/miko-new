import { initializeApp } from 'firebase/app'
import { browserSessionPersistence, connectAuthEmulator, getAuth, setPersistence } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

const app = initializeApp({
  apiKey: 'demo-local-key',
  projectId: 'demo-nearu-local',
  authDomain: 'demo-nearu-local.firebaseapp.com',
  appId: '1:123456789:web:demo',
}, 'nearu-local')

export const auth = getAuth(app)
connectAuthEmulator(auth, 'http://127.0.0.1:9099')
export const db = getFirestore(app)
connectFirestoreEmulator(db, '127.0.0.1', 8090)
export const authPersistenceReady = setPersistence(auth, browserSessionPersistence)
