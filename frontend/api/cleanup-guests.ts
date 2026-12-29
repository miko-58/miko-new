import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { v2 as cloudinary } from 'cloudinary'
import { getFirebaseApp } from './_lib/firebaseAdmin.js'
import { cloudinaryConfig } from './_lib/cloudinaryPhotos.js'
import { cleanupGuests } from './_lib/guestCleanup.js'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'no-store' }
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401, headers })
  }
  const app = getFirebaseApp()
  const result = await cleanupGuests(getFirestore(app), getAuth(app), async id => {
    const response = await cloudinary.uploader.destroy(id, {
      ...cloudinaryConfig(), type: 'authenticated', resource_type: 'image', invalidate: true,
    })
    if (!['ok', 'not found'].includes(response.result)) throw new Error('Photo deletion failed')
  })
  return Response.json(result, { headers, status: result.failed ? 500 : 200 })
}
