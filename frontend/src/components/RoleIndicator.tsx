import { useEffect, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { db } from '../lib/firebase'

type RoleMode = 'hero' | 'citizen'

function savedMode(uid: string): RoleMode | null {
  try {
    const value = sessionStorage.getItem(`nearu:mypage-mode:${uid}`)
    return value === 'hero' || value === 'citizen' ? value : null
  } catch {
    return null
  }
}

/** マイページで選んだ市民／ヒーロー表示を、アプリ内のどの画面でも示す。 */
export default function RoleIndicator() {
  const { user } = useAuth()
  const location = useLocation()
  const [mode, setMode] = useState<RoleMode>('citizen')

  useEffect(() => {
    if (!user) return

    const updateFromProfile = (fallback: RoleMode) => setMode(savedMode(user.uid) ?? fallback)
    const unsubscribe = onSnapshot(doc(db, 'userProfiles', user.uid), (snapshot) => {
      updateFromProfile(snapshot.data()?.role === 'hero' ? 'hero' : 'citizen')
    })
    const onModeChange = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string; mode?: RoleMode }>).detail
      if (detail?.uid === user.uid && (detail.mode === 'hero' || detail.mode === 'citizen')) setMode(detail.mode)
    }
    window.addEventListener('nearu:mode-change', onModeChange)

    return () => {
      unsubscribe()
      window.removeEventListener('nearu:mode-change', onModeChange)
    }
  }, [user])

  // マイページには役割切替ボタン自体があるため、重なるバッジは表示しない。
  if (!user || location.pathname === '/mypage') return null

  return <p className={`role-indicator role-indicator--${mode}`} aria-live="polite">
    <span aria-hidden="true">{mode === 'hero' ? '🛡️' : '🌼'}</span>
    {mode === 'hero' ? 'ヒーローとして利用中' : '市民として利用中'}
  </p>
}
