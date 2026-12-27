import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it, vi } from 'vitest'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient }))

import handler, { refs } from '../api/records'
import { confirmFailedLeftover } from '../src/domain/failedLeftovers'
import { appStateV4Schema, type AppStateV4 } from '../src/state/schema'

type Entry = { kind: Parameters<typeof refs>[0]['kind']; id: string; planId?: string; position?: number; value: Record<string, unknown> }

const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
const userId = '11111111-1111-4111-8111-111111111111'
const at = (day: number, hour = 18) => `2026-08-${day}T${hour}:00:00.000Z`

const entries = (state: AppStateV4): Entry[] => JSON.parse(JSON.stringify([
  ...state.meals.map((value) => ({ kind: 'meal', id: value.id, value })),
  ...state.plans.flatMap(({ slots, repairRevisions, ...plan }) => [
    { kind: 'plan', id: plan.id, value: plan },
    ...slots.map((value, position) => ({ kind: 'slot', id: value.id, planId: plan.id, position, value })),
    ...(repairRevisions ?? []).map((value, position) => ({ kind: 'repair', id: value.id, planId: plan.id, position, value })),
  ]),
  ...state.leftoverLots.map((value) => ({ kind: 'leftover-lot', id: value.id, value })),
  ...state.outcomes.map((value) => ({ kind: 'outcome', id: value.id, value })),
]))

it('lets the household keep saving its other dinners after a repair stops planned leftovers', async () => {
  const db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key)')
  for (const name of ['20260927000000_household_access.sql', '20260927000001_household_records.sql']) await db.exec(await readFile(`supabase/migrations/${name}`, 'utf8'))
  await db.query('insert into auth.users(id) values ($1)', [userId])
  await db.query('insert into public.households(id) values ($1)', [householdId])
  await db.query("insert into public.household_memberships(household_id,user_id,email,role) values ($1,$2,'cook@example.com','creator')", [householdId, userId])

  // The real API handler, with its database client pointed at the real migrations.
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-only-key')
  createClient.mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: userId, email: 'cook@example.com', email_confirmed_at: at(10) } }, error: null }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      const keys = Object.keys(args)
      const json = (key: string) => args[key] !== null && typeof args[key] === 'object' && key !== 'p_plan_ids' && key !== 'p_corrections'
      try {
        const { rows } = await db.query<{ result: unknown }>(`select public.${name}(${keys.map((key, index) => `${key} => $${index + 1}`).join(', ')}) result`, keys.map((key) => json(key) ? JSON.stringify(args[key]) : args[key]))
        return { data: rows[0].result, error: null }
      } catch (error) { return { data: null, error } }
    },
  })

  let revision = 0
  let stored: Entry[] = []
  const save = async (key: string, state: AppStateV4) => {
    expect(appStateV4Schema.safeParse(state).error).toBeUndefined()
    const all = entries(state)
    const changes = all.filter((entry) => JSON.stringify(entry) !== JSON.stringify(stored.find((item) => item.kind === entry.kind && item.id === entry.id)))
    const result = key === 'seed'
      ? (await db.query<{ result: { status: number; revision: number } }>('select public.write_household_records($1::uuid,$2::uuid,$3::bigint,$4,$5,$6::jsonb,$7::jsonb) result', [householdId, userId, revision, key, 'a'.repeat(64), JSON.stringify(changes), JSON.stringify(changes.flatMap(refs))])).rows[0].result
      : await handler.fetch(new Request('https://dinner.example/api/records', { method: 'POST', headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' }, body: JSON.stringify({ householdId, expectedRevision: revision, idempotencyKey: key, changes }) }))
        .then(async (response) => ({ status: response.status, revision: (await response.json()).revision as number }))
    if (result.status === 200) { revision = result.revision; stored = all }
    return result.status
  }

  // Tuesday's leftovers failed. Friday relies on a later batch, Saturday on leftovers that were made, and nobody
  // recorded the 14th or 15th.
  let state: AppStateV4 = {
    schemaVersion: 4, household: { diners: [], hardRestrictions: [], scheduleExceptions: [] }, recipes: [],
    meals: [{ id: 'chili', name: 'Chili', active: true, plannedLeftoverDinner: true }, { id: 'soup', name: 'Soup', active: true }, { id: 'tacos', name: 'Tacos', active: true }],
    plans: [{ id: 'plan', confirmed: true, slots: [
      { id: 'old', date: '2026-08-14', mealId: 'chili' },
      { id: 'old-next', date: '2026-08-15', mealId: 'chili', leftoverFromSlotId: 'old' },
      { id: 'sun', date: '2026-08-16', mealId: 'chili', dinnerReadyAt: at(16), feedbackDismissed: true },
      { id: 'mon', date: '2026-08-17', mealId: 'chili', dinnerReadyAt: at(17), feedbackDismissed: true },
      { id: 'tue', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'mon' },
      { id: 'thu', date: '2026-08-20', mealId: 'chili' },
      { id: 'fri', date: '2026-08-21', mealId: 'chili', leftoverFromSlotId: 'thu' },
      { id: 'sat', date: '2026-08-22', mealId: 'chili', leftoverFromSlotId: 'sun' },
    ] }],
    leftoverLots: [{ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'sun', sourceMealId: 'chili', dinnerCoverage: 'one', active: true }],
    outcomes: [{ id: 'sun-outcome', planId: 'plan', planSlotId: 'sun', mealId: 'chili', leftoverCoverage: 'one' }, { id: 'mon-outcome', planId: 'plan', planSlotId: 'mon', mealId: 'chili', leftoverCoverage: 'none' }],
  }
  expect(await save('seed', state)).toBe(200)

  let id = 0
  state = confirmFailedLeftover(state, { planId: 'plan', dependentSlotId: 'tue' }, { replacement: { kind: 'meal', mealId: 'tacos' }, future: 'stop', others: { fri: { kind: 'meal', mealId: 'soup' }, 'old-next': { kind: 'takeout' } } }, { now: at(18, 10), newId: () => `repair-${id++}` })
  expect(await save('repair', state)).toBe(200)

  for (const [slotId, change] of [['thu', { cookingStartedAt: at(20, 17) }], ['fri', { cookingStartedAt: at(21, 17) }], ['sat', { dinnerReadyAt: at(22) }], ['old', { cookingStartedAt: at(14, 17) }]] as const) {
    state = { ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === slotId ? { ...slot, ...change } : slot) })) }
    expect([slotId, await save(`write-${slotId}`, state)]).toEqual([slotId, 200])
  }
}, 60_000)
