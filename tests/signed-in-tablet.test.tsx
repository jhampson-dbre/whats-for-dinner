import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { clients } = vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'browser-key')
  return { clients: {} as Record<string, unknown> }
})
// The browser client is created on import, so each client is looked up when it is used.
vi.mock('@supabase/supabase-js', async (original) => ({
  ...await original<object>(), createClient: (_url: string, key: string) => new Proxy({}, { get: (_target, name) => (clients[key] as Record<PropertyKey, unknown>)[name] }),
}))

import households from '../api/households'
import records from '../api/records'
import App from '../src/App'
import SessionGate from '../src/session/SessionGate'
import { createSharedHousehold } from '../src/state/sharedHousehold'
import { go } from '../src/test/screens'

const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
const cook = '11111111-1111-4111-8111-111111111111'
const sam = '22222222-2222-4222-8222-222222222222'
const casts: Record<string, string> = {
  p_household_id: 'uuid', p_user_id: 'uuid', p_revision: 'bigint', p_expected_revision: 'bigint', p_after: 'bigint', p_limit: 'integer', p_plan_ids: 'text[]',
  p_keys: 'jsonb', p_incoming: 'jsonb', p_pairs: 'jsonb', p_corrections: 'jsonb', p_changes: 'jsonb', p_refs: 'jsonb',
}
const slow = { timeout: 10_000 }
let db: PGlite

/** The real sign-in gate, screens, API handlers, and SQL. Supabase Auth and PostgREST are stood in for; tokens are user ids. */
beforeEach(async () => {
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-key')
  db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key)')
  for (const name of ['20260927000000_household_access.sql', '20260927000001_household_records.sql', '20260927000002_household_backup.sql', '20261227000000_tablet_codes.sql', '20261227000001_shopping_trips.sql']) await db.exec(await readFile(resolve('supabase/migrations', name), 'utf8'))
  await db.query('insert into public.households(id) values ($1)', [householdId])
  await db.query('insert into auth.users(id) values ($1), ($2)', [cook, sam])
  await db.query("insert into public.household_memberships(household_id,user_id,email,role,member_name) values ($1,$2,'cook@example.com','creator',null), ($1,$3,'tablet-1@tablet.invalid','member','Sam')", [householdId, cook, sam])
  clients['server-key'] = {
    auth: {
      getUser: async (id: string) => ({ data: { user: { id, email: `${id}@example.com`, email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }),
      admin: { generateLink: async () => ({ data: { user: { id: sam }, properties: { hashed_token: 'link-for-sam' } }, error: null }) },
    },
    from: () => ({
      select: (columns: string) => ({ eq: async (_column: string, id: string) => ({ data: (await db.query(`select ${columns} from public.household_memberships where user_id = $1`, [id])).rows, error: null }) }),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      const entries = Object.entries(args)
      const { rows } = await db.query<{ result: unknown }>(`select ${name === 'redeem_tablet_code' ? '*' : 'result'} from public.${name}(${entries.map(([key], index) => `${key} => $${index + 1}::${casts[key] ?? 'text'}`).join(', ')}) result`, entries.map(([key, value]) => casts[key] === 'jsonb' ? JSON.stringify(value) : value))
      return { data: name === 'redeem_tablet_code' ? rows : rows[0].result, error: null }
    },
  }
  let session: object | null = null
  clients['browser-key'] = { auth: {
    getSession: async () => ({ data: { session }, error: null }),
    verifyOtp: async ({ token_hash: hash }: { token_hash: string }) => { if (hash === 'link-for-sam') session = { access_token: sam, user: { id: sam } }; return { error: null } },
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
  } }
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => (input.startsWith('/api/records') ? records : households).fetch(new Request(new URL(input, 'https://dinner.example'), init)))
}, 60_000)
afterEach(async () => { await db.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

it('loads the shared household on a tablet signed in with a code, and shares its edits', async () => {
  const creator = createSharedHousehold({ householdId, getAccessToken: async () => cook })
  await creator.refresh()
  const from = creator.getSnapshot().state!
  creator.commit({ ...from, meals: [{ id: 'soup', name: 'Lentil soup', active: true }] }, from)
  await waitFor(() => expect(creator.getSnapshot().save).toBe('saved'), slow)
  const code = 'ABCD2345'
  await db.query("insert into public.household_invitations(token_hash,email,role,household_id,expires_at) values (encode(sha256(convert_to($1,'utf8')),'hex'),'tablet-1@tablet.invalid','member',$2,now() + interval '10 minutes')", [code, householdId])
  localStorage.setItem('whats-for-dinner.app-state', 'this-browser-only')

  render(<SessionGate>{(household) => <App household={household} />}</SessionGate>)
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: 'abcd-2345' } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await screen.findByRole('navigation', { name: 'Main' }, slow)
  go('Recipes')
  fireEvent.change(screen.getByLabelText('Meal name Lentil soup'), { target: { value: 'Tomato soup' } })
  await screen.findByText('Saved for your household.', undefined, slow)

  await creator.refresh()
  expect(creator.getSnapshot().state!.meals).toEqual([expect.objectContaining({ id: 'soup', name: 'Tomato soup' })])
  expect(localStorage.getItem('whats-for-dinner.app-state')).toBe('this-browser-only')
}, 90_000)
