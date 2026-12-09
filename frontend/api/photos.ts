import { cloudinaryConfig, uploadCloudinaryPhoto } from './_lib/cloudinaryPhotos.js'
import { verifyBearerToken } from './_lib/firebaseAdmin.js'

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

    const buffer = Buffer.from(await file.arrayBuffer())
    return Response.json(await uploadCloudinaryPhoto(buffer))
  } catch {
    return Response.json({ error: '写真を保存できませんでした' }, { status: 500 })
  }
}
