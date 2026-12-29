import { runTransaction } from 'firebase/firestore'
import { removeStoredLocation, type CleanupOptions } from './locationCleanup'
import { db } from './firebase'

let pausedUid: string | undefined

export function pauseSharing(uid?: string) {
  pausedUid = uid
}

export function sharingPaused(uid: string) {
  return uid === pausedUid
}

export function clearLocation(uid: string, options: CleanupOptions) {
  return runTransaction(db, transaction => removeStoredLocation(db, transaction, uid, options))
}
