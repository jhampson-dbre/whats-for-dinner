import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { auth, createClient, listeners } = vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'public-key')
  const listeners = new Set<(event: string, session: unknown) => void>()
  const auth = { getSession: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn(), verifyOtp: vi.fn(), signInWithOtp: vi.fn(), onAuthStateChange: vi.fn() }
  return { auth, listeners, createClient: vi.fn(() => ({ auth })) }
})
vi.mock('@supabase/supabase-js', async (original) => ({ ...await original<object>(), createClient }))

import SessionGate from './SessionGate'
import { Diners } from '../ui/diners'

const creator = { user_id: 'creator-id', email: 'cook@example.com', role: 'creator', member_name: null, diner_id: null, display_name: 'Pat', name: 'Pat' }
const guest = { user_id: 'guest-id', email: 'guest@example.com', role: 'member', member_name: null, diner_id: null, display_name: 'Robin', name: 'Robin' }
const sam = { user_id: 'sam-id', email: 'tablet-1@tablet.invalid', role: 'member', member_name: 'Sam', diner_id: null, display_name: null, name: 'Sam' }
const offline = new AuthRetryableFetchError('Failed to fetch', 0)
const rejected = new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found')

const session = (id: string) => ({ access_token: `token-${id}`, user: { id } })
const signedIn = (id = 'sam-id') => auth.getSession.mockResolvedValue({ data: { session: session(id) }, error: null })
const signedOut = (error: Error | null = null) => auth.getSession.mockResolvedValue({ data: { session: null }, error })
const emit = (event: string, value: unknown = null) => act(async () => { listeners.forEach((listener) => listener(event, value)) })

let api: ReturnType<typeof vi.fn<(method: string, query: string, body?: Record<string, unknown>, token?: string) => [number, unknown] | Error>>
let role: 'creator' | 'member'
let members: object[]
const household = (method: string, query: string): [number, unknown] => method === 'GET'
  ? [200, query ? { members } : { households: [{ household_id: 'home-id', role }] }]
  : [500, { error: 'Server error' }]
const posts = (action: string) => api.mock.calls.filter(([, , body]) => body?.action === action)
const open = () => render(<SessionGate>{(_household, access) => <><p>The app</p>{access}</>}</SessionGate>)
const enterCode = (code = 'abcd-2345') => {
  fireEvent.change(screen.getByLabelText('Code'), { target: { value: code } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
}

beforeEach(() => {
  role = 'member'
  members = [creator, guest, sam]
  api = vi.fn(household)
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const answer = api(init.method ?? 'GET', url.split('?')[1] ?? '', init.body ? JSON.parse(String(init.body)) : undefined, new Headers(init.headers).get('authorization') ?? undefined)
    if (answer instanceof Error) throw answer
    return Response.json(answer[1], { status: answer[0] })
  })
  auth.onAuthStateChange.mockImplementation((listener) => {
    listeners.add(listener)
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }
  })
  auth.signOut.mockResolvedValue({ error: null })
  auth.verifyOtp.mockImplementation(async () => { signedIn(); return { data: {}, error: null } })
  auth.signInWithOtp.mockResolvedValue({ error: null })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  for (const mock of Object.values(auth)) mock.mockReset()
  listeners.clear()
})

describe('without sign-in settings', () => {
  it('renders the app directly', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    createClient.mockClear()
    const { default: Unconfigured } = await import('./SessionGate')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'public-key')
    render(<Unconfigured>{(household) => <p>{household ? 'Shared' : 'The app'}</p>}</Unconfigured>)
    expect(screen.getByText('The app')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(createClient).not.toHaveBeenCalled()
  })
})

