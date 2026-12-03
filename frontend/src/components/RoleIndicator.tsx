import { useEffect, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { db } from '../lib/firebase'

type RoleMode = 'hero' | 'citizen'

/** マイページで選んだ市民／ヒーロー表示を、アプリ内のどの画面でも示す。 */
export default function RoleIndicator() {
  const { user } = useAuth()
  const location = useLocation()
  const [mode, setMode] = useState<RoleMode>('citizen')

  useEffect(() => {
    if (!user) return

    const unsubscribe = onSnapshot(doc(db, 'userProfiles', user.uid), (snapshot) => {
      const data = snapshot.data()
      setMode(data?.activeRole === 'hero' || (data?.activeRole !== 'citizen' && data?.role === 'hero') ? 'hero' : 'citizen')
    })

    return () => {
      unsubscribe()
    }
  }, [user])

  // マイページには役割切替ボタン自体があるため、重なるバッジは表示しない。
  if (!user || location.pathname === '/mypage') return null

  return <p className={`role-indicator role-indicator--${mode}`} aria-live="polite">
    <span aria-hidden="true">{mode === 'hero' ? '🛡️' : '🌼'}</span>
    {mode === 'hero' ? 'ヒーローとして利用中' : '市民として利用中'}
  </p>
}
