import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeEnvValue, normalizePrivateKey } from '../frontend/api/_lib/firebaseAdmin.ts'
import { GET as healthGet } from '../frontend/api/health.ts'
import { POST as photosPost } from '../frontend/api/photos.ts'
import { extractChatId, GET as resultPhotosGet } from '../frontend/api/result-photos/[chatId].ts'

test('normalizeEnvValue and normalizePrivateKey strip quotes, commas, and unescape newlines', () => {
  assert.equal(normalizeEnvValue('  "help5-d7f86",  '), 'help5-d7f86')
  assert.equal(
    normalizePrivateKey('"-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",'),
    '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
  )
})

test('health endpoint returns 200 OK JSON', async () => {
  const response = healthGet()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { message: 'API OK!' })
})

test('extractChatId decodes valid IDs and rejects invalid ones', () => {
  assert.equal(
    extractChatId(
      'https://miko-new.vercel.app/api/result-photos/v2_28%3A912Yxv7C7VVQY2jCcePwAmS6GOr128%3Aib6tAKo0QmMYJ4zPIMqml8sMcb93',
    ),
    'v2_28:912Yxv7C7VVQY2jCcePwAmS6GOr128:ib6tAKo0QmMYJ4zPIMqml8sMcb93',
  )
  assert.equal(extractChatId('https://miko-new.vercel.app/api/result-photos/'), null)
  assert.equal(extractChatId('https://miko-new.vercel.app/api/result-photos/a%2Fb'), null)
  assert.equal(extractChatId('https://miko-new.vercel.app/api/result-photos/%E0%A4%A'), null)
  assert.equal(extractChatId(`https://miko-new.vercel.app/api/result-photos/${'a'.repeat(1501)}`), null)
})

test('photo endpoints reject requests without Bearer token', async () => {
  const uploadRes = await photosPost(new Request('https://miko-new.vercel.app/api/photos', { method: 'POST' }))
  assert.equal(uploadRes.status, 401)
  assert.deepEqual(await uploadRes.json(), { error: 'ログインが必要です' })

  const getRes = await resultPhotosGet(
    new Request('https://miko-new.vercel.app/api/result-photos/chat-1', { method: 'GET' }),
  )
  assert.equal(getRes.status, 401)
  assert.equal(getRes.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await getRes.json(), { error: 'ログインが必要です' })
})