describe('signing in', () => {
  beforeEach(() => signedOut())

  it('connects a tablet with a code', async () => {
    api.mockImplementation((method, query, body) => body ? [200, { tokenHash: 'link-hash' }] : household(method, query))
    open()
    expect(screen.getByRole('status')).toHaveTextContent('Connecting')
    await screen.findByLabelText('Code')
    expect(screen.queryByText('The app')).not.toBeInTheDocument()
    enterCode()
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(posts('redeem-tablet-code')).toEqual([['POST', '', { action: 'redeem-tablet-code', code: 'abcd-2345' }, undefined]])
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'link-hash', type: 'email' })
  })

  it.each([400, 403])('asks for a new code when the server answers %i', async (status) => {
    api.mockReturnValue([status, { error: 'Forbidden' }])
    open()
    await screen.findByLabelText('Code')
    enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('That code didn’t work or has expired. Ask for a new one.')
    expect(auth.verifyOtp).not.toHaveBeenCalled()
  })

  it('finishes a used code after a network failure without redeeming it again', async () => {
    api.mockImplementation((method, query, body) => body ? [200, { tokenHash: 'link-hash' }] : household(method, query))
    auth.verifyOtp.mockResolvedValueOnce({ data: {}, error: offline })
    open()
    await screen.findByLabelText('Code')
    enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t connect')
    enterCode()
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(posts('redeem-tablet-code')).toHaveLength(1)
    expect(auth.verifyOtp).toHaveBeenCalledTimes(2)
  })

  it('drops a used code that sign-in rejects', async () => {
    api.mockImplementation((method, query, body) => body ? [200, { tokenHash: 'link-hash' }] : household(method, query))
    auth.verifyOtp.mockResolvedValue({ data: {}, error: new AuthApiError('expired', 403, 'otp_expired') })
    open()
    await screen.findByLabelText('Code')
    enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask for a new one')
    enterCode()
    await waitFor(() => expect(posts('redeem-tablet-code')).toHaveLength(2))
  })

  it('emails a sign-in link that returns to this app', async () => {
    open()
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'cook@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
    expect(await screen.findByText(/Check your email/)).toHaveAttribute('role', 'status')
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: 'cook@example.com', options: { emailRedirectTo: `${window.location.origin}/` } })
  })

  it('says when the sign-in email cannot be sent', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: new AuthApiError('slow down', 429, 'over_email_send_rate_limit') })
    open()
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'cook@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t send')
  })

  it('opens the app when an emailed link signs in after loading', async () => {
    open()
    await screen.findByLabelText('Code')
    signedIn()
    await emit('SIGNED_IN', session('sam-id'))
    expect(await screen.findByText('The app')).toBeInTheDocument()
  })
})

