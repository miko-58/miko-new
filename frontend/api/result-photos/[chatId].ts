import { getFirestore } from 'firebase-admin/firestore'
import { signCloudinaryPhoto } from '../_lib/cloudinaryPhotos.js'
import { getFirebaseApp, verifyBearerToken } from '../_lib/firebaseAdmin.js'

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' }
const ROUTE_PREFIX = '/api/result-photos/'

export function extractChatId(requestUrl: string): string | null {
  const { pathname } = new URL(requestUrl)
  if (!pathname.startsWith(ROUTE_PREFIX)) return null
  const raw = pathname.slice(ROUTE_PREFIX.length)
  if (!raw) return null
  let chatId: string
  try {
    chatId = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (!chatId || chatId.includes('/') || chatId.length > 1500) return null
  return chatId
}

// 写真の所有記録はトークン本人のratingsから取得し、期限付きURLを再発行する。
export async function GET(request: Request) {
  const auth = await verifyBearerToken(request, NO_STORE_HEADERS)
  if ('error' in auth) return auth.error

  const chatId = extractChatId(request.url)
  if (!chatId) {
    return Response.json({ error: '記録の指定が正しくありません' }, { status: 400, headers: NO_STORE_HEADERS })
  }

  try {
    const record = await getFirestore(getFirebaseApp())
      .collection('userProfiles')
      .doc(auth.uid)
      .collection('ratings')
      .doc(chatId)
      .get()
    if (!record.exists) {
      return Response.json({ error: '写真の記録が見つかりません' }, { status: 404, headers: NO_STORE_HEADERS })
    }
    const data = record.data()!
    return Response.json(
      {
        outerPhotoUrl: signCloudinaryPhoto(data.outerPhotoUrl),
        innerPhotoUrl: signCloudinaryPhoto(data.innerPhotoUrl),
      },
      { headers: NO_STORE_HEADERS },
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[result-photos] failed:', { message })
    return Response.json({ error: '写真を読み込めませんでした' }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
