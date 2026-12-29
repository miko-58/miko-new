import { deleteField, doc, serverTimestamp, type Firestore, type Transaction } from 'firebase/firestore'

export type CleanupOptions = {
  reason: 'decline' | 'stop' | 'logout' | 'citizen'
  signal?: AbortSignal
}

export async function removeStoredLocation(
  db: Firestore, transaction: Transaction, uid: string, { reason, signal }: CleanupOptions,
) {
  const profile = doc(db, 'userProfiles', uid)
  const presence = doc(db, 'heroPresence', uid)
  signal?.throwIfAborted()
  const snapshot = await transaction.get(profile)
  signal?.throwIfAborted()

  // 座標は期限切れになると読めないため、同時に保存される通知で存在を確認する。
  if (reason === 'decline') {
    const data = snapshot.data() ?? {}
    const hasLegacy = 'heroLocation' in data || 'heroLocationUpdatedAt' in data
    if (!hasLegacy && !(await transaction.get(presence)).exists()) return
  }

  transaction.delete(doc(db, 'heroLocations', uid))
  transaction.delete(presence)
  transaction.update(profile, {
    heroLocation: deleteField(),
    heroLocationUpdatedAt: deleteField(),
    updatedAt: serverTimestamp(),
    ...(reason === 'citizen' ? { activeRole: 'citizen' } : {}),
  })
}

export function locationCleanupWarning(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  switch (code) {
    case 'permission-denied':
      return 'アクセス権限がないため、位置情報の削除を確認できません。管理者にお問い合わせください。'
    case 'unauthenticated':
      return 'ログイン状態を確認できません。再ログイン後に位置情報の削除をお試しください。'
    case 'unavailable':
    case 'deadline-exceeded':
      return '通信が完了しませんでした。接続を確認して位置情報の削除を再試行してください。'
    default:
      return '位置情報の削除を確認できません。時間をおいて再試行してください。'
  }
}
