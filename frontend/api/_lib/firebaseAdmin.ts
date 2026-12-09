import { cert, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

export function getFirebaseApp(): App {
  const existing = getApps()[0]
  if (existing) return existing

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim()
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')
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
): Promise<{ uid: string } | { error: Response }> {
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return { error: Response.json({ error: 'ログインが必要です' }, { status: 401, headers }) }
  }
  try {
    const decoded = await getAuth(getFirebaseApp()).verifyIdToken(authorization.slice('Bearer '.length))
    return { uid: decoded.uid }
  } catch {
    return { error: Response.json({ error: 'ログインを確認できませんでした' }, { status: 401, headers }) }
  }
}
