import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { auth, authPersistenceReady } from '../lib/firebase'
import { recordGuestActivity, trackGuestActivity } from '../lib/guestActivity'
import { ensureUserProfile } from '../lib/userProfile'

type AuthContextValue = {
  user: User | null
  loading: boolean
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const [activityError, setActivityError] = useState(false)

  useEffect(() => {
    if (!user?.isAnonymous) return
    return trackGuestActivity(user.uid, () => setActivityError(true))
  }, [user])

  useEffect(() => {
    let unsubscribe: (() => void) | undefined
    let cancelled = false

    void authPersistenceReady.then(() => {
      if (cancelled) return

      unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
        setActivityError(false)
        if (currentUser?.isAnonymous) {
          try {
            await recordGuestActivity(currentUser.uid)
          } catch {
            if (!cancelled && auth.currentUser === currentUser) setActivityError(true)
            return
          }
          if (cancelled || auth.currentUser !== currentUser) return
        }
        setUser(currentUser)
        setLoading(false)

        if (currentUser) {
          void ensureUserProfile(currentUser).catch((error) => {
            console.error('Failed to prepare user profile', error)
          })
        }
      })
    }).catch((error) => {
      console.error('Failed to initialize authentication persistence', error)
      if (!cancelled) setLoading(false)
    })

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  if (activityError) return <main role="alert">
    <p>ゲストの利用状態を確認できません。接続を確認して再読み込みしてください。</p>
    <button onClick={() => window.location.reload()}>再読み込み</button>
    <button onClick={() => void auth.signOut()}>ログイン画面に戻る（ゲストには戻れません）</button>
  </main>

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (context === undefined) {
    throw new Error('useAuthはAuthProviderの内側で使ってください')
  }

  return context
}
