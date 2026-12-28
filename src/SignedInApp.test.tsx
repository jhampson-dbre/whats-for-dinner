import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { fireEvent, render, screen, waitFor, act } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { auth, listeners } = vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'public-key')
  const listeners = new Set<(event: string, session: unknown) => void>()
  return { listeners, auth: { getSession: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn(), onAuthStateChange: vi.fn() } }
})
vi.mock('@supabase/supabase-js', async (original) => ({ ...await original<object>(), createClient: () => ({ auth }) }))

import App from './App'
import SessionGate from './session/SessionGate'
import { toRecords } from './state/records'
import { createEmptyAppState } from './state/storage'
import { addMeal, editRecipe, go } from './test/screens'

const home = '31a95af5-89dc-4858-9546-5c039852f63a'
const lost = /The last change made here may not have been saved/
const session = (id: string, token = `token-${id}`) => ({ access_token: token, user: { id } })
const signedIn = (id: string, token?: string) => auth.getSession.mockResolvedValue({ data: { session: session(id, token) }, error: null })
const emit = (event: string, value: unknown = null) => act(async () => { listeners.forEach((listener) => listener(event, value)) })
const signedOut = async () => { auth.getSession.mockResolvedValue({ data: { session: null }, error: null }); await emit('SIGNED_OUT') }

/** Both APIs, for one household whose members are named after their user ids. */
function serve() {
  const state = createEmptyAppState()
  state.meals.push({ id: 'soup', name: 'Soup', active: true })
  const rows = toRecords(state)
  const server = { revision: 0, member: true, down: false, writers: [] as string[], write: undefined as undefined | ((token: string) => Response | undefined | Promise<Response | undefined>) }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'https://dinner.example')
    const token = new Headers(init.headers).get('authorization')!.replace('Bearer ', '')
    if (url.pathname === '/api/households' && server.down) return Response.json({}, { status: 500 })
    if (url.pathname === '/api/households') return Response.json(url.search
      ? { members: ['sam', 'alex'].map((id) => ({ user_id: id, email: `${id}@example.com`, role: 'member', member_name: null, diner_id: null, display_name: id, name: id })) }
      : { households: server.member ? [{ household_id: home, role: 'member' }] : [] })
    if (!server.member) return Response.json({}, { status: 403 })
    if (init.method === 'POST') {
      const answer = await server.write?.(token)
      if (answer) return answer
      server.writers.push(token)
      for (const row of JSON.parse(String(init.body)).changes) rows.set(`${row.kind}:${row.id}`, row)
      return Response.json({ revision: server.revision += 1 })
    }
    return Response.json({ revision: server.revision, nextCursor: null, records: [...rows.values()].map((row, seq) => ({ ...row, seq: seq + 1 })).filter((row) => row.kind === url.searchParams.get('kind')) })
  })
  return server
}

let server: ReturnType<typeof serve>
const open = async () => {
  render(<StrictMode><SessionGate>{(household) => <App household={household} />}</SessionGate></StrictMode>)
  await screen.findByText('Saved for your household.')
}
/** The household has one meal. */
const rename = (name: string) => { go('Recipes'); fireEvent.change(screen.getByLabelText('Search recipes'), { target: { value: '' } }); editRecipe(document.querySelector('.recipe-list .dinner-title')!.textContent!, { 'Meal name': name }) }
const failToSave = async () => {
  server.write = () => Response.json({}, { status: 500 })
  rename('Stew')
  await screen.findByText(/Your last change is not saved yet/)
  server.write = undefined
}

