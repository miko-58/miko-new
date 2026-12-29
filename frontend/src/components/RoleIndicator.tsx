import { useEffect, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import HeroLocationTracker from './HeroLocationTracker'
import { db } from '../lib/firebase'

type RoleMode = 'hero' | 'citizen'

/** マイページで選んだ市民／ヒーロー表示を、アプリ内のどの画面でも示す。 */
export default function RoleIndicator() {
  const { user } = useAuth()
  const location = useLocation()
  const [entry, setEntry] = useState<{ uid: string; mode: RoleMode }>()

  useEffect(() => {
    if (!user) return

    const unsubscribe = onSnapshot(doc(db, 'userProfiles', user.uid), (snapshot) => {
      const data = snapshot.data()
      const mode = data?.activeRole === 'hero' || (data?.activeRole !== 'citizen' && data?.role === 'hero') ? 'hero' : 'citizen'
      setEntry({ uid: user.uid, mode })
    }, () => setEntry(undefined))

    return () => {
      unsubscribe()
    }
  }, [user])

  if (!user || entry?.uid !== user.uid) return null
  if (entry.mode === 'hero') return <HeroLocationTracker key={user.uid} uid={user.uid} />
  if (location.pathname === '/mypage') return null

  return <p className="role-indicator role-indicator--citizen" aria-live="polite">
    <span aria-hidden="true">🌼</span>市民として利用中
  </p>
}
