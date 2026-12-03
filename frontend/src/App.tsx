import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { doc, onSnapshot } from 'firebase/firestore'
import MapView from './pages/MapView'
import Messages from './pages/Messages'
import Chat from './pages/Chat'
import Resolve from './pages/Resolve'
import MyPage from './pages/MyPage'
import { useAuth } from './contexts/AuthContext'
import Login from './pages/Login'
import HeroLocationTracker from './components/HeroLocationTracker'
import RoleIndicator from './components/RoleIndicator'
import { db } from './lib/firebase'

function AppLayout() {
  return (
    <div className="app-shell">
      <RoleIndicator />
      <div className="app-shell__main">
        <Outlet />
      </div>
    </div>
  )
}

function App() {
  const { user, loading } = useAuth()
  const [profileLoading, setProfileLoading] = useState(true)
  const [profileComplete, setProfileComplete] = useState(false)

  useEffect(() => {
    if (!user) {
      setProfileLoading(false)
      setProfileComplete(false)
      return
    }

    setProfileLoading(true)
    return onSnapshot(doc(db, 'userProfiles', user.uid), (snapshot) => {
      const profileName = snapshot.data()?.profileName
      setProfileComplete(typeof profileName === 'string' && profileName.trim().length > 0)
      setProfileLoading(false)
    }, () => {
      setProfileComplete(false)
      setProfileLoading(false)
    })
  }, [user])

  if (loading || profileLoading) {
    return <p>読み込み中...</p>
  }

  if (!user || !profileComplete) {
    return <Login />
  }
  return (
    <BrowserRouter>
      <HeroLocationTracker />
      <Routes>
        <Route path="/" element={<Navigate to="/map" replace />} />
        <Route element={<AppLayout />}>
          <Route path="/map" element={<MapView />} />
          <Route path="/messages" element={<Messages />} />
          <Route path="/chat/:id" element={<Chat />} />
          <Route path="/chat/:id/resolve" element={<Resolve />} />
          <Route path="/help/:id/chat" element={<Navigate to="/messages" replace />} />
          <Route path="/help/:id/resolve" element={<Navigate to="/messages" replace />} />
          <Route path="/mypage" element={<MyPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
