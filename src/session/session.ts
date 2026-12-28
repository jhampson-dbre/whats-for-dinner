import { createClient, isAuthApiError, isAuthSessionMissingError, type Session } from '@supabase/supabase-js'

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL
const key: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
/** Undefined when sign-in is not configured; the app then stays local to this device. */
export const supabase = url && key ? createClient(url, key) : undefined

export type Member = {
  user_id: string
  /** Null for someone who joined with a tablet code: they are never sent anyone's address. */
  email: string | null
  role: 'creator' | 'member'
  member_name: string | null
  diner_id: string | null
  /** The name an adult was last linked with. Null until they have been asked who they are. */
  display_name: string | null
  /** What to call them: the linked diner's name, or else their own. */
  name: string
}
export type Household = { id: string; userId: string; role: Member['role']; members: Member[] }

/** People who join with a tablet code can look at everything, but only check off shopping. */
export const usesTabletCode = ({ members, userId }: Household) => members.some((member) => member.user_id === userId && member.member_name)

/** An adult is asked for a name before they can change anything, so that others can tell whose change it was. */
export const needsName = ({ members, userId }: Household) => members.some((member) => member.user_id === userId && !member.member_name && !member.display_name)

export class SessionError extends Error {
  readonly kind: 'signed-out' | 'forbidden' | 'invalid' | 'taken' | 'listed' | 'unreachable'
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

async function request(query: string, body?: object, token?: string, path = '/api/households'): Promise<Response> {
  try {
    return await fetch(`${path}${query}`, {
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
  throw new SessionError(response.status === 403 ? 'forbidden' : response.status === 400 ? 'invalid' : response.status === 409 ? 'taken' : 'unreachable')
}

export async function callHouseholds<T>(query: string, body?: object): Promise<T> {
  let response = await request(query, body, await getAccessToken())
  if (response.status === 401) response = await request(query, body, await getAccessToken(true))
  return read<T>(response)
}

export type Diner = { id: string; name: string; active: boolean }

type Settings = { diners: Diner[] }

async function loadSettings(householdId: string): Promise<{ revision: number; settings: Settings }> {
  const response = await request(`?householdId=${encodeURIComponent(householdId)}&kind=settings&limit=1`, undefined, await getAccessToken(), '/api/records')
  const { revision, records } = await read<{ revision: number; records: { value: Settings }[] }>(response)
  if (!Array.isArray(records)) throw new SessionError('unreachable')
  return { revision, settings: records[0]?.value ?? { diners: [], hardRestrictions: [], scheduleExceptions: [] } as Settings }
}

/** The diners an adult can choose from before the rest of the household has loaded. */
export const loadDiners = async (householdId: string) => (await loadSettings(householdId)).settings.diners

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Adds a diner before the app has opened, and returns their id. Only then: once it is open, its own store saves diners.
 * Trying again after a lost answer finds the diner it added. Anyone else with that name is left as they are, to be chosen from the list.
 */
export async function addOwnDiner(householdId: string, name: string, active: boolean): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const { revision, settings } = await loadSettings(householdId)
    const existing = settings.diners.find((diner) => sameName(diner.name, name))
    if (existing?.active === active) return existing.id
    if (existing) throw new SessionError('listed')
    if (settings.diners.length >= 20) throw new SessionError('invalid')
    const id = crypto.randomUUID()
    const value = { ...settings, diners: [...settings.diners, { id, name: name.trim(), active }] }
    try {
      await read(await request('', { householdId, expectedRevision: revision, idempotencyKey: crypto.randomUUID(), changes: [{ kind: 'settings', id: 'settings', value }] }, await getAccessToken(), '/api/records'))
      return id
    } catch (error) {
      // Someone else saved in between, so add to what they saved.
      if (!(error instanceof SessionError && error.kind === 'taken') || attempt === 3) throw error instanceof SessionError && error.kind === 'taken' ? new SessionError('unreachable') : error
    }
  }
}

/** Shows someone by a diner's name. Null goes back to the name a tablet member was added with. */
export const nameMember = (household: Household, userId: string, dinerId: string | null) =>
  callHouseholds('', { action: 'name-member', householdId: household.id, userId, dinerId })

/** Why a name could not be saved. */
export const nameProblem = (error: unknown) => error instanceof SessionError && error.kind === 'taken'
  ? 'Someone else who signs in already has that name. Choose a different one, so everyone can tell you apart.'
  : error instanceof SessionError && error.kind === 'listed' ? 'There is already a diner with that name. Choose it from the list, or use a different name.'
  : error instanceof SessionError && error.kind === 'invalid' ? 'That name can’t be added. A household can have up to 20 diners, so choose one from the list or ask someone to make room.'
  : 'Couldn’t save the name. Check the connection and try again.'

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
