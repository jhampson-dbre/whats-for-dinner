// @vitest-environment node
import { createDecipheriv } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: null as unknown, recordPages: Infinity }))
vi.mock('pg', () => ({ default: { Client: class {
  async connect() {}
  async end() {}
  async query(text: string, values: unknown[] = []) {
    // Lets a test cut paging short, as a faulty page query would.
    if (text.includes('from public.household_records') && text.includes('limit $3') && state.recordPages-- <= 0) return { rows: [], rowCount: 0 }
    const result = await (state.db as PGlite).query(text, values)
    return { rows: result.rows, rowCount: result.rows.length || (result.affectedRows ?? 0) }
  }
} } }))

const household = '11111111-1111-4111-8111-111111111111'
const creator = '22222222-2222-4222-8222-222222222222'
const total = 239
const original = process.argv
let directory: string

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', 'postgresql://postgres:postgres@localhost/postgres')
  vi.stubEnv('BACKUP_KEY_HEX', '01'.repeat(32))
  vi.stubEnv('BACKUP_OPERATOR', 'test')
  directory = await mkdtemp(join(tmpdir(), 'household-export-'))
  const db = new PGlite()
  state.db = db
  state.recordPages = Infinity
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    insert into auth.users values ('${creator}', 'creator@example.com', now());`)
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  await db.exec(`insert into public.households(id) values ('${household}');
    insert into public.household_memberships(household_id,user_id,email,role) values ('${household}','${creator}','creator@example.com','creator');
    insert into public.household_records(household_id,kind,record_id,value)
      select '${household}','meal','m' || n,jsonb_build_object('id','m' || n,'name','Meal ' || n,'active',true) from generate_series(1,${total}) n order by n;`)
}, 30_000)

afterEach(async () => {
  process.argv = original
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await (state.db as PGlite).close()
  await rm(directory, { recursive: true, force: true })
})

async function run(...args: string[]) {
  vi.resetModules()
  process.argv = ['node', 'household-backup.ts', ...args]
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await import('../scripts/household-backup.ts')
  return JSON.parse(log.mock.lastCall![0] as string)
}

async function exportedRecords(archive: string): Promise<{ seq: number; id: string }[]> {
  const files = (await readdir(archive)).filter((file) => file.startsWith('records-')).sort()
  const chunks = await Promise.all(files.map(async (file) => {
    const sealed = await readFile(join(archive, file))
    const aes = createDecipheriv('aes-256-gcm', Buffer.from('01'.repeat(32), 'hex'), sealed.subarray(0, 12))
    aes.setAuthTag(sealed.subarray(-16))
    return Buffer.concat([aes.update(sealed.subarray(12, -16)), aes.final()]).toString('utf8').trimEnd().split('\n')
  }))
  return chunks.flat().map((line) => JSON.parse(line))
}

it('exports every record in numeric order across pages, and the archive verifies', async () => {
  const archive = join(directory, 'archive')
  const exported = await run('export', household, archive)
  const source = (await (state.db as PGlite).query<{ seq: number; id: string }>('select record.seq, record.record_id id from public.household_records record order by record.seq')).rows
  expect(source).toHaveLength(total)
  expect((await exportedRecords(archive)).map(({ seq, id }) => ({ seq, id }))).toEqual(source)
  expect(exported.records).toBe(total)
  expect(await run('verify', archive, exported.digest, 'offsite://backup/one')).toMatchObject({ records: total })
}, 30_000)

it('exports and verifies the shopping list names a household saved, and refuses ones that are not whole', async () => {
  const save = (names: object[]) => (state.db as PGlite).query("insert into public.household_records(household_id,kind,record_id,value) values ($1,'settings','settings',$2) on conflict (household_id,kind,record_id) do update set value=excluded.value", [household, JSON.stringify({ diners: [], hardRestrictions: [], scheduleExceptions: [], groceryNames: names })])
  const groceryNames = [{ id: 'name1', name: 'scallion', as: 'leek', checkedFor: ['Dairy'] }]
  await save(groceryNames)
  const archive = join(directory, 'archive')
  const exported = await run('export', household, archive)
  expect(await exportedRecords(archive)).toContainEqual(expect.objectContaining({ id: 'settings', value: expect.objectContaining({ groceryNames }) }))
  expect(await run('verify', archive, exported.digest, 'offsite://backup/one')).toMatchObject({ records: total + 1 })
  await save([{ id: 'name1', name: 'scallion' }])
  await expect(run('export', household, join(directory, 'second'))).rejects.toThrow(/invalid records/i)
}, 30_000)

it('fails without leaving an archive when paging misses records', async () => {
  state.recordPages = 1
  const archive = join(directory, 'archive')
  await expect(run('export', household, archive)).rejects.toThrow(/incomplete/i)
  expect(existsSync(archive)).toBe(false)
  expect(await readdir(directory)).toEqual([])
}, 30_000)
