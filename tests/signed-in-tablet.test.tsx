import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
import { confirmTrip, setAvailability, shoppingList } from '../src/domain/shoppingList'
import type { AppStateV4 } from '../src/state/schema'
import { go } from '../src/test/screens'

const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
const cook = '11111111-1111-4111-8111-111111111111'
const sam = '22222222-2222-4222-8222-222222222222'
const casts: Record<string, string> = {
  p_household_id: 'uuid', p_user_id: 'uuid', p_actor_id: 'uuid', p_revision: 'bigint', p_expected_revision: 'bigint', p_after: 'bigint', p_limit: 'integer', p_plan_ids: 'text[]',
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
  for (const name of ['20260927000000_household_access.sql', '20260927000001_household_records.sql', '20260927000002_household_backup.sql', '20261227000000_tablet_codes.sql', '20261227000001_shopping_trips.sql', '20261228000000_member_diners.sql']) await db.exec(await readFile(resolve('supabase/migrations', name), 'utf8'))
  await db.query('insert into public.households(id) values ($1)', [householdId])
  await db.query('insert into auth.users(id) values ($1), ($2)', [cook, sam])
  await db.query("insert into public.household_memberships(household_id,user_id,email,role,member_name) values ($1,$2,'cook@example.com','creator',null), ($1,$3,'tablet-1@tablet.invalid','member','Sam')", [householdId, cook, sam])
  clients['server-key'] = {
    auth: {
      getUser: async (id: string) => ({ data: { user: { id, email: `${id}@example.com`, email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }),
      admin: { generateLink: async () => ({ data: { user: { id: sam }, properties: { hashed_token: 'link-for-sam' } }, error: null }) },
    },
    from: () => ({
      select: (columns: string) => {
        const where: Array<[string, string]> = []
        const rows = async () => (await db.query(`select ${columns} from public.household_memberships where ${where.map(([column], index) => `${column} = $${index + 1}`).join(' and ')}`, where.map(([, value]) => value))).rows
        const query = {
          eq: (column: string, value: string) => { where.push([column, value]); return query },
          maybeSingle: async () => ({ data: (await rows())[0] ?? null, error: null }),
          then: (done: (result: object) => unknown, failed: (reason: unknown) => unknown) => rows().then((data) => ({ data, error: null })).then(done, failed),
        }
        return query
      },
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

it('lets a tablet signed in with a code look at everything and check off shopping, but change nothing else', async () => {
  const creator = createSharedHousehold({ householdId, getAccessToken: async () => cook })
  await creator.refresh()
  const from = creator.getSnapshot().state!
  creator.commit({
    ...from,
    household: { ...from.household, diners: [{ id: 'ava', name: 'Ava', active: true }] },
    meals: [{ id: 'soup', name: 'Lentil soup', active: true, recipeIds: ['soup-recipe'] }],
    recipes: [{ id: 'soup-recipe', title: 'Lentil soup', mealId: 'soup', ingredients: ['1 cup lentils', '2 carrots'] }],
    plans: [{ id: 'week', confirmed: true, slots: [{ id: 'monday', date: '2026-12-28', mealId: 'soup', recipeId: 'soup-recipe' }] }],
  }, from)
  await waitFor(() => expect(creator.getSnapshot().save).toBe('saved'), slow)
  const latest = async () => { await creator.refresh(); return creator.getSnapshot().state! }
  const planned = await latest()
  const code = 'ABCD2345'
  await db.query("insert into public.household_invitations(token_hash,email,role,household_id,expires_at) values (encode(sha256(convert_to($1,'utf8')),'hex'),'tablet-1@tablet.invalid','member',$2,now() + interval '10 minutes')", [code, householdId])
  localStorage.setItem('whats-for-dinner.app-state', 'this-browser-only')

  render(<SessionGate>{(household, access) => <App household={household} access={access} />}</SessionGate>)
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: 'abcd-2345' } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await screen.findByRole('navigation', { name: 'Main' }, slow)

  go('Shop')
  expect(screen.queryByRole('button', { name: /unavailable|Confirm/ })).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: '1 cup lentils' }))
  await screen.findByText('Saved for your household.', undefined, slow)
  const items = async () => (await latest()).plans[0].shopping!.items.map(({ label, availability }) => [label, availability])
  expect(await items()).toEqual([['1 cup lentils', 'available']])
  fireEvent.click(screen.getByRole('checkbox', { name: '1 cup lentils' }))
  await screen.findByText('Saved for your household.', undefined, slow)
  expect(await items()).toEqual([['1 cup lentils', 'skipped']])

  // Only looking around is left on the other screens.
  const controls = () => within(screen.getByRole('main')).queryAllByRole('button').map((button) => button.textContent)
  go('Plan'); fireEvent.click(screen.getByRole('button', { name: /^Open Lentil soup on/ }))
  expect(controls()).toEqual(['Check for updates', 'Open the full recipe'])
  go('Plan')
  expect(controls()).toEqual(['Check for updates', 'Lentil soup', 'Review shopping'])
  expect(screen.getByLabelText(/Cooking availability/)).toBeDisabled()
  go('Recipes')
  expect(controls()).toEqual(['Check for updates', 'Lentil soup'])
  fireEvent.click(screen.getByRole('button', { name: 'Lentil soup' }))
  expect(controls()).toEqual(['Check for updates', 'All recipes', 'Open in Plan'])
  go('Household')
  expect(controls()).toEqual(['Check for updates', 'Export backup'])
  expect(screen.queryAllByRole('textbox')).toEqual([])

  // The server refuses the same change from a client that offers it, and leaves the tablet connected.
  const unlocked = createSharedHousehold({ householdId, getAccessToken: async () => sam })
  await unlocked.refresh()
  const attempts: Array<(state: AppStateV4) => AppStateV4> = [
    (state) => ({ ...state, meals: state.meals.map((meal) => ({ ...meal, name: 'Candy' })) }),
    (state) => ({ ...state, household: { ...state.household, diners: [] , hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] } }),
    (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => ({ ...slot, cookingStartedAt: '2026-12-28T00:00:00.000Z' })) })) }),
    (state) => setAvailability(state, 'week', shoppingList(state, 'week').rows[1].id, 'unavailable'),
    (state) => confirmTrip(state, 'week', '2026-12-28T00:00:00.000Z'),
    // One forbidden change is enough to refuse a permitted one sent with it.
    (state) => { const checked = setAvailability(state, 'week', shoppingList(state, 'week').rows[0].id, 'available'); return { ...checked, recipes: checked.recipes.map((recipe) => ({ ...recipe, title: 'Candy' })) } },
  ]
  for (const attempt of attempts) {
    const current = unlocked.getSnapshot().state!
    expect(unlocked.commit(attempt(current), current)).toEqual({ accepted: true })
    await waitFor(() => expect(unlocked.getSnapshot().save).toBe('rejected'), slow)
    await unlocked.discardDraft()
  }
  const after = await latest()
  expect({ ...after, plans: after.plans.map(({ shopping, ...plan }) => { expect(shopping!.trips).toBeUndefined(); return plan }) }).toEqual(planned)
  expect(await items()).toEqual([['1 cup lentils', 'skipped']])

  // What a grown-up marked unavailable stays marked, because dinners depend on it.
  const mark = await latest()
  creator.commit(setAvailability(mark, 'week', shoppingList(mark, 'week').rows[1].id, 'unavailable'), mark)
  await waitFor(() => expect(creator.getSnapshot().save).toBe('saved'), slow)
  go('Shop')
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: '2 carrots' })).toBeDisabled(), slow)
  expect(screen.getByRole('checkbox', { name: '1 cup lentils' })).toBeEnabled()

  // A check made while a grown-up marked the same item is not offered again, because it would be refused.
  const both = await latest()
  creator.commit(setAvailability(both, 'week', shoppingList(both, 'week').rows[0].id, 'unavailable'), both)
  await waitFor(() => expect(creator.getSnapshot().save).toBe('saved'), slow)
  fireEvent.click(screen.getByRole('checkbox', { name: '1 cup lentils' }))
  await screen.findByText(/only a grown-up can change back/, undefined, slow)
  expect(screen.queryByRole('button', { name: /my change/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Use the household’s version' }))
  await screen.findByText('Saved for your household.', undefined, slow)

  // A repeated write is answered from its first result, and one sent for a later revision is never applied.
  const send = (body: object) => records.fetch(new Request('https://dinner.example/api/records', { method: 'POST', headers: { authorization: `Bearer ${cook}` }, body: JSON.stringify({ householdId, ...body }) }))
  await latest()
  const { revision } = creator.getSnapshot()
  const change = { expectedRevision: revision, idempotencyKey: 'again', changes: [{ kind: 'meal', id: 'stew', value: { id: 'stew', name: 'Stew', active: true } }] }
  const answers = [await send(change), await send(change), await send({ ...change, expectedRevision: revision! + 5, idempotencyKey: 'early' })]
  expect(answers.map(({ status }) => status)).toEqual([200, 200, 409])
  expect(localStorage.getItem('whats-for-dinner.app-state')).toBe('this-browser-only')
}, 90_000)

it('asks an adult who they are before the app opens, and then shows the kid that name instead of an address', async () => {
  const signIn = (id: string) => { (clients['browser-key'] as { auth: { getSession: unknown } }).auth.getSession = async () => ({ data: { session: { access_token: id, user: { id } } }, error: null }) }
  const open = () => render(<SessionGate>{(household, access) => <App household={household} access={access} />}</SessionGate>)
  signIn(cook)
  const adult = open()
  fireEvent.change(await screen.findByLabelText('Your name', undefined, slow), { target: { value: 'Pat' } })
  fireEvent.change(screen.getByLabelText('How often do you eat dinner here?'), { target: { value: 'sometimes' } })
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByRole('navigation', { name: 'Main' }, slow)
  go('Household')
  expect(screen.getByText('Not expected at dinner (1)')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Shared access' })).getByText('Pat').closest('li')).toHaveTextContent('cook@example.com')
  adult.unmount()

  signIn(sam)
  const answers: string[] = []
  const send = fetch
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => { const answer = await send(input, init); answers.push(await answer.clone().text()); return answer })
  open()
  await screen.findByRole('navigation', { name: 'Main' }, slow)
  go('Household')
  const access = within(screen.getByRole('region', { name: 'Shared access' }))
  expect(access.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['PatSet up this household', 'SamYou · Family member with a tablet code'])
  expect(access.queryByRole('button')).toBeNull()
  expect(answers.join()).toContain('"changedBy":{"name":"Pat","self":false}')
  expect(answers.join()).not.toContain('@')
}, 60_000)
