import { useEffect, useState } from 'react'
import { GoogleAuthProvider, signInAnonymously, signInWithPopup, signOut } from 'firebase/auth'
import { auth, authPersistenceReady } from '../lib/firebase'
import { ensureUserProfile } from '../lib/userProfile'
import { useAuth } from '../contexts/AuthContext'
import { ImageIcon, UserIcon } from '../components/icons'
import './Login.css'

const skills = ['買い物サポート', '荷物を運ぶ', 'スマホ・PCサポート', '話し相手', '道案内', 'その他（自由入力）']
const rewardOptions = ['無償・気持ちで', 'お礼のお菓子', 'コーヒー1杯', '相談して決める', 'その他（自由入力）']

type SavedOnboarding = { name: string; skills: string[]; gender: string; reward: string }

function readSavedOnboarding(): SavedOnboarding | null {
  try {
    const raw = sessionStorage.getItem('nearu-onboarding')
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const data = value as Record<string, unknown>
    const name = typeof data.name === 'string' ? data.name : ''
    const savedSkills = Array.isArray(data.skills) ? data.skills.filter((item): item is string => typeof item === 'string') : []
    const gender = typeof data.gender === 'string' ? data.gender : ''
    const reward = typeof data.reward === 'string' ? data.reward : ''
    return name && gender ? { name, skills: savedSkills, gender, reward } : null
  } catch {
    return null
  }
}

type LoginMethod = 'google' | 'guest'

function loginErrorMessage(error: unknown, method: LoginMethod) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
  if (code === 'auth/network-request-failed') return '通信状態を確認して、もう一度お試しください。'
  if (method === 'guest') {
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      return '現在ゲストログインは利用できません。'
    }
    if (code === 'auth/too-many-requests') return '時間をおいてからもう一度お試しください。'
    return 'ゲストログインに失敗しました。もう一度お試しください。'
  }
  if (code === 'auth/popup-closed-by-user') return 'ログイン画面を閉じたため、ログインしていません。'
  if (code === 'auth/popup-blocked') return 'ログイン画面を開けませんでした。ブラウザのポップアップ設定を確認してください。'
  if (code === 'auth/unauthorized-domain') return 'このURLではログインできません。アプリのURL設定を確認してください。'
  if (code === 'auth/operation-not-allowed') return 'Googleログインの設定がまだ有効になっていません。'
  return 'ログインできませんでした。通信状況を確認して、もう一度お試しください。'
}

