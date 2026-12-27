// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const household = '31a95af5-89dc-4858-9546-5c039852f63a'
const cook = '11111111-1111-4111-8111-111111111111'
const child = '22222222-2222-4222-8222-222222222222'
type Result = { status: number; revision?: number; records?: Array<Record<string, unknown>>; totals?: Array<{ unavailable: boolean }> }

describe('repeated shopping trips in PostgreSQL', () => {
  let db: PGlite
  let revision: number
  beforeEach(async () => {
    db = new PGlite()
    revision = 0
    await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz)')
    for (const file of (await readdir(resolve('supabase/migrations'))).sort()) await db.exec(await readFile(resolve('supabase/migrations', file), 'utf8'))
    await db.query('insert into auth.users(id) values ($1), ($2)', [cook, child])
    await db.query('insert into public.households(id) values ($1)', [household])
    await db.query(`insert into public.household_memberships(household_id,user_id,email,role,member_name) values
      ($1,$2,'cook@example.com','creator',null), ($1,$3,'tablet-1@tablet.invalid','member','Robin')`, [household, cook, child])
  }, 60_000)
  afterEach(() => db.close())

  const call = async (sql: string, values: unknown[]) => (await db.query<{ result: Result }>(`select ${sql} result`, values)).rows[0].result
  const write = async (changes: unknown[], user = cook) => {
    const result = await call('public.write_household_records($1::uuid,$2::uuid,$3::bigint,$4,$5,$6::jsonb,$7::jsonb)',
      [household, user, revision, crypto.randomUUID(), 'a'.repeat(64), JSON.stringify(changes), '[]'])
    if (result.revision) revision = result.revision
    return result.status
  }
  const plan = (shopping: object = { partial: false, skippedIncompleteMealIds: [] }) => ({ kind: 'plan', id: 'p1', value: { id: 'p1', confirmed: true, shopping } })
  const item = (availability: string, extra: object = {}) => ({ kind: 'shopping-item', id: 'milk', planId: 'p1', position: 0, value: { id: 'milk', label: '1 cup milk', sourceLines: ['1 cup milk'], mealIds: [], perishable: false, availability, ...extra } })
  const trip = (id: string, position: number, lists: object = {}) => ({ kind: 'shopping-trip', id, planId: 'p1', position, value: { id, confirmedAt: '2026-12-27T18:00:00Z', incompleteMealIds: [], checkedItemIds: [], unavailableItemIds: [], uncheckedItemIds: ['milk'], ...lists } })
  const milkUnavailable = async (changes: unknown[] = []) => (await call('public.read_household_effort($1::uuid,$2::uuid,$3::bigint,$4::jsonb,$5::jsonb,$6::jsonb)',
    [household, cook, revision, JSON.stringify([{ planId: 'p1', mealId: 'm1', ingredientLines: ['cup:milk'] }]), '[]', JSON.stringify(changes)])).totals![0].unavailable

  it('keeps the list open after a confirmation and keeps every confirmation as it was', async () => {
    expect(await write([plan(), item('skipped')])).toBe(200)
    expect(await write([trip('t1', 0)])).toBe(200)
    expect(await write([item('available', { perishable: true })])).toBe(200)
    expect(await write([trip('t2', 1, { checkedItemIds: ['milk'], uncheckedItemIds: [] })])).toBe(200)
    expect(await write([trip('t1', 0, { checkedItemIds: ['milk'] })])).toBe(409)
    expect(await write([item('available', { label: '2 cups milk' })])).toBe(409)
    expect(await write([item('available', { sourceLines: ['2 cups milk'] })])).toBe(409)
    expect(await write([plan({ confirmedAt: '2026-12-27T18:00:00Z', partial: false, skippedIncompleteMealIds: [] })])).toBe(409)
  })

  it('stops blocking an ingredient once it is no longer marked unavailable', async () => {
    await write([plan(), item('unavailable')])
    expect(await milkUnavailable()).toBe(true)
    expect(await milkUnavailable([item('skipped')])).toBe(false)
    expect(await write([item('skipped')])).toBe(200)
    expect(await milkUnavailable()).toBe(false)
  })

  it('changes a list confirmed the older way only once that confirmation is kept', async () => {
    expect(await write([plan({ confirmedAt: '2026-12-26T18:00:00Z', partial: false, skippedIncompleteMealIds: [] }), item('available')])).toBe(200)
    expect(await write([item('skipped')])).toBe(409)
    expect(await write([item('skipped'), trip('t1', 0, { checkedItemIds: ['milk'], uncheckedItemIds: [] })])).toBe(200)
    expect(await write([item('available')])).toBe(200)
  })

  it('says who last changed each record, and leaves out people who were removed', async () => {
    await write([plan(), item('skipped')])
    await write([item('available')], child)
    const items = async () => (await call('public.read_household_records($1::uuid,$2::uuid,$3)', [household, cook, 'shopping-item'])).records!
    expect((await items())[0].changedBy).toEqual({ name: 'Robin', self: false })
    const plans = (await call('public.read_household_records($1::uuid,$2::uuid,$3)', [household, cook, 'plan'])).records!
    expect(plans[0].changedBy).toEqual({ name: 'cook@example.com', self: true })
    await db.query('delete from public.household_memberships where user_id = $1', [child])
    expect((await items())[0].changedBy).toBeNull()
  })

  it('lets a backup restore hold shopping trips', async () => {
    await db.query("insert into public.household_restore_stages (household_id,archive_digest,source_household_id,source_revision) values ($1,$2,$1,1)", [household, 'a'.repeat(64)])
    const stage = (planId: string | null, id: string, seq: number) => db.query("insert into public.household_restore_records(household_id,source_seq,kind,record_id,plan_id,position,value) values ($1,$2,'shopping-trip',$3,$4,$5,'{}')", [household, seq, id, planId, planId && 0])
    await stage('p1', 't1', 1)
    await expect(stage(null, 't2', 2)).rejects.toThrow(/check constraint/)
  })
})
