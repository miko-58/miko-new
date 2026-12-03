import { useEffect } from 'react'
import { doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore'
import { useAuth } from '../contexts/AuthContext'
import { db } from '../lib/firebase'

type Coordinates = { latitude: number; longitude: number }

function distanceInMeters(first: Coordinates, second: Coordinates) {
  const earthRadius = 6_371_000
  const toRadians = (value: number) => value * Math.PI / 180
  const latitudeDelta = toRadians(second.latitude - first.latitude)
  const longitudeDelta = toRadians(second.longitude - first.longitude)
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(toRadians(first.latitude)) * Math.cos(toRadians(second.latitude)) * Math.sin(longitudeDelta / 2) ** 2
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** ヒーローとしてログイン中なら、アプリを開いている間だけ現在地を共有する。 */
export default function HeroLocationTracker() {
  const { user } = useAuth()
  const uid = user?.uid

  useEffect(() => {
    if (!uid || !navigator.geolocation) return
    const activeUid = uid

    let watchId: number | null = null
    let lastPublished: (Coordinates & { sentAt: number }) | null = null
    let cancelled = false

    function stopTracking() {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      watchId = null
      lastPublished = null
    }

    function startTracking() {
      if (watchId !== null) return
      watchId = navigator.geolocation.watchPosition((result) => {
        const next = { latitude: result.coords.latitude, longitude: result.coords.longitude }
        const now = Date.now()
        const previous = lastPublished
        const movedEnough = !previous || distanceInMeters(previous, next) >= 15
        const needsRefresh = !previous || now - previous.sentAt >= 15_000
        if (!movedEnough && !needsRefresh) return

        lastPublished = { ...next, sentAt: now }
        void updateDoc(doc(db, 'userProfiles', activeUid), {
          heroLocation: next,
          heroLocationUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {
          if (!cancelled) lastPublished = previous
        })
      }, () => {
        // 位置共有に失敗しても、アプリの他の画面は利用できるようにする。
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 })
    }

    const unsubscribe = onSnapshot(doc(db, 'userProfiles', activeUid), (snapshot) => {
      const data = snapshot.data()
      const role = data?.activeRole === 'hero' || (data?.activeRole !== 'citizen' && data?.role === 'hero')
        ? 'hero'
        : 'citizen'
      if (role === 'hero') startTracking()
      else stopTracking()
    })

    return () => {
      cancelled = true
      unsubscribe()
      stopTracking()
    }
  }, [uid])

  return null
}
