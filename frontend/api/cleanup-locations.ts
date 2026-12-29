import { getFirestore } from 'firebase-admin/firestore'
import { getFirebaseApp } from './_lib/firebaseAdmin.js'
import { cleanupLocations } from './_lib/locationCleanup.js'

const headers = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401, headers })
  }
  const deleted = await cleanupLocations(getFirestore(getFirebaseApp()))
  return Response.json({ deleted }, { headers })
}
