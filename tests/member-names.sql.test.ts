// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const household = '31a95af5-89dc-4858-9546-5c039852f63a'
const [cook, guest, robin, sam, stranger] = ['1', '2', '3', '4', '5'].map((digit) => `${digit.repeat(8)}-1111-4111-8111-111111111111`)
type Member = { user_id: string; email: string | null; name: string; diner_id: string | null; display_name: string | null }

describe('the names of people who sign in, in PostgreSQL', () => {
  let db: PGlite
  beforeEach(async () => {
    db = new PGlite()
    await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz)')
    for (const file of (await readdir(resolve('supabase/migrations'))).sort()) await db.exec(await readFile(resolve('supabase/migrations', file), 'utf8'))
    await db.query('insert into auth.users(id) select unnest($1::uuid[])', [[cook, guest, robin, sam, stranger]])
    await db.query('insert into public.households(id) values ($1)', [household])
    await db.query(`insert into public.household_memberships(household_id,user_id,email,role,member_name,joined_at) values
      ($1,$2,'cook@example.com','creator',null,'2026-01-01'), ($1,$3,'guest@example.com','member',null,'2026-01-02'),
      ($1,$4,'tablet-1@tablet.invalid','member','Robin','2026-01-03'), ($1,$5,'tablet-2@tablet.invalid','member','Sam','2026-01-04')`, [household, cook, guest, robin, sam])
    await diners(['ava', 'Ava'], ['bo', 'Bo'], ['pat', 'Pat'], ['robin', 'ROBIN'])
  }, 60_000)
  afterEach(() => db.close())

  const diners = (...list: [string, string][]) => db.query(`insert into public.household_records(household_id,kind,record_id,value) values ($1,'settings','settings',$2)
    on conflict (household_id,kind,record_id) do update set value = excluded.value`, [household, { diners: list.map(([id, name]) => ({ id, name, active: true })), hardRestrictions: [], scheduleExceptions: [] }])
  const name = async (actor: string, user: string, dinerId: string | null) =>
    (await db.query<{ status: number }>('select public.name_household_member($1,$2,$3,$4) status', [household, actor, user, dinerId])).rows[0].status
  const members = async (viewer: string) => (await db.query<{ members: Member[] | null }>('select public.list_household_members($1,$2) members', [household, viewer])).rows[0].members
  const names = async (viewer: string) => (await members(viewer))!.map((member) => member.name)
  const lastChangeBy = async (author: string, viewer: string) => {
    await db.query("insert into public.household_records(household_id,kind,record_id,value,changed_by) values ($1,'meal','m','{}',$2) on conflict (household_id,kind,record_id) do update set changed_by = excluded.changed_by", [household, author])
    return (await db.query<{ page: { records: { changedBy: object }[] } }>("select public.read_household_records($1,$2,'meal') page", [household, viewer])).rows[0].page.records[0].changedBy
  }

  it('shows a linked diner’s current name, and keeps a name when that diner is gone', async () => {
    expect(await name(cook, cook, 'ava')).toBe(200)
    expect(await name(cook, robin, 'bo')).toBe(200)
    expect(await names(cook)).toEqual(['Ava', 'guest@example.com', 'Bo', 'Sam'])
    await diners(['ava', 'Avery'], ['bo', 'Bo'])
    expect((await names(robin))[0]).toBe('Avery')
    await diners()
    expect((await names(robin)).slice(0, 1)).toEqual(['Ava'])
    expect((await names(robin))[2]).toBe('Robin')
  })

  it('says which person made a change, between any two people', async () => {
    await name(cook, cook, 'ava')
    await name(guest, guest, 'pat')
    expect(await lastChangeBy(cook, robin)).toEqual({ name: 'Ava', self: false }) // An adult and a kid.
    expect(await lastChangeBy(robin, cook)).toEqual({ name: 'Robin', self: false })
    expect(await lastChangeBy(robin, sam)).toEqual({ name: 'Robin', self: false }) // Two kids.
    expect(await lastChangeBy(cook, guest)).toEqual({ name: 'Ava', self: false }) // Two adults.
    expect(await lastChangeBy(guest, cook)).toEqual({ name: 'Pat', self: false })
    expect(await lastChangeBy(cook, cook)).toEqual({ name: 'Ava', self: true })
  })

  it('never sends an address to someone who joined with a tablet code', async () => {
    expect((await members(robin))!.every((member) => member.email === null)).toBe(true)
    expect(JSON.stringify(await members(robin))).not.toContain('@')
    expect(await names(robin)).toEqual(['the person who set up this household', 'an adult who hasn’t added their name yet', 'Robin', 'Sam'])
    expect(JSON.stringify([await lastChangeBy(cook, robin), await lastChangeBy(guest, robin)])).not.toContain('@')
    expect((await members(guest))![0].email).toBe('cook@example.com')
    expect(await members(stranger)).toBeNull()
  })

  it('lets the creator name anyone, an invited adult only themselves, and a tablet member nobody', async () => {
    expect(await name(cook, guest, 'ava')).toBe(200)
    expect(await name(guest, guest, 'pat')).toBe(200)
    expect((await members(cook))![1]).toMatchObject({ diner_id: 'pat', display_name: 'Pat', name: 'Pat' })
    for (const [actor, target] of [[guest, cook], [guest, robin], [robin, robin], [robin, cook], [stranger, stranger]]) expect(await name(actor, target, 'bo')).toBe(403)
    expect(await name(cook, stranger, 'bo')).toBe(404)
    expect(await name(cook, cook, 'nobody')).toBe(404)
    expect(await name(cook, cook, null)).toBe(400) // An adult is always somebody.
  })

  it('keeps names apart', async () => {
    expect(await name(cook, cook, 'ava')).toBe(200)
    expect(await name(cook, robin, 'ava')).toBe(409)
    for (const dinerId of ['ava', 'robin']) expect(await name(guest, guest, dinerId)).toBe(409)
    expect(await name(cook, cook, 'ava')).toBe(200)
    expect(await name(cook, robin, 'bo')).toBe(200)
    expect(await name(cook, robin, null)).toBe(200)
    expect(await names(cook)).toEqual(['Ava', 'guest@example.com', 'Robin', 'Sam'])
  })

  it('numbers names that come to match later, and adults who have not answered', async () => {
    await name(cook, cook, 'ava')
    await diners(['ava', 'sam'], ['bo', 'Bo'])
    expect(await names(robin)).toEqual(['sam', 'an adult who hasn’t added their name yet', 'Robin', 'Sam (2)'])
    expect(await lastChangeBy(sam, cook)).toEqual({ name: 'Sam (2)', self: false })
    await db.query('update public.household_memberships set member_name = null where user_id = $1', [sam])
    expect((await names(robin)).slice(1)).toEqual(['an adult who hasn’t added their name yet', 'Robin', 'an adult who hasn’t added their name yet (2)'])
  })

  it('keeps the new functions from browser roles', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`)
      await expect(name(cook, cook, 'ava')).rejects.toThrow(/permission denied/)
      await expect(db.query('select * from public.household_member_names($1,$2)', [household, cook])).rejects.toThrow(/permission denied/)
      await expect(db.query("select public.household_diner_name($1,'ava')", [household])).rejects.toThrow(/permission denied/)
      await db.exec('reset role')
    }
    await db.exec('set role service_role')
    expect(await name(cook, cook, 'ava')).toBe(200)
    await db.exec('reset role')
  })
})
