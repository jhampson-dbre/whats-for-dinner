import { createClient, isAuthApiError, isAuthSessionMissingError, type Session } from '@supabase/supabase-js'

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL
const key: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
/** Undefined when sign-in is not configured; the app then stays local to this device. */
export const supabase = url && key ? createClient(url, key) : undefined

export type Member = { user_id: string; email: string; role: 'creator' | 'member'; member_name: string | null }
export type Household = { id: string; userId: string; role: Member['role']; members: Member[] }

/** People who join with a tablet code can look at everything, but only check off shopping. */
export const usesTabletCode = ({ members, userId }: Household) => members.some((member) => member.user_id === userId && member.member_name)

export class SessionError extends Error {
  readonly kind: 'signed-out' | 'forbidden' | 'invalid' | 'unreachable'
  /** True when there had been a session and Auth rejected it. */
  readonly ended: boolean
  constructor(kind: SessionError['kind'], ended = false) {
    super(kind)
    this.kind = kind
    this.ended = ended
  }
}

const client = () => {
  if (!supabase) throw new Error('Sign-in is not configured')
  return supabase.auth
}

// Everything else (offline, 5xx, rate limits, a refresh overtaken by another tab) says nothing about the session itself.
const isRejection = (error: unknown) => isAuthSessionMissingError(error) || (isAuthApiError(error) && error.status !== 429)

async function getSession(refresh = false): Promise<Session> {
  const { data, error } = refresh ? await client().refreshSession() : await client().getSession()
  if (data.session) return data.session
  if (!error) throw new SessionError('signed-out')
  if (!isRejection(error)) throw new SessionError('unreachable')
  // auth-js keeps a session whose access token has not expired yet, even after Auth rejected its refresh token.
  await client().signOut({ scope: 'local' })
  throw new SessionError('signed-out', true)
}

/** Current access token; throws a SessionError. Pass true after an API 401 to force one refresh. */
export const getAccessToken = async (refresh = false) => (await getSession(refresh)).access_token

/** Tokens for one person only: null once they are signed out or someone else has signed in. */
export const accessTokenFor = (userId: string) => async (refresh = false): Promise<string | null> => {
  try {
    const session = await getSession(refresh)
    return session.user.id === userId ? session.access_token : null
  } catch (error) {
    if (error instanceof SessionError && error.kind === 'signed-out') return null
    throw error
  }
}

async function request(query: string, body?: object, token?: string): Promise<Response> {
  try {
    return await fetch(`/api/households${query}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
  } catch { throw new SessionError('unreachable') }
}

async function read<T>(response: Response): Promise<T> {
  // A refusal counts only as the API's own JSON; a proxy or captive portal page does not.
  const value = await response.json().catch(() => { throw new SessionError('unreachable') })
  if (response.ok) return value
  throw new SessionError(response.status === 403 ? 'forbidden' : response.status === 400 ? 'invalid' : 'unreachable')
}

export async function callHouseholds<T>(query: string, body?: object): Promise<T> {
  let response = await request(query, body, await getAccessToken())
  if (response.status === 401) response = await request(query, body, await getAccessToken(true))
  return read<T>(response)
}

/** The signed-in user's household, or undefined when they belong to none. */
export async function loadHousehold(): Promise<Household | undefined> {
  const { user } = await getSession()
  try {
    const { households } = await callHouseholds<{ households: { household_id: string; role: Member['role'] }[] }>('')
    if (!Array.isArray(households)) throw new SessionError('unreachable')
    if (!households.length) return undefined
    const [{ household_id: id, role }] = households
    const { members } = await callHouseholds<{ members: Member[] }>(`?householdId=${encodeURIComponent(id)}`)
    if (!Array.isArray(members)) throw new SessionError('unreachable')
    return { id, userId: user.id, role, members }
  } catch (error) {
    if (error instanceof SessionError && error.kind === 'forbidden') return undefined
    throw error
  }
}

// A redeemed code cannot be redeemed again, so its sign-in token is kept until Auth accepts or rejects it.
let redeemed: { code: string; tokenHash: string } | undefined

/** Signs in with a tablet code; throws a SessionError, 'invalid' when a new code is needed. */
export async function connectWithCode(code: string): Promise<void> {
  if (redeemed?.code !== code) {
    try {
      const { tokenHash } = await read<{ tokenHash: string }>(await request('', { action: 'redeem-tablet-code', code }))
      redeemed = { code, tokenHash }
    } catch (error) {
      throw error instanceof SessionError && error.kind === 'forbidden' ? new SessionError('invalid') : error
    }
  }
  const { error } = await client().verifyOtp({ token_hash: redeemed.tokenHash, type: 'email' })
  if (error && !isRejection(error)) throw new SessionError('unreachable')
  redeemed = undefined
  if (error) throw new SessionError('invalid')
}

export const emailSignInLink = async (email: string) => {
  const { error } = await client().signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/` } })
  if (error) throw error
}

/** Signs out this device only. 'local' means it is signed out here but the server could not be told. */
export async function signOut(): Promise<'done' | 'local' | 'failed'> {
  const { error } = await client().signOut({ scope: 'local' })
  if (!error) return 'done'
  const remaining = await client().getSession()
  return remaining.data.session || remaining.error ? 'failed' : 'local'
}