export default function Login() {
  const { user } = useAuth()
  const savedOnboarding = readSavedOnboarding()
  const [pendingAction, setPendingAction] = useState<LoginMethod | 'profile' | 'cancel' | null>(null)
  const pending = pendingAction !== null
  const [name, setName] = useState(() => savedOnboarding?.name ?? '')
  const [photoUrl, setPhotoUrl] = useState('')
  const [skill, setSkill] = useState(() => savedOnboarding?.skills[0] ?? '')
  const [customSkill, setCustomSkill] = useState('')
  const [gender, setGender] = useState(() => savedOnboarding?.gender ?? '')
  const [reward, setReward] = useState(() => savedOnboarding?.reward ?? '')
  const [customReward, setCustomReward] = useState('')
  const [profileError, setProfileError] = useState('')

  useEffect(() => {
    if (user?.displayName && !name) setName(user.displayName)
  }, [name, user?.displayName])

  async function handleLogin(method: LoginMethod) {
    if (pending) return
    setPendingAction(method)
    setProfileError('')
    try {
      await authPersistenceReady
      if (method === 'guest') await signInAnonymously(auth)
      else await signInWithPopup(auth, new GoogleAuthProvider())
    } catch (error) {
      setProfileError(loginErrorMessage(error, method))
    } finally {
      setPendingAction(null)
    }
  }

  async function cancelGuestSetup() {
    if (pending || !user?.isAnonymous) return
    setPendingAction('cancel')
    try {
      sessionStorage.removeItem('nearu-onboarding')
      await signOut(auth)
    } catch {
      setProfileError('ログイン画面に戻れませんでした。もう一度お試しください。')
    } finally {
      setPendingAction(null)
    }
  }

  function selectPhoto(file: File | undefined) {
    if (!file) return
    const reader = new FileReader()
    reader.addEventListener('load', () => setPhotoUrl(String(reader.result)))
    reader.readAsDataURL(file)
  }

  async function continueFromProfile() {
    const selectedSkill = skill === 'その他（自由入力）' ? customSkill.trim() : skill
    const selectedReward = reward === 'その他（自由入力）' ? customReward.trim() : reward
    if (!user || !name.trim() || !gender || !selectedSkill || !selectedReward) {
      setProfileError('名前・得意なこと・性別・ほしいものを設定してください。')
      return
    }

    setPendingAction('profile')
    setProfileError('')
    try {
      // 既存の市民側画面と権限ルールを維持するため、新規登録の初期値は市民にする。
      sessionStorage.setItem('nearu-onboarding', JSON.stringify({
        role: 'citizen', name: name.trim(), skills: [selectedSkill], gender, reward: selectedReward,
      }))
      await ensureUserProfile(user)
    } catch {
      setProfileError('プロフィールを登録できませんでした。通信状況を確認して、もう一度お試しください。')
    } finally {
      setPendingAction(null)
    }
  }

  if (!user) {
    return <main className="google-login-stage"><section className="google-login" aria-labelledby="google-login-title">
      <p className="google-login__mark" aria-hidden="true">☺</p>
      <h1 id="google-login-title">Nearu</h1>
      <p>ちょっと困ったを、ちょっと助ける。</p>
      <button type="button" className="google-login__button" onClick={() => void handleLogin('google')} disabled={pending}>
        <span aria-hidden="true">G</span>{pendingAction === 'google' ? 'Googleに接続しています…' : 'Googleでログイン'}
      </button>
      <button type="button" className="google-login__button google-login__guest" disabled={pending}
        aria-describedby="guest-notice" onClick={() => void handleLogin('guest')}>
        {pendingAction === 'guest' ? 'ゲストでログイン中…' : 'ゲストとしてはじめる'}
      </button>
      <small id="guest-notice">ゲストはログアウトしたりブラウザのデータを消したりすると、同じアカウントに戻れません。最終利用から24時間後にアカウント、プロフィール、送信したメッセージ、投稿した写真・評価が削除対象になり、1日1回の処理で削除されます。相手の投稿は残ります。</small>
      {profileError && <p className="google-login__error" role="alert">{profileError}</p>}
    </section></main>
  }

  return <main className="profile-stage profile-stage--citizen"><section className="profile-setup profile-setup--citizen" aria-labelledby="profile-title">
    <div className="profile-setup__banner" aria-hidden="true"><b>NEARU PROFILE</b><span>WELCOME</span><i>⚑</i></div>
    <div className="profile-setup__intro"><div className="profile-setup__avatar">{photoUrl ? <img src={photoUrl} alt="選択したプロフィール写真" /> : <span aria-hidden="true">☺</span>}</div><div>
      <p className="profile-setup__eyebrow">{user.isAnonymous ? 'ゲストのプロフィール' : 'あなたのプロフィール'}</p><h1 id="profile-title">はじめに教えてください</h1><p>助け合いのためのプロフィールを登録します。</p>
    </div></div>
    <form className="profile-form" onSubmit={(event) => { event.preventDefault(); void continueFromProfile() }}>
      <label className="profile-photo-picker"><input type="file" accept="image/*" onChange={(event) => selectPhoto(event.target.files?.[0])} /><span className="profile-photo-picker__icon"><ImageIcon /></span><span><strong>プロフィール写真</strong><small>{photoUrl ? '写真を変更する' : 'タップして写真を選ぶ'}</small></span><span className="profile-photo-picker__action">選ぶ</span></label>
      <label className="profile-field"><span className="profile-field__label"><UserIcon /> 名前</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="例：れもん" autoComplete="nickname" /></label>
      <fieldset className="profile-fieldset"><legend>得意なこと</legend><label className="profile-select"><select value={skill} onChange={(event) => setSkill(event.target.value)}><option value="">得意なことを選んでください</option>{skills.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>{skill === 'その他（自由入力）' && <input className="profile-free-input" value={customSkill} onChange={(event) => setCustomSkill(event.target.value)} placeholder="得意なことを自由に書いてください" />}</fieldset>
      <fieldset className="profile-fieldset"><legend>性別</legend><div className="profile-option-grid profile-option-grid--three">{['女性', '男性', '回答しない'].map((option) => <button key={option} type="button" className={`profile-choice${gender === option ? ' is-selected' : ''}`} onClick={() => setGender(option)}>{option}</button>)}</div></fieldset>
      <fieldset className="profile-fieldset"><legend>ほしいもの <small>（報酬）</small></legend><label className="profile-select"><select value={reward} onChange={(event) => setReward(event.target.value)}><option value="">ほしいものを選んでください</option>{rewardOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>{reward === 'その他（自由入力）' && <input className="profile-free-input" value={customReward} onChange={(event) => setCustomReward(event.target.value)} placeholder="ほしいものを自由に書いてください" />}</fieldset>
      {profileError && <p className="profile-form__error" role="alert">{profileError}</p>}
      <button className="profile-form__submit" type="submit" disabled={pending}>{pendingAction === 'profile' ? 'プロフィールを登録しています…' : <>プロフィールを登録する <span aria-hidden="true">→</span></>}</button>
      {user.isAnonymous && <button type="button" className="profile-form__cancel-guest"
        disabled={pending} onClick={() => void cancelGuestSetup()}>ログイン画面に戻る</button>}
    </form>
  </section></main>
}