beforeEach(() => {
  server = serve()
  signedIn('sam')
  auth.signOut.mockResolvedValue({ error: null })
  auth.onAuthStateChange.mockImplementation((listener) => { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  for (const mock of Object.values(auth)) mock.mockReset()
  listeners.clear()
})

describe('unsaved changes when a sign-in ends', () => {
  it('says so after the session ends, until someone has read it', async () => {
    await open()
    await failToSave()
    await signedOut()
    expect(screen.getByText('You’ve been signed out.')).toBeInTheDocument()
    expect(screen.getByText(lost)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()

    signedIn('sam')
    await emit('SIGNED_IN', session('sam'))
    await screen.findByText('Saved for your household.')
    fireEvent(document, new Event('visibilitychange'))
    await screen.findByText('Saved for your household.')
    go('Recipes')
    expect(screen.getByRole('button', { name: 'Soup' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByText(lost)).not.toBeInTheDocument()
  })

  it('says nothing when everything was saved', async () => {
    await open()
    rename('Stew')
    await waitFor(() => expect(server.writers).toEqual(['token-sam']))
    await screen.findByText('Saved for your household.')
    await signedOut()
    expect(screen.getByText('You’ve been signed out.')).toBeInTheDocument()
    expect(screen.queryByText(lost)).not.toBeInTheDocument()
  })

  it('never sends one person’s change as another', async () => {
    await open()
    await failToSave()
    // Another tab signs in as someone else; this tab has not caught up yet.
    signedIn('alex')
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await screen.findByText(/your sign-in was not accepted/)
    expect(server.writers).toEqual([])

    await emit('SIGNED_IN', session('alex'))
    await screen.findByText('Saved for your household.')
    expect(screen.getByText(lost)).toBeInTheDocument()
    go('Recipes')
    expect(screen.getByRole('button', { name: 'Soup' })).toBeInTheDocument()
    rename('Curry')
    await waitFor(() => expect(server.writers).toEqual(['token-alex']))
  })

  it('hides one person’s household as soon as someone else signs in, even if the server cannot be reached', async () => {
    await open()
    await failToSave()
    server.down = true
    signedIn('alex')
    await emit('SIGNED_IN', session('alex'))
    expect(await screen.findByRole('heading', { name: 'Can’t connect' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(screen.getByText(lost)).toBeInTheDocument()
  })

  it('ignores a check for the last person that finishes after someone else signs in', async () => {
    await open()
    const fetchNow = fetch
    const idle = () => {}
    let finish = idle
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await fetchNow(input, init)
      if (input.startsWith('/api/households?')) await new Promise<void>((resolve) => { finish = resolve })
      return response
    })
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(finish).not.toBe(idle))
    server.down = true
    signedIn('alex')
    // Sam's answer lands between the sign-in event and the check that follows it.
    await act(async () => { listeners.forEach((listener) => listener('SIGNED_IN', session('alex'))); finish() })
    expect(await screen.findByRole('heading', { name: 'Can’t connect' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('sends nothing more for a screen that is gone, even if the same person returns', async () => {
    await open()
    let answer = () => {}
    server.write = () => new Promise<undefined>((resolve) => { answer = () => resolve(undefined) })
    rename('Stew')
    await screen.findByText('Saving for your household…')
    rename('Curry')
    await signedOut()
    server.write = undefined
    signedIn('sam')
    await emit('SIGNED_IN', session('sam'))
    await screen.findByText('Saved for your household.')
    await act(async () => { answer(); await new Promise((resolve) => setTimeout(resolve, 50)) })
    expect(server.writers).toEqual(['token-sam'])
    expect(screen.getByText(lost)).toBeInTheDocument()
  })

  it('says so when access was removed before the change was saved', async () => {
    await open()
    server.member = false
    addMeal('Stew')
    expect(await screen.findByText(lost)).toBeInTheDocument()
    expect(screen.getByText(/You no longer have access/)).toBeInTheDocument()
  })

  it('asks before signing out with an unsaved change', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await open()
    await failToSave()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('not saved yet'))
    expect(auth.signOut).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await screen.findByText('Saved for your household.')
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledTimes(1)
  })
})

it('renews a rejected token once and finishes the save', async () => {
  await open()
  auth.refreshSession.mockImplementation(async () => { signedIn('sam', 'renewed'); return { data: { session: session('sam', 'renewed') }, error: null } })
  server.write = (token) => token === 'renewed' ? undefined : Response.json({}, { status: 401 })
  rename('Stew')
  await waitFor(() => expect(server.writers).toEqual(['renewed']))
  await screen.findByText('Saved for your household.')
  expect(auth.refreshSession).toHaveBeenCalledOnce()
})

it('keeps the change when the connection drops while a token is renewed', async () => {
  await open()
  auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
  server.write = () => Response.json({}, { status: 401 })
  rename('Stew')
  await waitFor(() => expect(auth.refreshSession).toHaveBeenCalledOnce())
  server.write = undefined
  await screen.findByText(/Your last change is not saved yet/)
  fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
  await screen.findByText('Saved for your household.')
  expect(server.writers).toEqual(['token-sam'])
})
