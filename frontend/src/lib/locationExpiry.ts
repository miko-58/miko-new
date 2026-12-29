// firebase/firestore.rules の heroLocations の有効期間と揃える。
export function locationExpiry(updatedAt: number) {
  return updatedAt + 5 * 60_000
}

export function isVisible(expiresAt: number, now: number) {
  return Number.isFinite(expiresAt) && now < expiresAt
}
