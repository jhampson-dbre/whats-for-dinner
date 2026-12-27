import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient }))

import handler from '../api/records'
import App from '../src/App'
import type { AppStateV4 } from '../src/state/schema'
import { createSharedHousehold } from '../src/state/sharedHousehold'

const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
const users = { creator: '11111111-1111-4111-8111-111111111111', member: '22222222-2222-4222-8222-222222222222' }
const casts: Record<string, string> = {
  p_household_id: 'uuid', p_user_id: 'uuid', p_revision: 'bigint', p_expected_revision: 'bigint', p_after: 'bigint', p_limit: 'integer', p_plan_ids: 'text[]',
  p_keys: 'jsonb', p_incoming: 'jsonb', p_pairs: 'jsonb', p_corrections: 'jsonb', p_changes: 'jsonb', p_refs: 'jsonb',
}
const as = (user: keyof typeof users) => ({ householdId, getAccessToken: async () => user })
const slow = { timeout: 10_000 }

/** The real screens, client store, API handler, and SQL migrations. Only Auth and PostgREST are stood in for. */
describe('shared household across the app, API, and database', () => {
  let db: PGlite
  beforeEach(async () => {
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'server-only-key')
    db = new PGlite()
    await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key)')
    for (const name of ['20260927000000_household_access.sql', '20260927000001_household_records.sql']) await db.exec(await readFile(resolve('supabase/migrations', name), 'utf8'))
    await db.query('insert into public.households(id) values ($1)', [householdId])
    for (const [role, id] of Object.entries(users)) {
      await db.query('insert into auth.users(id) values ($1)', [id])
      await db.query('insert into public.household_memberships(household_id,user_id,email,role) values ($1,$2,$3,$4)', [householdId, id, `${role}@example.com`, role])
    }
    createClient.mockReturnValue({
      auth: { getUser: async (token: keyof typeof users) => ({ data: { user: { id: users[token], email: `${token}@example.com`, email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) },
      rpc: async (name: string, args: Record<string, unknown>) => {
        const entries = Object.entries(args)
        const parameters = entries.map(([key], index) => `${key} => $${index + 1}::${casts[key] ?? 'text'}`).join(', ')
        const { rows } = await db.query<{ result: unknown }>(`select public.${name}(${parameters}) result`, entries.map(([key, value]) => casts[key] === 'jsonb' ? JSON.stringify(value) : value))
        return { data: rows[0].result, error: null }
      },
    })
    vi.stubGlobal('fetch', (input: string, init: RequestInit) => handler.fetch(new Request(new URL(input, 'https://dinner.example'), { method: init.method, headers: init.headers, body: init.body })))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  }, 60_000)
  afterEach(async () => { cleanup(); await db.close(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  const saved = () => screen.findByText('Saved for your household.', undefined, slow)
  const join = async () => { const store = createSharedHousehold(as('member')); await store.refresh(); return store }
  const edit = async (store: Awaited<ReturnType<typeof join>>, change: (state: AppStateV4) => AppStateV4) => {
    const from = store.getSnapshot().state!
    expect(store.commit(change(from), from)).toEqual({ accepted: true })
    await waitFor(() => expect(store.getSnapshot().save).not.toBe('pending'), slow)
    return store.getSnapshot().save
  }
  const library = (state: AppStateV4): AppStateV4 => ({
    ...state,
    meals: ['chili', 'soup', 'pasta'].map((id) => ({ id, name: id, active: true, recipeIds: [`${id}-recipe`], ...(id === 'chili' && { plannedLeftoverDinner: true }) })),
    recipes: ['chili', 'soup', 'pasta'].map((id) => ({ id: `${id}-recipe`, title: `${id} recipe`, mealId: id, prepMinutes: 20, ingredients: [`1 cup ${id} base`, `${id} garnish`] })),
  })

  it('plans, shops, cooks, and repairs failed leftovers, all visible to the other member', async () => {
    const member = await join()
    expect(await edit(member, library)).toBe('saved')

    render(<App household={as('creator')} />)
    await saved()
    fireEvent.change(screen.getByLabelText('Diner name'), { target: { value: 'Ava' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add diner' }))
    await saved()
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    await screen.findByText('Weekly plan confirmed.', undefined, slow)
    await member.refresh()
    const { id: planId, slots } = member.getSnapshot().state!.plans[0]
    expect(slots).toHaveLength(7)
    const leftovers = slots.find((slot) => slot.leftoverFromSlotId)!
    const source = slots.find((slot) => slot.id === leftovers.leftoverFromSlotId)!

    fireEvent.change(screen.getByLabelText('Plan for shopping'), { target: { value: planId } })
    fireEvent.click(screen.getByRole('button', { name: 'Shopping done' }))
    await screen.findByText('Shopping completion recorded.', undefined, slow)

    const row = () => screen.getAllByRole('listitem').find((item) => item.textContent?.startsWith(`${source.date}: chili`))!
    const press = (name: RegExp) => fireEvent.click([...row().querySelectorAll('button')].find((button) => name.test(button.textContent ?? ''))!)
    press(/^Start cooking/)
    await saved()
    press(/^Dinner’s ready/)
    await saved()
    press(/^Add feedback/)
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    await screen.findByText(/Expected leftovers are insufficient/, undefined, slow)
    fireEvent.click(screen.getByRole('button', { name: 'Increase recipe quantity to 2x' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm repair' }))
    await screen.findByText('Plan repair confirmed.', undefined, slow)

    await member.refresh()
    const shared = member.getSnapshot().state!
    expect(shared.plans[0].shopping?.items.length).toBeGreaterThan(0)
    expect(shared.plans[0].slots.find((slot) => slot.id === source.id)?.dinnerReadyAt).toBeTruthy()
    expect(shared.plans[0].slots.find((slot) => slot.id === leftovers.id)?.leftoverFromSlotId).toBeUndefined()
    expect(shared.plans[0].repairRevisions).toEqual([expect.objectContaining({ slotId: leftovers.id })])
    expect(shared.recipes.find((recipe) => recipe.id === 'chili-recipe')?.leftoverQuantityMultiplier).toBe(2)
    expect(shared.outcomes).toHaveLength(1)
  }, 90_000)

  it('stops the second of two simultaneous edits, then removes content once access is revoked', async () => {
    const member = await join()
    await edit(member, library)
    render(<App household={as('creator')} />)
    await saved()
    await edit(member, (state) => ({ ...state, meals: state.meals.map((meal) => meal.id === 'soup' ? { ...meal, name: 'lentil soup' } : meal) }))
    fireEvent.change(screen.getByLabelText('Meal name soup'), { target: { value: 'tomato soup' } })
    expect(await screen.findByRole('alert', undefined, slow)).toHaveTextContent('Meal: tomato soup')
    expect(screen.getByLabelText('Meal name lentil soup')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use the household’s version' }))
    await saved()

    await db.query('delete from public.household_memberships where household_id = $1 and user_id = $2', [householdId, users.member])
    await member.refresh()
    expect(member.getSnapshot()).toMatchObject({ access: 'revoked', state: undefined })
  }, 90_000)

  it('saves a new restriction for a library larger than one write', async () => {
    const member = await join()
    const meals = Array.from({ length: 140 }, (_, index) => ({ id: `meal${index}`, name: `Meal ${index}`, active: true, safetyReview: 'approved' as const }))
    for (const count of [70, 140]) expect(await edit(member, (state) => ({ ...state, meals: meals.slice(0, count) }))).toBe('saved')
    expect(await edit(member, (state) => ({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] }, meals: state.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) }))).toBe('saved')

    const other = await join()
    expect(other.getSnapshot().state?.household.hardRestrictions).toHaveLength(1)
    expect(other.getSnapshot().state?.meals.filter((meal) => meal.safetyReview !== 'unknown')).toEqual([])
  }, 90_000)
})
