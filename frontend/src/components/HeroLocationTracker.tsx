import { useEffect, useRef, useState } from 'react'
import { doc, serverTimestamp, runTransaction } from 'firebase/firestore'
import { locationCleanupWarning } from '../lib/locationCleanup'
import { clearLocation, sharingPaused } from '../lib/locationSession'
import './HeroLocationTracker.css'
import { auth, db } from '../lib/firebase'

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

const labels = {
  ask: '共有の確認',
  off: '位置情報の共有OFF',
  starting: '位置情報を取得中',
  sharing: '位置情報を共有中',
  stopping: '共有を停止中',
  retry: '削除を確認できません',
}

export default function HeroLocationTracker({ uid }: { uid: string }) {
  const [status, setStatus] = useState<keyof typeof labels>('ask')
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<(() => void) | null>(null)

  useEffect(() => () => cancel.current?.(), [])
  useEffect(() => {
    if (status === 'ask') dialog.current?.showModal()
    else dialog.current?.close()
  }, [status])

  const lastAction = useRef<'decline' | 'stop'>('stop')

  async function stop(message = '', reason: 'decline' | 'stop' = 'stop') {
    lastAction.current = reason
    cancel.current?.()
    setStatus('stopping')
    setError(message)
    try {
      await clearLocation(uid, { reason })
      setStatus('off')
    } catch (error) {
      setError(locationCleanupWarning(error))
      setStatus('retry')
    }
  }

  function decline() {
    void stop('', 'decline')
  }

  function start() {
    if (!navigator.geolocation) {
      void stop('このブラウザでは位置情報を利用できません。')
      return
    }
    setError('')
    setStatus('starting')
    const options = { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    let previous: (Coordinates & { sentAt: number }) | undefined
    let watch: number | undefined
    let refresh: number | undefined
    let pending = false
    function resume() {
      if (!active() || document.hidden) return
      if (previous && Date.now() - previous.sentAt >= 300_000) setStatus('starting')
      navigator.geolocation.getCurrentPosition(publish, failed, options)
    }
    const cancelSession = () => {
      cancel.current = null
      if (watch !== undefined) navigator.geolocation.clearWatch(watch)
      window.clearInterval(refresh)
      document.removeEventListener('visibilitychange', resume)
    }
    cancel.current = cancelSession
    const active = () => cancel.current === cancelSession && auth.currentUser?.uid === uid && !sharingPaused(uid)

    async function publish(result: GeolocationPosition) {
      if (!active() || pending) return
      const next = { latitude: result.coords.latitude, longitude: result.coords.longitude }
      const now = Date.now()
      if (previous && now - previous.sentAt < 120_000 &&
        (now - previous.sentAt < 15_000 || distanceInMeters(previous, next) < 15)) return

      pending = true
      try {
        await runTransaction(db, async transaction => {
          // 停止と送信が競合したら、プロフィール更新後の再試行で同意を再確認する。
          await transaction.get(doc(db, 'userProfiles', uid))
          if (!active() || Date.now() - now > 15_000) throw new Error('stale position')
          const updatedAt = serverTimestamp()
          transaction.set(doc(db, 'heroLocations', uid), { ...next, updatedAt })
          transaction.set(doc(db, 'heroPresence', uid), { updatedAt })
        })
        if (active()) {
          previous = { ...next, sentAt: now }
          setStatus('sharing')
        }
      } catch {
        if (active()) void stop('位置情報を送信できませんでした。通信状態を確認してください。')
      } finally {
        pending = false
      }
    }

    function failed(reason: GeolocationPositionError) {
      if (active()) void stop(reason.code === 1
        ? '位置情報が許可されていません。ブラウザの設定を確認してください。'
        : '現在地を取得できませんでした。もう一度お試しください。')
    }
    watch = navigator.geolocation.watchPosition(publish, failed, options)
    document.addEventListener('visibilitychange', resume)
    refresh = window.setInterval(resume, 120_000)
  }

  const canStop = status === 'sharing' || status === 'starting'
  return <>
    <section className="sharing-bar" data-status={status} aria-label="ヒーローの位置情報">
      <span role="status"><span aria-label="ヒーロー" role="img">🛡️</span> {labels[status]}</span>
      <button type="button" disabled={status === 'stopping' || status === 'ask'}
        onClick={() => {
          if (canStop) void stop()
          else if (status === 'retry') void stop('', lastAction.current)
          else setStatus('ask')
        }}>
        {status === 'stopping' ? '停止中' : canStop ? '共有を停止' : status === 'retry' ? '削除を再試行' : '共有を開始'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
    <dialog ref={dialog} className="sharing-dialog" aria-labelledby="sharing-title"
      aria-describedby="sharing-description" onCancel={event => { event.preventDefault(); decline() }}>
      <span className="sharing-emblem" aria-hidden="true">📍</span>
      <h2 id="sharing-title">位置情報を共有しますか？</h2>
      <p id="sharing-description">共有中は、他のログインユーザーがあなたの<strong>正確な現在地</strong>を地図で確認できます。</p>
      <ul>
        <li>画面上部からいつでも停止できます。</li>
        <li>更新が止まると5分後に地図から消えます。</li>
        <li>最終更新から15分以上経過した位置情報は、1日1回の処理で削除します。</li>
      </ul>
      <div>
        <button type="button" onClick={decline}>今はしない</button>
        <button type="button" onClick={start}>共有を開始</button>
      </div>
    </dialog>
  </>
}
