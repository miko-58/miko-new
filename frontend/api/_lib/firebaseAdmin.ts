import { cert, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

export function normalizeEnvValue(value: string | undefined): string {
  if (!value) return ''
  let normalized = value.trim()
  if (normalized.endsWith(',')) normalized = normalized.slice(0, -1).trim()
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim()
  }
  return normalized
}

export function normalizePrivateKey(value: string | undefined): string {
  return normalizeEnvValue(value).replace(/\r\n/g, '\n').replace(/\\n/g, '\n')
}

export function getFirebaseApp(): App {
  const existing = getApps()[0]
  if (existing) return existing

  const projectId = normalizeEnvValue(process.env.FIREBASE_PROJECT_ID)
  const clientEmail = normalizeEnvValue(process.env.FIREBASE_CLIENT_EMAIL)
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY)
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Firebase Admin設定がありません')
  }

  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  })
}

export async function verifyBearerToken(
  request: Request,
  headers?: Record<string, string>,
): Promise<{ uid: string; guest: boolean } | { error: Response }> {
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return { error: Response.json({ error: 'ログインが必要です' }, { status: 401, headers }) }
  }
  try {
    const decoded = await getAuth(getFirebaseApp()).verifyIdToken(authorization.slice('Bearer '.length))
    return { uid: decoded.uid, guest: decoded.firebase.sign_in_provider === 'anonymous' }
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : undefined
    const message = err instanceof Error ? err.message : String(err)
    console.error('[verifyBearerToken] failed:', { code, message })
    return { error: Response.json({ error: 'ログインを確認できませんでした' }, { status: 401, headers }) }
  }
}
