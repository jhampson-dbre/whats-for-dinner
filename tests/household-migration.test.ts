// @vitest-environment node
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const creator = '11111111-1111-4111-8111-111111111111'
const member = '22222222-2222-4222-8222-222222222222'
const tablet = '33333333-3333-4333-8333-333333333333'

it('enforces the household invitation migration in PostgreSQL', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
      insert into auth.users (id) values ('${creator}'), ('${member}'), ('${tablet}');
    `)
    for (const file of (await readdir(new URL('../supabase/migrations', import.meta.url))).sort()) await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))

    await db.query('insert into public.household_invitations (token_hash,email,role,expires_at) values ($1,$2,$3,now() + interval \'1 hour\')', [hash('creator'), 'creator@example.com', 'creator'])
    const accept = (token: string, userId: string, email: string) => db.query<{ accept_household_invitation: string }>(
      'select public.accept_household_invitation($1,$2,$3)', [hash(token), userId, email],
    )
    await expect(accept('creator', creator, 'wrong@example.com')).rejects.toThrow('invalid_invitation')
    const householdId = (await accept('creator', creator, 'creator@example.com')).rows[0].accept_household_invitation
    await expect(accept('creator', creator, 'creator@example.com')).rejects.toThrow('invalid_invitation')

    await db.query('insert into public.household_invitations (token_hash,email,role,household_id,expires_at) values ($1,$2,$3,$4,now() + interval \'1 hour\')', [hash('member'), 'member@example.com', 'member', householdId])
    await expect(accept('member', member, 'wrong@example.com')).rejects.toThrow('invalid_invitation')
    expect((await accept('member', member, 'member@example.com')).rows[0].accept_household_invitation).toBe(householdId)
    await expect(accept('member', member, 'member@example.com')).rejects.toThrow('invalid_invitation')

    await db.query('insert into public.household_invitations (token_hash,email,role,household_id,expires_at) values ($1,$2,$3,$4,now() - interval \'1 hour\')', [hash('expired'), 'member@example.com', 'member', householdId])
    await db.query('insert into public.household_invitations (token_hash,email,role,household_id,expires_at,revoked_at) values ($1,$2,$3,$4,now() + interval \'1 hour\',now())', [hash('revoked'), 'member@example.com', 'member', householdId])
    await expect(accept('expired', member, 'member@example.com')).rejects.toThrow('invalid_invitation')
    await expect(accept('revoked', member, 'member@example.com')).rejects.toThrow('invalid_invitation')

    const list = (userId: string) => db.query<{ list_household_members: { user_id: string }[] | null }>(
      'select public.list_household_members($1,$2)', [householdId, userId],
    )
    expect((await list(member)).rows[0].list_household_members).toHaveLength(2)
    await db.query('insert into public.household_invitations (token_hash,email,role,household_id,expires_at) values ($1,$2,$3,$4,now() + interval \'1 hour\')', [hash('pending'), 'member@example.com', 'member', householdId])
    await db.query('select public.revoke_household_member($1,$2)', [householdId, member])
    await expect(accept('pending', member, 'member@example.com')).rejects.toThrow('invalid_invitation')
    expect((await list(member)).rows[0].list_household_members).toBeNull()
    expect((await list(creator)).rows[0].list_household_members).toHaveLength(1)

    const address = 'tablet-1@tablet.invalid'
    const addMember = (userId: string, email: string, name: string | null, role = 'member') => db.query('insert into public.household_memberships (household_id,user_id,email,role,member_name) values ($1,$2,$3,$4,$5)', [householdId, userId, email, role, name])
    const addCode = (code: string, email: string, extra = "now() + interval '10 minutes',null") => db.query(`insert into public.household_invitations (token_hash,email,role,household_id,expires_at,revoked_at) values ($1,$2,'member',$3,${extra})`, [hash(code), email, householdId])
    const redeem = async (code: string) => (await db.query('select * from public.redeem_tablet_code($1)', [hash(code)])).rows
    for (const name of ['', ' Sam', 'Sam ', 'x'.repeat(41)]) await expect(addMember(tablet, address, name)).rejects.toThrow(/check constraint/)
    await expect(db.query("update public.household_memberships set member_name = 'Sam' where role = 'creator'")).rejects.toThrow(/check constraint/)
    await addMember(tablet, address, 'Sam')
    await addMember(member, 'member@example.com', null)

    await db.exec('set role service_role')
    const listed = (await list(creator)).rows[0].list_household_members
    expect(listed).toHaveLength(3)
    expect(listed).toEqual(expect.arrayContaining([
      { user_id: creator, email: 'creator@example.com', role: 'creator', member_name: null, diner_id: null, display_name: null, name: 'creator@example.com' },
      expect.objectContaining({ user_id: tablet, member_name: 'Sam' }),
      expect.objectContaining({ user_id: member, member_name: null }),
    ]))
    await addCode('GOOD', address)
    expect(await redeem('OTHER')).toEqual([])
    expect(await redeem('GOOD')).toEqual([{ user_id: tablet, email: address }])
    expect(await redeem('GOOD')).toEqual([])
    await addCode('EXPIRED', address, "now() - interval '1 second',null")
    await addCode('REVOKED', address, "now() + interval '10 minutes',now()")
    await addCode('EMAIL-MEMBER', 'member@example.com')
    await addCode('REMOVED', address)
    for (const code of ['EXPIRED', 'REVOKED', 'EMAIL-MEMBER']) expect(await redeem(code)).toEqual([])
    await db.query('select public.revoke_household_member($1,$2)', [householdId, tablet])
    expect(await redeem('REMOVED')).toEqual([])
    await addCode('AFTER-REMOVAL', address)
    expect(await redeem('AFTER-REMOVAL')).toEqual([])
    // Failed redemptions must not burn an email member's invitation.
    expect((await accept('EMAIL-MEMBER', member, 'member@example.com')).rows[0].accept_household_invitation).toBe(householdId)
    await db.exec('reset role')
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`)
      for (const table of ['households', 'household_memberships', 'household_invitations']) {
        await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/)
      }
      await expect(db.query('insert into public.households default values')).rejects.toThrow(/permission denied/)
      await expect(list(creator)).rejects.toThrow(/permission denied/)
      await expect(accept('creator', creator, 'creator@example.com')).rejects.toThrow(/permission denied/)
      await expect(redeem('GOOD')).rejects.toThrow(/permission denied/)
      await expect(db.query('select public.revoke_household_member($1,$2)', [householdId, member])).rejects.toThrow(/permission denied/)
      await db.exec('reset role')
    }
  } finally {
    await db.close()
  }
}, 20_000)
