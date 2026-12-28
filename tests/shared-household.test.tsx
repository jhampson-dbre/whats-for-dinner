import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { strToU8, zipSync } from 'fflate'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient }))

import handler from '../api/records'
import App from '../src/App'
import { confirmTrip, setAvailability, shoppingHistory, shoppingList } from '../src/domain/shoppingList'
import { addMeal as addMealTo } from '../src/domain/upkeep'
import type { AppStateV4 } from '../src/state/schema'
import { createSharedHousehold } from '../src/state/sharedHousehold'
import { addDiner, addMeal, editRecipe, fillRecipe, changeDinner, dinnerChoice, go, openDinner, pickDinner, saveDinner } from '../src/test/screens'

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
    for (const name of ['20260927000000_household_access.sql', '20260927000001_household_records.sql', '20260927000002_household_backup.sql', '20261227000000_tablet_codes.sql', '20261227000001_shopping_trips.sql']) await db.exec(await readFile(resolve('supabase/migrations', name), 'utf8'))
    await db.query('insert into public.households(id) values ($1)', [householdId])
    for (const [role, id] of Object.entries(users)) {
      await db.query('insert into auth.users(id) values ($1)', [id])
      await db.query('insert into public.household_memberships(household_id,user_id,email,role) values ($1,$2,$3,$4)', [householdId, id, `${role}@example.com`, role])
    }
    createClient.mockReturnValue({
      auth: { getUser: async (token: keyof typeof users) => ({ data: { user: { id: users[token], email: `${token}@example.com`, email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) },
      from: () => { const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { member_name: null }, error: null }) }; return query },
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
  const press = async (slotId: string, name: RegExp) => { openDinner(slotId); fireEvent.click(screen.getByRole('button', { name })); await saved() }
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
    addDiner('Ava')
    await saved()
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    await screen.findByText('Weekly plan confirmed.', undefined, slow)
    await member.refresh()
    const { slots } = member.getSnapshot().state!.plans[0]
    expect(slots).toHaveLength(7)
    const leftovers = slots.find((slot) => slot.leftoverFromSlotId)!
    const source = slots.find((slot) => slot.id === leftovers.leftoverFromSlotId)!

    go('Shop')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    await screen.findByText(/^Trip 1 is recorded\./, undefined, slow)

    await press(source.id, /^Start cooking/)
    await press(source.id, /^Dinner’s ready/)
    await press(source.id, /^Add feedback/)
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'none' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    await screen.findByText(/A later dinner needs a replacement/, undefined, slow)
    fireEvent.change(screen.getByLabelText(/^New dinner for/), { target: { value: 'meal:soup' } })
    fireEvent.click(screen.getByLabelText(/^Cook 2x the recipe/))
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    await screen.findByText('Both choices saved. The dinner is replaced.', undefined, slow)

    await member.refresh()
    const shared = member.getSnapshot().state!
    expect(shared.plans[0].shopping?.items.length).toBeGreaterThan(0)
    expect(shared.plans[0].slots.find((slot) => slot.id === source.id)?.dinnerReadyAt).toBeTruthy()
    expect(shared.plans[0].slots.find((slot) => slot.id === leftovers.id)?.leftoverFromSlotId).toBeUndefined()
    expect(shared.plans[0].repairRevisions).toEqual([expect.objectContaining({ slotId: leftovers.id })])
    expect(shared.recipes.find((recipe) => recipe.id === 'chili-recipe')?.leftoverQuantityMultiplier).toBe(2)
    expect(shared.outcomes).toHaveLength(1)
  }, 90_000)

  const week = (state: AppStateV4): AppStateV4 => ({
    ...library(state),
    household: { ...state.household, diners: [{ id: 'ava', name: 'Ava', active: true }] },
    plans: [{ id: 'plan', confirmed: true, slots: [{ id: 'one', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe' }, { id: 'two', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'one' }, { id: 'three', date: '2026-08-19', mealId: 'soup', recipeId: 'soup-recipe' }, { id: 'four', date: '2026-08-20', mealId: 'pasta', recipeId: 'pasta-recipe' }] }],
  })

  it('stops planned leftovers and replaces every dinner that relied on them, which all stay cookable', async () => {
    const member = await join()
    const ready = (day: number) => ({ cookingStartedAt: `2026-08-${day}T17:00:00.000Z`, dinnerReadyAt: `2026-08-${day}T18:00:00.000Z`, feedbackDismissed: true })
    expect(await edit(member, (state) => ({
      ...week(state),
      plans: [{ id: 'plan', confirmed: true, slots: [
        { id: 'old', date: '2026-08-14', mealId: 'chili', recipeId: 'chili-recipe' },
        { id: 'old-next', date: '2026-08-15', mealId: 'chili', leftoverFromSlotId: 'old' },
        { id: 'sun', date: '2026-08-16', mealId: 'chili', recipeId: 'chili-recipe', ...ready(16) },
        { id: 'mon', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe', ...ready(17) },
        { id: 'tue', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'mon' },
        { id: 'thu', date: '2026-08-20', mealId: 'chili', recipeId: 'chili-recipe' },
        { id: 'fri', date: '2026-08-21', mealId: 'chili', leftoverFromSlotId: 'thu' },
        { id: 'sat', date: '2026-08-22', mealId: 'chili', leftoverFromSlotId: 'sun' },
      ] }],
      leftoverLots: [{ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'sun', sourceMealId: 'chili', dinnerCoverage: 'one', active: true }],
      outcomes: [{ id: 'sun-outcome', planId: 'plan', planSlotId: 'sun', mealId: 'chili', recipeId: 'chili-recipe', leftoverCoverage: 'one' }, { id: 'mon-outcome', planId: 'plan', planSlotId: 'mon', mealId: 'chili', recipeId: 'chili-recipe', leftoverCoverage: 'none' }],
    }))).toBe('saved')
    render(<App household={as('creator')} />)
    await saved()
    go('Plan')
    fireEvent.click(screen.getByLabelText('Stop planning leftovers from it'))
    fireEvent.change(screen.getByLabelText('New dinner for Tuesday'), { target: { value: 'meal:soup' } })
    fireEvent.change(screen.getByLabelText(/Friday, August 21\? It wasn’t recorded/), { target: { value: 'meal:pasta' } })
    expect(screen.getByText('Saturday, August 22: keeps its confirmed chili leftovers')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save all choices' }))
    await screen.findByText('All choices saved. The dinners are replaced.', undefined, slow)

    await press('old', /^Start cooking/)
    await press('thu', /^Start cooking/)
    await press('fri', /^Start cooking/)
    await press('sat', /^Dinner’s ready/)
    await member.refresh()
    const shared = member.getSnapshot().state!
    const slot = (id: string) => shared.plans[0].slots.find((item) => item.id === id)!
    expect(shared.meals.find((meal) => meal.id === 'chili')?.plannedLeftoverDinner).toBeUndefined()
    expect(slot('tue').mealId).toBe('soup')
    expect(slot('old-next').mealId).toBeUndefined()
    expect(slot('thu').cookingStartedAt).toBeTruthy()
    expect(slot('fri')).toMatchObject({ mealId: 'pasta', cookingStartedAt: expect.any(String) })
    expect(slot('sat')).toMatchObject({ leftoverLotIds: ['lot'], dinnerReadyAt: expect.any(String) })
    expect(shared.plans[0].repairRevisions?.map((revision) => [revision.slotId, revision.reason])).toEqual([['tue', 'Next batch of chili-recipe: 1x'], ['old-next', undefined], ['fri', undefined], ['sat', 'Kept its confirmed leftovers']])
  }, 90_000)

  it('serves confirmed leftovers in place of a planned dinner, and only once', async () => {
    const member = await join()
    expect(await edit(member, week)).toBe('saved')
    render(<App household={as('creator')} />)
    await saved()
    await press('one', /^Start cooking/)
    await press('one', /^Dinner’s ready/)
    await press('one', /^Add feedback/)
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'more-than-one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    await screen.findByText('Dinner feedback recorded.', undefined, slow)

    changeDinner('three')
    pickDinner(/^chili from /)
    saveDinner()
    await screen.findByText('Dinner changed.', undefined, slow)
    changeDinner('four')
    expect(dinnerChoice(/^chili from /)).toBeNull()
    await press('three', /^Dinner’s ready/)

    changeDinner('four')
    await member.refresh()
    const slot = member.getSnapshot().state!.plans[0].slots[2]
    expect(slot).toMatchObject({ mealId: 'chili', leftoverLotIds: [expect.any(String)], dinnerReadyAt: expect.any(String) })
  }, 90_000)

  it('releases confirmed leftovers when their dinner changes again', async () => {
    const member = await join()
    // Nothing else is planned from the same batch.
    await edit(member, (state) => { const next = week(state); return { ...next, plans: next.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'two' ? { id: 'two', date: slot.date, mealId: 'pasta', recipeId: 'pasta-recipe' } : slot) })) } })
    expect(await edit(member, (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'one' ? { ...slot, cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z', feedbackDismissed: true } : slot) })), leftoverLots: [{ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'one', sourceMealId: 'chili', dinnerCoverage: 'one', active: true }] }))).toBe('saved')
    render(<App household={as('creator')} />)
    await saved()
    const repair = async (choice: string | RegExp) => {
      changeDinner('three')
      pickDinner(choice)
      saveDinner()
      await screen.findByText('Dinner changed.', undefined, slow)
    }
    await repair(/^chili from /)
    await repair('Takeout')
    await repair(/^chili from /)
    await member.refresh()
    expect(member.getSnapshot().state!.plans[0].slots[2].leftoverLotIds).toEqual(['lot'])
  }, 90_000)

  it('keeps a planned leftover dinner cookable by refusing to unmark its meal first', async () => {
    const member = await join()
    await edit(member, week)
    render(<App household={as('creator')} />)
    await saved()
    editRecipe('chili', { 'Makes one extra dinner to plan as leftovers': false })
    expect(await screen.findByRole('alert')).toHaveTextContent(/still covers a planned leftover dinner/)
    expect(screen.getByLabelText('Makes one extra dinner to plan as leftovers')).not.toBeChecked()
    await press('one', /^Start cooking/)
    await member.refresh()
    expect(member.getSnapshot().state!.plans[0].slots[0].cookingStartedAt).toBeTruthy()
  }, 90_000)

  it('removes a diner who is on record, moves a recipe, and keeps two people’s edits of one recipe', async () => {
    const member = await join()
    expect(await edit(member, (state) => ({
      ...week(state),
      household: { ...state.household, diners: [{ id: 'ava', name: 'Ava', active: true }, { id: 'ben', name: 'Ben', active: true }, { id: 'cal', name: 'Cal', active: true }], hardRestrictions: [{ id: 'nuts', label: 'Nuts', dinerId: 'ava' }] },
      meals: week(state).meals.map((meal) => ({ ...meal, safetyReview: 'approved' as const })),
      plans: week(state).plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot, index) => index ? slot : { ...slot, expectedDinerIds: ['ava'] }) })),
    }))).toBe('saved')
    render(<App household={as('creator')} />)
    await saved()
    const latest = async () => { await saved(); await member.refresh(); return member.getSnapshot().state! }

    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ava from dinners' }))
    await saved()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Cal from dinners' }))
    expect((await latest()).household).toMatchObject({ diners: [{ id: 'ava', active: false }, { id: 'ben', active: true }], hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] })
    expect((await latest()).household.hardRestrictions[0]).not.toHaveProperty('dinerId')
    fireEvent.click(screen.getByRole('button', { name: 'Remove restriction Nuts' }))
    expect((await latest()).household.hardRestrictions).toEqual([])

    fillRecipe('pasta', { 'Method, one step per line': 'Boil\nServe' })
    await edit(member, (state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'pasta-recipe' ? { ...recipe, prepMinutes: 12 } : recipe) }))
    fireEvent(window, new Event('focus'))
    await screen.findByText(/Your household changed/, undefined, slow)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect((await latest()).recipes.find((recipe) => recipe.id === 'pasta-recipe')).toMatchObject({ prepMinutes: 12, instructions: ['Boil', 'Serve'] })

    fireEvent.click(screen.getByRole('button', { name: 'Remove from this meal' }))
    const after = await latest()
    expect(after.recipes.find((recipe) => recipe.id === 'pasta-recipe')).not.toHaveProperty('mealId')
    expect(after.meals.find((meal) => meal.id === 'pasta')).not.toHaveProperty('recipeIds')
  }, 90_000)

  it('stops the second of two simultaneous edits, then removes content once access is revoked', async () => {
    const member = await join()
    await edit(member, library)
    render(<App household={as('creator')} />)
    await saved()
    await edit(member, (state) => ({ ...state, meals: state.meals.map((meal) => meal.id === 'soup' ? { ...meal, name: 'lentil soup' } : meal) }))
    addMeal('curry')
    expect(await screen.findByRole('alert', undefined, slow)).toHaveTextContent('Member@example.com changed your household first')
    expect(screen.getByRole('alert')).toHaveTextContent('New meal')
    expect(screen.getByRole('alert')).toHaveTextContent('Your change, not savedcurry')
    expect(screen.getByRole('button', { name: 'lentil soup' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save my change too' }))
    await saved()
    await member.refresh()
    expect(member.getSnapshot().state!.meals.map((meal) => meal.name).sort()).toEqual(['chili', 'curry', 'lentil soup', 'pasta'])

    // A recipe form looks for changes first, so an unrelated one does not stop it and the same field does.
    fillRecipe('lentil soup', { 'Meal name': 'tomato soup' })
    await edit(member, (state) => ({ ...state, meals: state.meals.map((meal) => meal.id === 'soup' ? { ...meal, name: 'bean soup' } : meal) }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/Someone else changed the meal name while you were editing/, undefined, slow)).toBeInTheDocument()
    expect(screen.getByLabelText('Meal name')).toHaveValue('tomato soup')

    await db.query('delete from public.household_memberships where household_id = $1 and user_id = $2', [householdId, users.member])
    await member.refresh()
    expect(member.getSnapshot()).toMatchObject({ access: 'revoked', state: undefined })
  }, 90_000)

  it('keeps shopping open across trips for everyone, including a list confirmed the older way', async () => {
    const member = await join()
    await edit(member, week)
    const row = (state: AppStateV4, label: string) => shoppingList(state, 'plan').rows.find((item) => item.label === label)!
    const mark = (label: string, availability: 'available' | 'skipped' | 'unavailable') => (state: AppStateV4) => setAvailability(state, 'plan', row(state, label).id, availability)
    expect(await edit(member, mark('1 cup soup base', 'available'))).toBe('saved')
    expect(await edit(member, (state) => confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z'))).toBe('saved')
    expect(await edit(member, mark('soup garnish', 'unavailable'))).toBe('saved')
    expect(await edit(member, (state) => confirmTrip(state, 'plan', '2026-08-18T10:00:00.000Z'))).toBe('saved')
    const state = (await join()).getSnapshot().state!
    expect(shoppingHistory(state, 'plan').map((trip) => trip.rows.filter((item) => item.status !== 'open').map((item) => [item.label, item.status]))).toEqual([
      [['1 cup soup base', 'checked']], [['1 cup soup base', 'checked'], ['soup garnish', 'unavailable']],
    ])

    const older = { confirmedAt: '2026-08-16T10:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'old_0', label: '1 cup chili base', sourceLines: ['1 cup chili base'], sourceSlotIds: ['old-one'], mealIds: ['chili'], perishable: false, availability: 'available' as const }] }
    expect(await edit(member, (current) => ({ ...current, plans: [...current.plans, { id: 'older', confirmed: true, slots: [{ id: 'old-one', date: '2026-08-10', mealId: 'chili', recipeId: 'chili-recipe' }], shopping: older }] }))).toBe('saved')
    expect(await edit(member, (current) => setAvailability(current, 'older', shoppingList(current, 'older').rows[0].id, 'skipped'))).toBe('saved')
    const [first] = shoppingHistory((await join()).getSnapshot().state!, 'older')
    expect(first).toMatchObject({ confirmedAt: older.confirmedAt, rows: [{ label: '1 cup chili base', status: 'checked' }] })
  }, 90_000)

  it('lets two people shop from one list, and asks only when they mark the same thing differently', async () => {
    const member = await join()
    await edit(member, week)
    render(<App household={as('creator')} />)
    await saved()
    go('Shop')
    const mark = (label: string, availability: 'available' | 'unavailable') => (state: AppStateV4) => setAvailability(state, 'plan', shoppingList(state, 'plan').rows.find((item) => item.label === label)!.id, availability)
    // Each check starts from a version that the other has already moved on from.
    for (const [theirs, mine] of [['1 cup chili base', 'chili garnish'], ['1 cup soup base', 'soup garnish']]) {
      await member.refresh()
      expect(await edit(member, mark(theirs, 'available'))).toBe('saved')
      fireEvent.click(screen.getByLabelText(mine))
      await saved()
      await waitFor(() => { expect(screen.getByLabelText(theirs)).toBeChecked(); expect(screen.getByLabelText(mine)).toBeChecked() }, slow)
    }
    expect(await edit(member, mark('1 cup pasta base', 'available'))).toBe('saved')
    await member.refresh()
    expect(shoppingList(member.getSnapshot().state!, 'plan').rows.filter((item) => item.status === 'checked')).toHaveLength(5)

    await edit(member, mark('pasta garnish', 'unavailable'))
    fireEvent.click(screen.getByLabelText('pasta garnish'))
    const alert = await screen.findByRole('alert', undefined, slow)
    expect(alert).toHaveTextContent('Member@example.com changed your household first')
    expect(alert).toHaveTextContent('Your change, not saved')
  }, 90_000)

  it('returns a repair’s reason exactly as it was saved', async () => {
    const member = await join()
    await edit(member, week)
    const reason = ' Doubled the batch:  2x “chili” — café (kept)  '
    expect(await edit(member, (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, repairRevisions: [{ id: 'fix', createdAt: '2026-08-17T00:00:00.000Z', slotId: 'three', kind: 'recovery', reason }] })) }))).toBe('saved')
    expect((await join()).getSnapshot().state!.plans[0].repairRevisions![0].reason).toBe(reason)
  }, 90_000)

  it.each(['Use the household’s version', 'Save my change too'])('imports, then checks, 240 dinners for everyone, when someone else saves in between and the answer is “%s”', async (answer) => {
    const recipe = (index: number) => `<div class="recipe-details"><meta content="rk-${index}" itemprop="recipeId"><h2 itemprop="name">Dinner ${index}</h2><span itemprop="recipeCourse">${index < 240 ? 'Main Dish' : 'Dessert'}</span><div itemprop="recipeIngredients"><p>${index} onions</p></div><div itemprop="recipeDirections"><p>${'Stir. '.repeat(300)}</p></div></div>`
    const zip = zipSync({ 'recipes.html': strToU8(`<html><body>${Array.from({ length: 250 }, (_, index) => recipe(index)).join('')}</body></html>`) })
    const member = await join()
    expect(await edit(member, (state) => ({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] } }))).toBe('saved')
    render(<App household={as('creator')} />)
    await saved()
    go('Recipes')
    fireEvent.change(screen.getByLabelText('Recipe Keeper ZIP'), { target: { files: [{ size: zip.length, arrayBuffer: () => Promise.resolve(zip.buffer) }] } })
    const send = fetch
    let writes = 0
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      if (init.method === 'POST' && ++writes === 3) {
        vi.stubGlobal('fetch', send)
        await member.refresh()
        expect(await edit(member, (state) => addMealTo(state, 'theirs', 'Theirs'))).toBe('saved')
      }
      return send(input, init)
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Add 240 recipes as meals' }, slow))
    fireEvent.click(await screen.findByRole('button', { name: answer }, { timeout: 30_000 }))
    if (answer === 'Save my change too') await screen.findByText(/^All 240 recipes are saved\. 240 meals wait/, undefined, { timeout: 30_000 })
    else {
      await screen.findByText('Saved so far: 100 of 240 recipes. The rest are not saved.', undefined, slow)
      fireEvent.click(screen.getByRole('button', { name: 'Add 140 recipes as meals' }))
      await screen.findByText(/^All 140 recipes are saved\. 140 meals wait/, undefined, { timeout: 30_000 })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Check them together' }))
    fireEvent.click(screen.getByLabelText(/^I have looked over every ticked meal/))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 240 meals' }))
    await screen.findByText('Compatibility confirmed for 240 meals.', undefined, { timeout: 30_000 })
    // Theirs has no recipe, so the app cannot sort it.
    fireEvent.click(await screen.findByRole('button', { name: 'Tick all 1' }))
    fireEvent.click(screen.getByLabelText(/^I have checked every ticked meal/))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm 1 meal' }))
    await screen.findByText('Compatibility confirmed for 1 meal.', undefined, { timeout: 30_000 })
    await saved()

    await member.refresh()
    const shared = member.getSnapshot().state!
    expect(shared.recipes).toHaveLength(240)
    expect(new Set(shared.recipes.map((item) => item.externalId)).size).toBe(240)
    expect(shared.meals).toHaveLength(241)
    expect(shared.meals.every((meal) => meal.safetyReview === 'approved')).toBe(true)
  }, 120_000)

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
