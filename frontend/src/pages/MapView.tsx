import { useCallback, useEffect, useRef, useState } from 'react'
import { collection, doc, getDocFromServer, onSnapshot, type DocumentData } from 'firebase/firestore'
import { AttributionControl, Circle, CircleMarker, MapContainer, Pane, Popup, TileLayer, useMap } from 'react-leaflet'
import { useNavigate } from 'react-router-dom'
import BottomNav from '../components/BottomNav'
import { useAuth } from '../contexts/AuthContext'
import { DirectChatError, startDirectChat } from '../lib/directChat'
import { isVisible, locationExpiry } from '../lib/locationExpiry'
import { db } from '../lib/firebase'
import 'leaflet/dist/leaflet.css'
import './MapView.css'

type UserRole = 'hero' | 'citizen'
type ViewMode = 'map' | 'list'
type Position = { latitude: number; longitude: number; accuracy: number }
type HeroPin = {
  id: string
  expiresAt: number
  name: string
  skills: string[]
  gender: string
  reward: string
  latitude: number
  longitude: number
}

// 位置情報を許可していない場合も、地図は閲覧できる。
const DEFAULT_CENTER: [number, number] = [34.6946, 135.1955]
const DEFAULT_ZOOM = 14
const LOCATED_ZOOM = 16
const MAX_TILE_ZOOM = 19

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'

const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 30000,
}

const ACCURACY_CIRCLE_STYLE = { color: '#159868', weight: 2, fillColor: '#b9ead0', fillOpacity: 0.22 }
const USER_MARKER_STYLE = { color: '#fff', weight: 5, fillColor: '#159868', fillOpacity: 1 }
const HERO_MARKER_STYLE = { color: '#7f1d1d', weight: 3, fillColor: '#dc2626', fillOpacity: 1 }

function resolveUserRole(data: DocumentData | undefined): UserRole {
  return data?.activeRole === 'hero' || (data?.activeRole !== 'citizen' && data?.role === 'hero')
    ? 'hero'
    : 'citizen'
}

function toHeroPin(id: string, data: DocumentData, location: DocumentData): HeroPin | null {
  if (resolveUserRole(data) !== 'hero') return null

  if (!location || typeof location.latitude !== 'number' || typeof location.longitude !== 'number') {
    return null
  }

  return {
    id,
    expiresAt: locationExpiry(location.updatedAt.toMillis()),
    name: typeof data.profileName === 'string' && data.profileName.trim() ? data.profileName : 'ヒーロー',
    skills: Array.isArray(data.skills)
      ? data.skills.filter((skill): skill is string => typeof skill === 'string')
      : [],
    gender: typeof data.gender === 'string' ? data.gender : '',
    reward: typeof data.reward === 'string' ? data.reward : '',
    latitude: location.latitude,
    longitude: location.longitude,
  }
}

function getGeolocationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return '現在地の利用が許可されていません。ブラウザの位置情報設定を確認してください。'
  }
  if (error.code === error.TIMEOUT) {
    return '現在地の取得に時間がかかっています。もう一度お試しください。'
  }
  return '現在地を取得できませんでした。地図はそのまま操作できます。'
}

function MapViewport({ position }: { position: Position | null }) {
  const map = useMap()

  useEffect(() => {
    if (position) map.setView([position.latitude, position.longitude], LOCATED_ZOOM)
  }, [map, position])

  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])

  return null
}

type HeroListPanelProps = {
  heroesLoading: boolean
  heroesError: string
  heroPins: HeroPin[]
  canStartChat: boolean
  starting: boolean
  onStartChat: (heroId: string) => void
}

function HeroListPanel({
  heroesLoading,
  heroesError,
  heroPins,
  canStartChat,
  starting,
  onStartChat,
}: HeroListPanelProps) {
  return (
    <div className="map-page__list" role="tabpanel">
      <p className="map-page__list-title">地図上のヒーロー</p>
      {heroesLoading ? (
        <p className="map-page__list-empty">読み込み中…</p>
      ) : heroPins.length > 0 ? (
        heroPins.map((hero) => (
          <div key={hero.id} className="map-page__hero">
            <div className="map-page__hero-main">
              <div className="map-page__hero-name">
                <span>ヒーロープロフィール</span>
                <strong>{hero.name}さん</strong>
              </div>
              <dl className="map-page__hero-details">
                {hero.gender && (
                  <>
                    <dt>性別</dt>
                    <dd>{hero.gender}</dd>
                  </>
                )}
                {hero.reward && (
                  <>
                    <dt>報酬</dt>
                    <dd>{hero.reward}</dd>
                  </>
                )}
              </dl>
            </div>
            <div className="map-page__hero-skills">
              <span>できること</span>
              <p>{hero.skills.length > 0 ? hero.skills.join('・') : 'ヒーローとして活動中'}</p>
            </div>
            {canStartChat && (
              <button
                type="button"
                className="map-page__chat"
                disabled={starting}
                onClick={() => onStartChat(hero.id)}
              >
                このヒーローにチャットする
              </button>
            )}
          </div>
        ))
      ) : (
        !heroesError && <p className="map-page__list-empty">現在、地図上に表示できるヒーローはいません。</p>
      )}
    </div>
  )
}