describe('keeping the session', () => {
  it('shows a connection problem, not sign-in, when an expired session is offline', async () => {
    signedOut(offline)
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    open()
    expect(await screen.findByRole('heading', { name: 'Can’t connect' })).toBeInTheDocument()
    await emit('INITIAL_SESSION')
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument()
    expect(auth.signOut).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('says so when the stored session was rejected', async () => {
    signedOut(rejected)
    open()
    expect(await screen.findByText('You’ve been signed out.')).toBeInTheDocument()
    expect(screen.getByLabelText('Code')).toBeInTheDocument()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('refreshes once after an API 401 and carries on', async () => {
    signedIn()
    api.mockImplementation((method, query, _body, token) => token === 'Bearer new' ? household(method, query) : [401, { error: 'Invalid request' }])
    auth.refreshSession.mockImplementation(async () => {
      auth.getSession.mockResolvedValue({ data: { session: { ...session('sam-id'), access_token: 'new' } }, error: null })
      return { data: { session: { ...session('sam-id'), access_token: 'new' } }, error: null }
    })
    open()
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(auth.refreshSession).toHaveBeenCalledOnce()
  })

  it('keeps the session when the API still says 401 after a refresh', async () => {
    signedIn()
    api.mockReturnValue([401, { error: 'Invalid request' }])
    auth.refreshSession.mockResolvedValue({ data: { session: session('sam-id') }, error: null })
    open()
    expect(await screen.findByRole('heading', { name: 'Can’t connect' })).toBeInTheDocument()
    expect(api).toHaveBeenCalledTimes(2)
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('signs out when the refresh after a 401 is rejected', async () => {
    signedIn()
    api.mockReturnValue([401, { error: 'Invalid request' }])
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: rejected })
    open()
    expect(await screen.findByText('You’ve been signed out.')).toBeInTheDocument()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it.each([
    ['network failure', () => new TypeError('Failed to fetch')],
    ['server fault', (): [number, unknown] => [500, { error: 'Server error' }]],
    ['unexpected answer', (): [number, unknown] => [200, {}]],
  ])('keeps the app and its input after a later %s', async (_name, failure) => {
    signedIn()
    render(<SessionGate>{() => <input aria-label="Draft" />}</SessionGate>)
    const draft = await screen.findByLabelText('Draft')
    fireEvent.change(draft, { target: { value: 'unsaved' } })
    api.mockImplementation(failure)
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText(/Can’t connect/)).toBeInTheDocument()
    expect(screen.getByLabelText('Draft')).toBe(draft)
    expect(draft).toHaveValue('unsaved')
    api.mockImplementation(household)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByText(/Can’t connect/)).not.toBeInTheDocument())
    expect(screen.getByLabelText('Draft')).toBe(draft)
  })

  it('replaces the app once membership is gone or the session ends', async () => {
    signedIn()
    const view = open()
    await screen.findByText('The app')
    api.mockReturnValue([200, { households: [] }])
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText(/isn’t connected to a household/)).toBeInTheDocument()
    expect(screen.queryByText('The app')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Code')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    view.unmount()

    api.mockImplementation(household)
    open()
    await screen.findByText('The app')
    await emit('SIGNED_OUT')
    expect(screen.getByText('You’ve been signed out.')).toBeInTheDocument()
    expect(screen.queryByText('The app')).not.toBeInTheDocument()
  })

  it('checks once while loading and again only for a different account', async () => {
    signedIn()
    open()
    await emit('SIGNED_IN', session('sam-id'))
    await screen.findByText('The app')
    await emit('SIGNED_IN', session('sam-id'))
    expect(api).toHaveBeenCalledTimes(2)
    signedIn('guest-id')
    await emit('SIGNED_IN', session('guest-id'))
    await waitFor(() => expect(api).toHaveBeenCalledTimes(4))
  })

  it('works under StrictMode', async () => {
    signedIn()
    render(<StrictMode><SessionGate>{() => <p>The app</p>}</SessionGate></StrictMode>)
    expect(await screen.findByText('The app')).toBeInTheDocument()
  })
})

describe('household bar', () => {
  it('confirms before signing out a tablet member and shows who else has access without controls', async () => {
    signedIn()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('new code'))
    expect(auth.signOut).not.toHaveBeenCalled()
    const access = within(screen.getByRole('region', { name: 'Shared access' }))
    expect(access.queryByRole('button')).not.toBeInTheDocument()
    expect(access.queryByRole('textbox')).not.toBeInTheDocument()
    expect(access.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['PatSet up this household', 'RobinMember', 'SamYou · Family member with a tablet code'])

    confirm.mockReturnValue(true)
    auth.signOut.mockImplementation(async () => { listeners.forEach((listener) => listener('SIGNED_OUT', null)); return { error: null } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByLabelText('Code')
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(screen.queryByText('You’ve been signed out.')).not.toBeInTheDocument()
  })

  it('reports a failed sign-out and keeps the app when the session remains', async () => {
    signedIn('guest-id')
    const confirm = vi.spyOn(window, 'confirm')
    open()
    const button = await screen.findByRole('button', { name: 'Sign out' })
    auth.signOut.mockResolvedValue({ error: offline })
    signedOut(offline)
    fireEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t sign out')
    expect(screen.getByText('The app')).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('says when only this device could be signed out', async () => {
    signedIn('guest-id')
    open()
    const button = await screen.findByRole('button', { name: 'Sign out' })
    auth.signOut.mockImplementation(async () => { signedOut(); return { error: offline } })
    fireEvent.click(button)
    expect(await screen.findByText(/Signed out on this device/)).toBeInTheDocument()
    expect(screen.getByLabelText('Code')).toBeInTheDocument()
  })

  describe('for the creator', () => {
    beforeEach(() => { role = 'creator'; signedIn('creator-id') })
    const row = (name: string) => within(screen.getByText(name).closest('li')!)

    it('offers only the actions each member can have', async () => {
      open()
      await screen.findByText('The app')
      expect(row('Sam').getByRole('button', { name: 'Connect a tablet for Sam' })).toBeInTheDocument()
      expect(row('Sam').getByRole('button', { name: 'Revoke access for Sam' })).toBeInTheDocument()
      expect(row('Robin').getAllByRole('button')).toEqual([row('Robin').getByRole('button', { name: 'Revoke access for Robin' })])
      expect(row('Pat').queryByRole('button')).not.toBeInTheDocument()
    })

    it('adds a member and shows a code for their tablet', async () => {
      members = [creator]
      api.mockImplementation((method, query, body) => {
        if (body?.action === 'add-member') { members = [creator, sam]; return [201, { userId: 'sam-id' }] }
        if (body?.action === 'create-tablet-code') return [201, { inviteId: 'invite-id', code: 'ABCD-2345', expiresAt: '2026-12-27T18:10:00.000Z' }]
        return household(method, query)
      })
      open()
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Sam' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add family member' }))
      expect(await screen.findByText('ABCD-2345')).toBeInTheDocument()
      expect(screen.getByText(/Works once, until/)).toHaveTextContent(new Date('2026-12-27T18:10:00.000Z').toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
      expect(await screen.findByText('Sam')).toBeInTheDocument()
      expect(posts('add-member')[0][2]).toEqual({ action: 'add-member', householdId: 'home-id', name: 'Sam' })
      expect(posts('create-tablet-code')[0][2]).toEqual({ action: 'create-tablet-code', householdId: 'home-id', userId: 'sam-id' })
      expect(screen.getByLabelText('Name')).toHaveValue('')
    })

    it('refuses a name that someone who signs in already has', async () => {
      open()
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' robin ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add family member' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('already has that name')
      expect(posts('add-member')).toHaveLength(0)
    })

    it('shows someone by the name of a diner nobody else has', async () => {
      const diners = [{ id: 'ava', name: 'Ava', active: true }, { id: 'bo', name: 'Bo', active: true }, { id: 'old', name: 'Old', active: false }]
      members = [{ ...creator, diner_id: 'bo', name: 'Bo' }, guest, sam]
      let status = 409
      api.mockImplementation((method, query, body) => {
        if (body?.action !== 'name-member') return household(method, query)
        if (status !== 200) return [status, { error: 'Invalid request' }]
        members = members.map((member) => (member as typeof guest).user_id === body.userId ? { ...member, diner_id: body.dinerId, name: diners.find((diner) => diner.id === body.dinerId)?.name ?? 'Sam' } : member)
        return [200, { named: true }]
      })
      render(<SessionGate>{(_household, access) => <Diners value={diners}>{access}</Diners>}</SessionGate>)
      expect((await screen.findByText('Bo')).closest('li')).toHaveTextContent('You · Set up this household · cook@example.com')
      fireEvent.click(screen.getByRole('button', { name: 'Change name for Sam' }))
      const choice = screen.getByLabelText('Which diner is Sam?')
      expect(within(choice).getAllByRole('option').map((option) => option.textContent)).toEqual(['No diner, use “Sam”', 'Ava', 'Old'])
      fireEvent.change(choice, { target: { value: 'ava' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('already has that name')
      expect(screen.getByLabelText('Which diner is Sam?')).toHaveValue('ava')
      status = 200
      fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Change name for Ava' })).toHaveFocus())
      expect(screen.getByText('Ava').closest('li')).toHaveTextContent('Added as Sam')
      expect(posts('name-member')[1][2]).toEqual({ action: 'name-member', householdId: 'home-id', userId: 'sam-id', dinerId: 'ava' })

      // An adult is always a diner. Only a tablet member has another name to go back to.
      fireEvent.click(screen.getByRole('button', { name: 'Change name for Bo' }))
      expect(within(screen.getByLabelText('Which diner are you?')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Bo', 'Old'])
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Change name for Bo' })).toHaveFocus())
      fireEvent.click(screen.getByRole('button', { name: 'Change name for Ava' }))
      fireEvent.change(screen.getByLabelText('Which diner is Ava?'), { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
      expect(await screen.findByText('Sam')).toBeInTheDocument()
      expect(posts('name-member')[2][2]).toEqual({ action: 'name-member', householdId: 'home-id', userId: 'sam-id', dinerId: null })
    })

    it('numbers a repeated name, and leaves the focus alone after a name is changed', async () => {
      members = [{ ...creator, diner_id: 'ava' }, guest, sam]
      vi.spyOn(window, 'confirm').mockReturnValue(true)
      render(<SessionGate>{(_household, access) => <Diners value={[{ id: 'ava', name: 'Sam', active: true }]}>{access}</Diners>}</SessionGate>)
      expect(await screen.findByText('Sam (2)')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Change name for Sam' }))
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Change name for Sam' })).toHaveFocus())
      fireEvent.click(screen.getByRole('button', { name: 'Revoke access for Robin' }))
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Shared access' })).toHaveFocus())
    })

    it('confirms before removing a member', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
      api.mockImplementation((method, query, body) => {
        if (body?.action === 'revoke-member') { members = [creator, guest]; return [200, { revoked: true }] }
        return household(method, query)
      })
      open()
      const remove = await screen.findByRole('button', { name: 'Revoke access for Sam' })
      fireEvent.click(remove)
      expect(posts('revoke-member')).toHaveLength(0)
      confirm.mockReturnValue(true)
      fireEvent.click(remove)
      await waitFor(() => expect(screen.queryByText('Sam')).not.toBeInTheDocument())
      expect(posts('revoke-member')[0][2]).toEqual({ action: 'revoke-member', householdId: 'home-id', userId: 'sam-id' })
    })

    it('reports a failed action and keeps the typed name', async () => {
      open()
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Alex' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add family member' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t finish')
      expect(screen.getByLabelText('Name')).toHaveValue('Alex')
      expect(screen.getByText('The app')).toBeInTheDocument()
    })
  })
})

it('explains an emailed link that no longer works', async () => {
  signedOut()
  window.history.replaceState(null, '', '/#error=access_denied&error_code=otp_expired')
  try {
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('That sign-in link has expired or was already used.')
  } finally { window.history.replaceState(null, '', '/') }
})

describe('an adult without a name', () => {
  const nameless = { ...guest, display_name: null, name: 'guest@example.com' }
  beforeEach(() => { members = [creator, nameless, sam]; signedIn('guest-id') })

  it('is asked for one before the app opens', async () => {
    api.mockImplementation((method, query, body) => {
      if (query.includes('kind=settings')) return [200, { records: [{ value: { diners: [{ id: 'ava', name: 'Ava', active: true }] } }] }]
      if (body?.action === 'name-member') { members = [creator, { ...nameless, diner_id: 'ava', display_name: 'Ava', name: 'Ava' }, sam]; return [200, { named: true }] }
      return household(method, query)
    })
    open()
    const choice = await screen.findByLabelText('Which diner are you?')
    expect(screen.queryByText('The app')).toBeNull()
    expect(choice).toHaveValue('')
    fireEvent.change(choice, { target: { value: 'ava' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(posts('name-member')[0][2]).toEqual({ action: 'name-member', householdId: 'home-id', userId: 'guest-id', dinerId: 'ava' })
  })

  it('can still answer after someone else takes the last diner, and is told when a new name is already listed', async () => {
    let diners = [{ id: 'ava', name: 'Ava', active: true }]
    api.mockImplementation((method, query, body) => {
      if (query.includes('kind=settings')) return [200, { revision: 1, records: [{ value: { diners } }] }]
      if (body?.action === 'name-member') { members = [{ ...creator, diner_id: 'ava', name: 'Ava' }, nameless, sam]; diners = [...diners, { id: 'lee', name: 'Lee', active: false }]; return [409, {}] }
      return household(method, query)
    })
    open()
    fireEvent.change(await screen.findByLabelText('Which diner are you?'), { target: { value: 'ava' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/already has that name/)).toBeInTheDocument()
    await waitFor(() => expect(within(screen.getByLabelText('Which diner are you?')).queryByText('Ava')).toBeNull())
    expect(screen.getByLabelText('Which diner are you?')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('Which diner are you?'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'lee' } })
    fireEvent.change(screen.getByLabelText('How often do you eat dinner here?'), { target: { value: 'most' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/already a diner with that name/)).toBeInTheDocument()
    expect(posts('name-member')).toHaveLength(1)
  })

  it('can add themselves as a sometimes diner, past a lost load and someone else’s save', async () => {
    const saved: Record<string, unknown>[] = []
    let loads = 0
    const ava = { id: 'ava', name: 'Ava', active: true }
    api.mockImplementation((method, query, body) => {
      if (query.includes('kind=settings')) return ++loads === 1 ? [500, {}] : [200, { revision: loads, records: loads < 5 ? [] : [{ value: { diners: [ava], hardRestrictions: [], scheduleExceptions: [] } }] }]
      if (body?.changes) { saved.push(body); return saved.length === 1 ? [409, {}] : [200, { revision: 9 }] }
      if (body?.action === 'name-member') { members = [creator, { ...nameless, diner_id: body.dinerId, display_name: 'Lee', name: 'Lee' }, sam]; return [200, { named: true }] }
      return household(method, query)
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'sam' } })
    fireEvent.change(screen.getByLabelText('How often do you eat dinner here?'), { target: { value: 'sometimes' } })
    expect(screen.getByText(/won’t be counted at dinner/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/already has that name/)).toBeInTheDocument()
    expect(saved).toHaveLength(0)
    expect(screen.queryByText('The app')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: ' Lee ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(saved[1]).toMatchObject({ householdId: 'home-id', expectedRevision: 5, changes: [{ kind: 'settings', id: 'settings', value: { diners: [ava, { name: 'Lee', active: false }] } }] })
    const [change] = saved[1].changes as { value: { diners: { id: string }[] } }[]
    expect(posts('name-member')[0][2]).toMatchObject({ userId: 'guest-id', dinerId: change.value.diners[1].id })
  })
})
