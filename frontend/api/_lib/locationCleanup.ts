import { Timestamp, type Firestore } from 'firebase-admin/firestore'

const retentionMs = 15 * 60_000

export async function cleanupLocations(db: Firestore, now = Date.now()) {
  const cutoff = Timestamp.fromMillis(now - retentionMs)
  const expired = db.collection('heroLocations').where('updatedAt', '<=', cutoff).limit(100)
  let deleted = 0
  // 同時に更新された位置を消さないよう、検索と削除を同じトランザクションで行う。
  while (true) {
    const count = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(expired)
      for (const location of snapshot.docs) {
        transaction.delete(location.ref)
        transaction.delete(db.collection('heroPresence').doc(location.id))
      }
      return snapshot.size
    })
    deleted += count
    if (count < 100) return deleted
  }
}