type HeroMapPanelProps = {
  position: Position | null
  locating: boolean
  heroPins: HeroPin[]
  canStartChat: boolean
  starting: boolean
  onLocate: () => void
  onStartChat: (heroId: string) => void
}

function HeroMapPanel({
  position,
  locating,
  heroPins,
  canStartChat,
  starting,
  onLocate,
  onStartChat,
}: HeroMapPanelProps) {
  const coordinates: [number, number] | null = position ? [position.latitude, position.longitude] : null

  return (
    <>
      <MapContainer
        className="map-page__leaflet"
        center={coordinates ?? DEFAULT_CENTER}
        zoom={coordinates ? LOCATED_ZOOM : DEFAULT_ZOOM}
        scrollWheelZoom
        zoomControl={false}
        attributionControl={false}
      >
        <AttributionControl position="bottomleft" prefix={false} />
        <TileLayer attribution={OSM_ATTRIBUTION} url={OSM_TILE_URL} maxZoom={MAX_TILE_ZOOM} />
        <MapViewport position={position} />

        {coordinates && position && (
          <>
            <Circle
              center={coordinates}
              radius={position.accuracy}
              interactive={false}
              pathOptions={ACCURACY_CIRCLE_STYLE}
            />
            <CircleMarker center={coordinates} radius={13} pathOptions={USER_MARKER_STYLE}>
              <Popup>あなたの現在地</Popup>
            </CircleMarker>
          </>
        )}

        <Pane name="hero-markers" style={{ zIndex: 450 }}>
          {heroPins.map((hero) => (
            <CircleMarker
              key={hero.id}
              center={[hero.latitude, hero.longitude]}
              radius={11}
              pathOptions={HERO_MARKER_STYLE}
            >
              <Popup>
                <strong>{hero.name}</strong>
                <br />
                {hero.skills.length > 0 ? `得意なこと：${hero.skills.join('、')}` : 'ヒーローとして活動中'}
                <br />
                {canStartChat && (
                  <button
                    type="button"
                    className="map-page__chat"
                    disabled={starting}
                    onClick={() => onStartChat(hero.id)}
                  >
                    {starting ? '接続中…' : 'チャットする'}
                  </button>
                )}
              </Popup>
            </CircleMarker>
          ))}
        </Pane>
      </MapContainer>

      <button
        type="button"
        className="map-page__locate"
        aria-label="現在地へ移動"
        onClick={onLocate}
        disabled={locating}
      >
        <span aria-hidden="true">➤</span>
      </button>
    </>
  )
}

const GEOLOCATION_UNSUPPORTED_MESSAGE = 'このブラウザでは現在地を取得できません。地図はそのまま操作できます。'

