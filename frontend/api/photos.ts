import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { cloudinaryConfig, uploadCloudinaryPhoto } from './_lib/cloudinaryPhotos.js'
import { getFirebaseApp, verifyBearerToken } from './_lib/firebaseAdmin.js'

const MAX_PHOTO_BYTES = 8 * 1024 * 1024

export async function POST(request: Request) {
  try {
    const auth = await verifyBearerToken(request)
    if ('error' in auth) return auth.error

    const formData = await request.formData().catch(() => null)
    const file = formData?.get('photo')
    if (!(file instanceof File)) {
      return Response.json({ error: '写真がありません' }, { status: 400 })
    }
    if (file.size > MAX_PHOTO_BYTES) {
      return Response.json({ error: '写真サイズが大きすぎます' }, { status: 413 })
    }

    try {
      cloudinaryConfig()
    } catch {
      return Response.json(
        { error: 'Cloudinaryの接続設定がありません。管理者に確認してください。' },
        { status: 503 },
      )
    }

    if (!file.type.startsWith('image/')) {
      return Response.json({ error: '画像のみアップロードできます' }, { status: 400 })
    }

    const guestUid = auth.guest ? auth.uid : undefined
    const firebaseApp = getFirebaseApp()
    const buffer = Buffer.from(await file.arrayBuffer())
    // 所有者は認証済みUID、写真IDはサーバー生成値のみを使う。
    const reserve = guestUid ? async (id: string) => {
      const db = getFirestore(firebaseApp)
      const session = db.collection('guestSessions').doc(guestUid)
      await db.runTransaction(async tx => {
        const data = (await tx.get(session)).data()
        if (!data || data.deleting) throw new Error('Guest unavailable')
        tx.update(session, { lastActiveAt: FieldValue.serverTimestamp() })
        tx.create(session.collection('uploads').doc(), { id })
      })
    } : undefined
    return Response.json(await uploadCloudinaryPhoto(buffer, reserve))
  } catch {
    return Response.json({ error: '写真を保存できませんでした' }, { status: 500 })
  }
}
