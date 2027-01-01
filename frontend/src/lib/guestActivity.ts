import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from './firebase'

export function recordGuestActivity(uid: string) {
  return setDoc(doc(db, 'guestSessions', uid), { lastActiveAt: serverTimestamp() })
}

// 放置されたタブや位置情報の自動更新では期限を延長しない。
export function trackGuestActivity(uid: string, onFailure: () => void) {
  let last = Date.now()
  let timer: number | undefined
  let stopped = false
  function flush() {
    window.clearTimeout(timer)
    timer = undefined
    last = Date.now()
    void recordGuestActivity(uid).catch(() => { if (!stopped) onFailure() })
  }
  function activity() {
    if (timer !== undefined) return
    const delay = last + 60_000 - Date.now()
    if (delay <= 0) flush()
    else timer = window.setTimeout(flush, delay)
  }
  function visibility() {
    if (!document.hidden || timer !== undefined) flush()
  }
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
  for (const event of events) window.addEventListener(event, activity, { passive: true })
  document.addEventListener('visibilitychange', visibility)
  return () => {
    stopped = true
    window.clearTimeout(timer)
    for (const event of events) window.removeEventListener(event, activity)
    document.removeEventListener('visibilitychange', visibility)
  }
}