export default function MapView() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const supportsGeolocation = typeof navigator !== 'undefined' && Boolean(navigator.geolocation)

  const [position, setPosition] = useState<Position | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState(supportsGeolocation ? '' : GEOLOCATION_UNSUPPORTED_MESSAGE)
  const [view, setView] = useState<ViewMode>('map')
  const [heroPins, setHeroPins] = useState<HeroPin[]>([])
  const [heroesLoading, setHeroesLoading] = useState(true)
  const [heroesError, setHeroesError] = useState('')
  const [viewerRoleEntry, setViewerRoleEntry] = useState<{ uid: string; role: UserRole } | null>(null)
  const [chatError, setChatError] = useState('')
  const [starting, setStarting] = useState(false)

  const startingRef = useRef(false)
  const activeRef = useRef(true)
  const requestPendingRef = useRef(false)

  const openChat = useCallback(async (partnerUid: string) => {
    if (!user || startingRef.current) return

    startingRef.current = true
    setStarting(true)
    setChatError('')
    try {
      const id = await startDirectChat(db, user.uid, partnerUid)
      navigate(`/chat/${encodeURIComponent(id)}`)
    } catch (error) {
      setChatError(
        error instanceof DirectChatError
          ? error.message
          : 'チャットを開始できませんでした。時間をおいてもう一度お試しください。',
      )
    } finally {
      startingRef.current = false
      setStarting(false)
    }
  }, [navigate, user])

  const requestCurrentPosition = useCallback(() => {
    if (requestPendingRef.current || !navigator.geolocation) return

    requestPendingRef.current = true
    navigator.geolocation.getCurrentPosition(
      (result) => {
        requestPendingRef.current = false
        if (!activeRef.current) return
        setPosition({
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
          accuracy: result.coords.accuracy,
        })
        setLocationError('')
        setLocating(false)
      },
      (error) => {
        requestPendingRef.current = false
        if (!activeRef.current) return
        setLocationError(getGeolocationErrorMessage(error))
        setLocating(false)
      },
      GEOLOCATION_OPTIONS,
    )
  }, [])

  const locate = useCallback(() => {
    if (requestPendingRef.current) return
    if (!navigator.geolocation) {
      setLocationError(GEOLOCATION_UNSUPPORTED_MESSAGE)
      setLocating(false)
      return
    }
    setLocationError('')
    setLocating(true)
    requestCurrentPosition()
  }, [requestCurrentPosition])

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
    }
  }, [])

  const isCitizen = viewerRoleEntry?.uid === user?.uid && viewerRoleEntry?.role === 'citizen'
  useEffect(() => {
    if (isCitizen) locate()
  }, [isCitizen, locate])

  useEffect(() => {
    if (!user) return

    return onSnapshot(
      doc(db, 'userProfiles', user.uid),
      (snapshot) => setViewerRoleEntry({ uid: user.uid, role: resolveUserRole(snapshot.data()) }),
      () => setViewerRoleEntry(null),
    )
  }, [user])

  useEffect(() => {
    if (!user) return
    const pins = new Map<string, HeroPin>()
    const versions = new Map<string, number>()
    let timer: number | undefined
    function renderPins() {
      window.clearTimeout(timer)
      const now = Date.now()
      let next = Infinity
      for (const [id, pin] of pins) {
        if (!isVisible(pin.expiresAt, now)) pins.delete(id)
        else next = Math.min(next, pin.expiresAt)
      }
      setHeroPins([...pins.values()])
      if (Number.isFinite(next)) timer = window.setTimeout(renderPins, next - now)
    }

    async function loadPin(id: string, version: number) {
      try {
        const [profile, location] = await Promise.all([
          getDocFromServer(doc(db, 'userProfiles', id)),
          getDocFromServer(doc(db, 'heroLocations', id)),
        ])
        if (versions.get(id) !== version) return
        const pin = profile.exists() && location.exists()
          ? toHeroPin(id, profile.data(), location.data()) : null
        if (pin) pins.set(id, pin)
        else pins.delete(id)
      } catch {
        if (versions.get(id) !== version) return
        pins.delete(id)
      }
      renderPins()
    }

    document.addEventListener('visibilitychange', renderPins)
    const unsubscribe = onSnapshot(collection(db, 'heroPresence'), snapshot => {
      for (const change of snapshot.docChanges()) {
        const id = change.doc.id
        if (id === user.uid) continue
        const version = change.doc.data().updatedAt?.toMillis()
        if (change.type === 'removed' || !version || !isVisible(locationExpiry(version), Date.now())) {
          versions.delete(id)
          pins.delete(id)
        } else {
          versions.set(id, version)
          void loadPin(id, version)
        }
      }
      renderPins()
      setHeroesLoading(false)
      setHeroesError('')
    }, () => {
      versions.clear()
      pins.clear()
      renderPins()
      setHeroesLoading(false)
      setHeroesError('ヒーローを読み込めませんでした。時間をおいて開き直してください。')
    })
    return () => {
      unsubscribe()
      versions.clear()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', renderPins)
    }
  }, [user?.uid])

  const canStartChat = Boolean(user && viewerRoleEntry?.uid === user.uid && viewerRoleEntry.role === 'citizen')
  const hasError = Boolean(locationError || heroesError || chatError)

  return (
    <div className="screen map-page">
      <header className="map-page__header">
        <div className={`map-page__controls${view === 'list' ? ' map-page__controls--list' : ''}`}>
          <div className="map-page__switch" role="tablist" aria-label="表示方法">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'map'}
              className={view === 'map' ? 'is-active' : ''}
              onClick={() => setView('map')}
            >
              地図
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'list'}
              className={view === 'list' ? 'is-active' : ''}
              onClick={() => setView('list')}
            >
              リスト
            </button>
          </div>
        </div>

        {hasError && (
          <div className="map-page__error" role="alert">
            {locationError && <p>{locationError}</p>}
            {heroesError && <p>{heroesError}</p>}
            {chatError && (
              <p>
                {chatError}{' '}
                <button type="button" onClick={() => navigate('/messages')}>
                  メッセージ一覧へ
                </button>
              </p>
            )}
          </div>
        )}
      </header>

      <section className="map-page__canvas" aria-label="周辺の地図">
        {view === 'list' ? (
          <HeroListPanel
            heroesLoading={heroesLoading}
            heroesError={heroesError}
            heroPins={heroPins}
            canStartChat={canStartChat}
            starting={starting}
            onStartChat={(heroId) => void openChat(heroId)}
          />
        ) : (
          <HeroMapPanel
            position={position}
            locating={locating}
            heroPins={heroPins}
            canStartChat={canStartChat}
            starting={starting}
            onLocate={locate}
            onStartChat={(heroId) => void openChat(heroId)}
          />
        )}
      </section>

      <BottomNav />
    </div>
  )
}
