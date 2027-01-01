import type { Auth, UserRecord } from 'firebase-admin/auth'
import { FieldValue, Timestamp, type DocumentReference, type Firestore, type Query } from 'firebase-admin/firestore'

const day = 24 * 60 * 60 * 1000
const retired = '退会済みユーザー'
type Accounts = Pick<Auth, 'getUser' | 'deleteUser'>
type RemovePhoto = (id: string) => Promise<void>

async function deleteMatches(query: Query) {
  while (true) {
    const page = await query.limit(200).get()
    if (page.empty) return
    const batch = query.firestore.batch()
    for (const row of page.docs) batch.delete(row.ref)
    await batch.commit()
    if (page.size < 200) return
  }
}

async function removeChats(db: Firestore, uid: string) {
  const rooms = await db.collection('directChats').where('members', 'array-contains', uid).get()
  for (const room of rooms.docs) {
    await room.ref.update({ status: 'closed' })
    await deleteMatches(room.ref.collection('messages').where('senderUid', '==', uid))
    // 評価はヒーローの下に保存される。投稿者が一致するものだけを削除する。
    await db.runTransaction(async tx => {
      const data = (await tx.get(room.ref)).data()
      if (!data?.members.includes(uid)) return
      const other = data.members.find((id: string) => id !== uid)
      if (!other || other.includes('/')) throw new Error('Invalid chat')
      const rating = db.collection('userProfiles').doc(other).collection('ratings').doc(room.id)
      const sent = await tx.get(rating)
      // 相手もゲストなら、こちらの匿名化後も相手が投稿した評価を探せるようにする。
      const received = db.collection('userProfiles').doc(uid).collection('ratings').doc(room.id)
      if ((await tx.get(received)).get('citizenUid') === other) {
        const peer = db.collection('guestSessions').doc(other)
        if ((await tx.get(peer)).get('lastActiveAt')) {
          tx.set(peer.collection('ratings').doc(room.id), { target: received })
        }
      }
      if (sent.get('citizenUid') === uid) tx.delete(rating)
      // 相手のメッセージと閲覧権限を保ち、退会者のUID・名前を残さない。
      const alias = 'removed-' + room.id
      tx.update(room.ref, {
        members: [other, alias],
        names: { [other]: data.names[other], [alias]: retired },
        participantRoles: { [other]: data.participantRoles[other], [alias]: data.participantRoles[uid] },
        requesterUid: data.requesterUid === uid ? alias : data.requesterUid,
      })
    })
  }
}

async function removeHelpData(db: Firestore, uid: string) {
  for (const field of ['authorUid', 'acceptedHelperUid']) {
    const posts = await db.collection('helpPosts').where(field, '==', uid).get()
    for (const post of posts.docs) {
      const author = field === 'authorUid'
      await db.runTransaction(async tx => {
        const data = (await tx.get(post.ref)).data()
        if (data?.[field] !== uid) return
        const other = author ? data.acceptedHelperUid : data.authorUid
        if (typeof other === 'string' && other && !other.includes('/')) {
          const lock = db.collection('activeHelps').doc(other)
          if ((await tx.get(lock)).get('helpId') === post.id) tx.delete(lock)
        }
        tx.update(post.ref, { status: 'closed' })
      })
      await deleteMatches(post.ref.collection('messages').where('senderUid', '==', uid))
      if (author) await deleteMatches(post.ref.collection('private'))
      // 他の参加者のメッセージを残すため、共有投稿は必要な識別情報だけにする。
      const alias = 'removed-' + post.id
      if (author) {
        await db.runTransaction(async tx => {
          const data = (await tx.get(post.ref)).data()
          if (data?.authorUid !== uid) return
          if (!data.acceptedHelperUid) tx.delete(post.ref)
          else tx.set(post.ref, {
            status: 'closed', authorUid: alias, authorName: retired,
            acceptedHelperUid: data.acceptedHelperUid, acceptedHelperName: data.acceptedHelperName ?? '',
            title: '削除された投稿', description: '',
          })
        })
      } else {
        await post.ref.update({ acceptedHelperUid: alias, acceptedHelperName: retired })
      }
    }
  }
}

async function lookup(auth: Accounts, uid: string): Promise<UserRecord | null> {
  try { return await auth.getUser(uid) }
  catch (error) {
    if ((error as { code?: string }).code === 'auth/user-not-found') return null
    throw error
  }
}

function registered(user: UserRecord | null) {
  return user && (user.providerData.length > 0 || user.email || user.phoneNumber)
}

async function cleanOne(db: Firestore, auth: Accounts, session: DocumentReference,
  cutoff: number, destroy: RemovePhoto) {
  const uid = session.id
  const user = await lookup(auth, uid)
  if (registered(user)) return false
  const claimed = await db.runTransaction(async tx => {
    const data = (await tx.get(session)).data()
    if (!data || !(data.lastActiveAt instanceof Timestamp) || data.lastActiveAt.toMillis() > cutoff) return false
    if (!data.deleting) tx.update(session, { deleting: true })
    return true
  })
  if (!claimed) return false

  // 認証アカウントが削除済みでも、途中で止まった後処理は再開する。
  const current = await lookup(auth, uid)
  if (registered(current)) return false
  if (current) await auth.deleteUser(uid)
  const batch = db.batch()
  for (const name of ['userProfiles', 'heroLocations', 'heroPresence', 'activeHelps']) {
    batch.delete(db.collection(name).doc(uid))
  }
  await batch.commit()
  await removeChats(db, uid)
  await removeHelpData(db, uid)

  for (const index of (await session.collection('ratings').get()).docs) {
    await db.runTransaction(async tx => {
      const target = index.get('target') as DocumentReference
      if ((await tx.get(target)).get('citizenUid') === uid) tx.delete(target)
      tx.delete(index.ref)
    })
  }
  const uploads = await session.collection('uploads').get()
  for (const photo of uploads.docs) {
    const id = photo.get('id')
    if (typeof id !== 'string' || !/^nearu\/posts\/[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid photo ID')
    await destroy(id)
    await photo.ref.delete()
  }
  // 旧IDトークンによる再作成を防ぐため、削除済みの印だけ次の日次処理まで残す。
  await session.set({ deleting: true, removedAt: FieldValue.serverTimestamp() })
  return true
}

export async function cleanupGuests(db: Firestore, auth: Accounts, destroy: RemovePhoto, now = Date.now()) {
  const cutoff = now - day
  const sessions = db.collection('guestSessions')
  await deleteMatches(sessions.where('removedAt', '<=', Timestamp.fromMillis(cutoff)))
  const expired = sessions.where('lastActiveAt', '<=', Timestamp.fromMillis(cutoff)).orderBy('lastActiveAt')
  let page = await expired.limit(50).get()
  let deleted = 0
  let failed = 0
  while (!page.empty) {
    for (const session of page.docs) {
      try {
        if (await cleanOne(db, auth, session.ref, cutoff, destroy)) deleted++
      } catch {
        failed++
      }
    }
    if (page.size < 50) break
    page = await expired.startAfter(page.docs[page.size - 1]).limit(50).get()
  }
  return { deleted, failed }
}
