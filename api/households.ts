import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

const uuid = z.string().uuid()
const email = z.email().max(320)
const accept = z.object({ action: z.literal('accept'), token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
const invite = z.object({ action: z.literal('invite'), householdId: uuid, email })
const revokeMember = z.object({ action: z.literal('revoke-member'), householdId: uuid, userId: uuid })
const revokeInvite = z.object({ action: z.literal('revoke-invite'), householdId: uuid, inviteId: uuid })
const addMember = z.object({ action: z.literal('add-member'), householdId: uuid, name: z.string().trim().min(1).max(40) })
const createTabletCode = z.object({ action: z.literal('create-tablet-code'), householdId: uuid, userId: uuid })
const nameMember = z.object({ action: z.literal('name-member'), householdId: uuid, userId: uuid, dinerId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).nullable() })
const bodySchema = z.discriminatedUnion('action', [accept, invite, revokeMember, revokeInvite, addMember, createTabletCode, nameMember])
const isRedeem = z.object({ action: z.literal('redeem-tablet-code'), code: z.unknown().optional() })
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const tabletCode = z.string()
  .transform((code) => code.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0'))
  .pipe(z.string().regex(/^[0-9A-HJKMNP-TV-Z]{8}$/))

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const readBody = async (request: Request): Promise<unknown> => {
  if (Number(request.headers.get('content-length') ?? 0) > 2048) return undefined
  try {
    const text = await request.text()
    return text.length > 2048 ? undefined : JSON.parse(text)
  } catch { return undefined }
}

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
const fail = (status: number) => json({ error: status === 500 ? 'Server error' : status === 403 ? 'Forbidden' : 'Invalid request' }, status)

export default {
  async fetch(request: Request): Promise<Response> {
    const url = process.env.SUPABASE_URL
    const key = process.env.SUPABASE_SECRET_KEY
    if (!url || !key) return fail(500)
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    const raw = request.method === 'POST' ? await readBody(request) : undefined

    // The only unauthenticated action: a new tablet has nothing but its code.
    const redeem = isRedeem.safeParse(raw)
    if (redeem.success) {
      const code = tabletCode.safeParse(redeem.data.code)
      if (!code.success) return fail(400)
      const { data, error } = await db.rpc('redeem_tablet_code', { p_token_hash: sha256(code.data) })
      if (error) return fail(500)
      const member = data?.[0]
      if (!member) return fail(403)
      const link = await db.auth.admin.generateLink({ type: 'magiclink', email: member.email })
      if (link.error || link.data.user.id !== member.user_id || !link.data.properties.hashed_token) return fail(500)
      return json({ tokenHash: link.data.properties.hashed_token })
    }

    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return fail(401)
    const { data: { user }, error: authError } = await db.auth.getUser(token)
    if (authError || !user) return fail(401)
    if (!user.email || !user.email_confirmed_at || user.is_anonymous) return fail(403)

    if (request.method === 'GET') {
      const householdId = new URL(request.url).searchParams.get('householdId')
      if (!householdId) {
        const { data, error } = await db.from('household_memberships').select('household_id,role').eq('user_id', user.id)
        return error ? fail(500) : json({ households: data })
      }
      if (!uuid.safeParse(householdId).success) return fail(400)
      const { data, error } = await db.rpc('list_household_members', { p_household_id: householdId, p_user_id: user.id })
      return error ? fail(500) : data === null ? fail(403) : json({ members: data })
    }

    if (request.method !== 'POST') return fail(405)
    const parsed = bodySchema.safeParse(raw)
    if (!parsed.success) return fail(400)
    const body = parsed.data

    if (body.action === 'accept') {
      const { data, error } = await db.rpc('accept_household_invitation', {
        p_token_hash: sha256(body.token),
        p_user_id: user.id,
        p_email: user.email.toLowerCase(),
      })
      return error ? fail(error.message === 'invalid_invitation' ? 403 : 500) : json({ householdId: data })
    }

    // Not only for the creator: an adult may name themselves. The database decides.
    if (body.action === 'name-member') {
      const { data, error } = await db.rpc('name_household_member', { p_household_id: body.householdId, p_actor_id: user.id, p_user_id: body.userId, p_diner_id: body.dinerId })
      return error ? fail(500) : data === 200 ? json({ named: true }) : fail(data)
    }

    const { data: membership, error: memberError } = await db.from('household_memberships').select('role').eq('user_id', user.id).eq('household_id', body.householdId).maybeSingle()
    if (memberError) return fail(500)
    if (membership?.role !== 'creator') return fail(403)

    if (body.action === 'invite') {
      const secret = randomBytes(32).toString('base64url')
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      const { data, error } = await db.from('household_invitations').insert({
        token_hash: sha256(secret),
        email: body.email.trim().toLowerCase(), role: 'member', household_id: body.householdId, expires_at: expiresAt,
      }).select('id').single()
      return error ? fail(500) : json({ inviteId: data.id, token: secret, expiresAt }, 201)
    }

    if (body.action === 'add-member') {
      const address = `tablet-${randomUUID()}@tablet.invalid`
      const { data: account, error: accountError } = await db.auth.admin.createUser({ email: address, email_confirm: true })
      if (accountError) return fail(500)
      const { error } = await db.from('household_memberships').insert({
        household_id: body.householdId, user_id: account.user.id, email: address, role: 'member', member_name: body.name,
      })
      if (!error) return json({ userId: account.user.id }, 201)
      await db.auth.admin.deleteUser(account.user.id)
      return fail(500)
    }

    if (body.action === 'create-tablet-code') {
      const { data: member, error: targetError } = await db.from('household_memberships').select('email').eq('household_id', body.householdId).eq('user_id', body.userId).not('member_name', 'is', null).maybeSingle()
      if (targetError) return fail(500)
      if (!member) return fail(404)
      const code = Array.from(randomBytes(8), (byte) => alphabet[byte & 31]).join('')
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()
      const { data, error } = await db.from('household_invitations').insert({
        token_hash: sha256(code), email: member.email, role: 'member', household_id: body.householdId, expires_at: expiresAt,
      }).select('id').single()
      return error ? fail(500) : json({ inviteId: data.id, code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt }, 201)
    }

    if (body.action === 'revoke-member') {
      const { data, error } = await db.rpc('revoke_household_member', { p_household_id: body.householdId, p_user_id: body.userId })
      return error ? fail(500) : data ? json({ revoked: true }) : fail(404)
    }

    const { data, error } = await db.from('household_invitations').update({ revoked_at: new Date().toISOString() }).eq('id', body.inviteId).eq('household_id', body.householdId).eq('role', 'member').is('used_at', null).is('revoked_at', null).select('id')
    return error ? fail(500) : data?.length ? json({ revoked: true }) : fail(404)
  },
}
