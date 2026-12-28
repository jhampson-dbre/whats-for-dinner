import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { createClient, getUser, from, rpc, createUser, deleteUser, generateLink } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), rpc: vi.fn(), createUser: vi.fn(), deleteUser: vi.fn(), generateLink: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient }))

import handler from '../api/households'

const request = (method: string, body?: object) => new Request('https://dinner.example/api/households', {
  method, headers: { authorization: 'Bearer user-token', ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body && JSON.stringify(body),
})

describe('household access API', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'server-only-key')
    vi.clearAllMocks()
    createClient.mockReturnValue({ auth: { getUser, admin: { createUser, deleteUser, generateLink } }, from, rpc })
    getUser.mockResolvedValue({ data: { user: { id: 'user-id', email: 'cook@example.com', email_confirmed_at: '2026-09-27T00:00:00Z' } }, error: null })
  })

  it('rejects an unverified account before accessing household data', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-id', email: 'cook@example.com', email_confirmed_at: null } }, error: null })
    expect((await handler.fetch(request('GET'))).status).toBe(403)
    expect(from).not.toHaveBeenCalled()
  })

  it('does not expose a member list after access is revoked', async () => {
    const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
    let reads = 0
    from.mockReturnValue({ select: () => {
      reads += 1
      return reads === 1
        ? { eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { role: 'member' }, error: null }) }) }) }
        : { eq: () => Promise.resolve({ data: [{ user_id: 'other-id', email: 'other@example.com', role: 'member' }], error: null }) }
    } })
    rpc.mockResolvedValue({ data: null, error: null }) // Membership was revoked before the list snapshot.
    const response = await handler.fetch(new Request(`https://dinner.example/api/households?householdId=${householdId}`, {
      headers: { authorization: 'Bearer user-token' },
    }))
    expect(response.status).toBe(403)
    expect(rpc).toHaveBeenCalledWith('list_household_members', { p_household_id: householdId, p_user_id: 'user-id' })
    expect(from).not.toHaveBeenCalled()
  })

  it('returns the member list from the same authorized database snapshot', async () => {
    const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'
    const members = [{ user_id: 'member-id', email: 'member@example.com', role: 'member' }]
    rpc.mockResolvedValue({ data: members, error: null })
    const response = await handler.fetch(new Request(`https://dinner.example/api/households?householdId=${householdId}`, {
      headers: { authorization: 'Bearer user-token' },
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ members })
    expect(from).not.toHaveBeenCalled()
  })

  it('rejects member invitation without current creator membership', async () => {
    const membership = { maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'member' }, error: null }) }
    from.mockReturnValue({ select: () => ({ eq: () => ({ eq: () => membership }) }) })
    const response = await handler.fetch(request('POST', { action: 'invite', householdId: '31a95af5-89dc-4858-9546-5c039852f63a', email: 'guest@example.com' }))
    expect(response.status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects revocation after creator membership disappears', async () => {
    const membership = { maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }
    from.mockReturnValue({ select: () => ({ eq: () => ({ eq: () => membership }) }) })
    const response = await handler.fetch(request('POST', { action: 'revoke-member', householdId: '31a95af5-89dc-4858-9546-5c039852f63a', userId: '11111111-1111-4111-8111-111111111111' }))
    expect(response.status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('issues only a hashed member invitation for a current creator', async () => {
    const insert = vi.fn().mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'invite-id' }, error: null }) }) })
    from.mockImplementation((table: string) => table === 'household_memberships'
      ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { role: 'creator' }, error: null }) }) }) }) }
      : { insert })
    const response = await handler.fetch(request('POST', { action: 'invite', householdId: '31a95af5-89dc-4858-9546-5c039852f63a', email: 'GUEST@example.com' }))
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ email: 'guest@example.com', role: 'member', token_hash: expect.stringMatching(/^[a-f0-9]{64}$/) }))
    expect(insert.mock.calls[0][0].token_hash).not.toBe(body.token)
  })

  it('passes only a token hash and the verified identity to atomic acceptance', async () => {
    rpc.mockResolvedValue({ data: '31a95af5-89dc-4858-9546-5c039852f63a', error: null })
    const response = await handler.fetch(request('POST', { action: 'accept', token: 'a'.repeat(43), email: 'someone-else@example.com' }))
    expect(response.status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('accept_household_invitation', {
      p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/), p_user_id: 'user-id', p_email: 'cook@example.com',
    })
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('a'.repeat(43))
  })

  const household = '31a95af5-89dc-4858-9546-5c039852f63a'
  const memberId = '11111111-1111-4111-8111-111111111111'
  const address = 'tablet-0b8f7c1e-0000-4000-8000-000000000000@tablet.invalid'
  const sha = (value: string) => createHash('sha256').update(value).digest('hex')
  const anonymous = (body: string, headers: Record<string, string> = {}, method = 'POST') => new Request('https://dinner.example/api/households', { method, headers, body: method === 'GET' ? undefined : body })
  const redeem = (code: unknown) => anonymous(JSON.stringify({ action: 'redeem-tablet-code', code }))
  const memberships = (role: string, target: { email: string } | null = null, insertError: object | null = null) => {
    const insert = vi.fn().mockResolvedValue({ error: insertError })
    const filters: unknown[][] = []
    const query = {
      eq: (...args: unknown[]) => { filters.push(args); return query },
      not: (...args: unknown[]) => { filters.push(['not', ...args]); return query },
      maybeSingle: () => Promise.resolve({ data: filters.some(([name]) => name === 'not') ? target : { role }, error: null }),
    }
    const invitation = vi.fn().mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'invite-id' }, error: null }) }) })
    from.mockImplementation((table: string) => table === 'household_memberships' ? { select: () => query, insert } : { insert: invitation })
    return { insert, invitation, filters }
  }

  it('answers 401 to every unauthenticated request except redeeming a tablet code', async () => {
    for (const body of ['{"action":"accept","token":"' + 'a'.repeat(43) + '"}', '{"action":"add-member"}', '{"action":"create-tablet-code"}', '{"action":"invite"}', 'not json', 'null', '[]', '']) {
      expect((await handler.fetch(anonymous(body))).status).toBe(401)
    }
    expect((await handler.fetch(anonymous('', {}, 'GET'))).status).toBe(401)
    expect((await handler.fetch(anonymous('{"action":"redeem-tablet-code","code":"ABCD2345"}', {}, 'PUT'))).status).toBe(401)
    for (const call of [getUser, rpc, from, generateLink]) expect(call).not.toHaveBeenCalled()
  })

  it('redeems a normalized code for a sign-in token without exposing the account', async () => {
    rpc.mockResolvedValue({ data: [{ user_id: memberId, email: address }], error: null })
    generateLink.mockResolvedValue({ data: { user: { id: memberId }, properties: { hashed_token: 'link-hash', action_link: 'https://secret' } }, error: null })
    const response = await handler.fetch(redeem(' ab1o-il0z '))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ tokenHash: 'link-hash' })
    expect(rpc).toHaveBeenCalledWith('redeem_tablet_code', { p_token_hash: sha('AB10110Z') })
    expect(generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: address })
    expect(getUser).not.toHaveBeenCalled()
  })

  it('never creates a sign-in token without a redeemed row', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    expect((await handler.fetch(redeem('ABCD-2345'))).status).toBe(403)
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect((await handler.fetch(redeem('ABCD-2345'))).status).toBe(500)
    rpc.mockClear()
    for (const code of ['ABCD234', 'ABCD23456', 'ABCD234U', 'ABCD234!', 7, undefined, '-'.repeat(2000)]) expect((await handler.fetch(redeem(code))).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
    expect(generateLink).not.toHaveBeenCalled()
  })

  it('fails when the sign-in token is missing or belongs to another account', async () => {
    rpc.mockResolvedValue({ data: [{ user_id: memberId, email: address }], error: null })
    for (const result of [
      { data: { user: { id: 'someone-else' }, properties: { hashed_token: 'link-hash' } }, error: null },
      { data: { user: null, properties: null }, error: { message: 'down' } },
    ]) {
      generateLink.mockResolvedValue(result)
      const response = await handler.fetch(redeem('ABCD-2345'))
      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('link-hash')
    }
  })

  it('limits the actual body size, not only the declared one', async () => {
    const body = JSON.stringify({ action: 'redeem-tablet-code', code: 'ABCD2345', padding: 'x'.repeat(2048) })
    const oversize = anonymous(body)
    expect(oversize.headers.get('content-length')).toBeNull()
    expect((await handler.fetch(oversize)).status).toBe(401)
    const signedIn = anonymous(body, { authorization: 'Bearer user-token' })
    expect((await handler.fetch(signedIn)).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('lets only the creator add members or create tablet codes', async () => {
    const { insert, invitation } = memberships('member', { email: address })
    expect((await handler.fetch(request('POST', { action: 'add-member', householdId: household, name: 'Sam' }))).status).toBe(403)
    expect((await handler.fetch(request('POST', { action: 'create-tablet-code', householdId: household, userId: memberId }))).status).toBe(403)
    expect(createUser).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    expect(invitation).not.toHaveBeenCalled()
  })

  it('adds a named member behind an undeliverable confirmed account', async () => {
    const { insert } = memberships('creator')
    createUser.mockImplementation(({ email }: { email: string }) => Promise.resolve({ data: { user: { id: memberId, email } }, error: null }))
    const response = await handler.fetch(request('POST', { action: 'add-member', householdId: household, name: '  Sam ' }))
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ userId: memberId })
    const { email } = createUser.mock.calls[0][0]
    expect(createUser).toHaveBeenCalledWith({ email: expect.stringMatching(/^tablet-[0-9a-f-]{36}@tablet\.invalid$/), email_confirm: true })
    expect(insert).toHaveBeenCalledWith({ household_id: household, user_id: memberId, email, role: 'member', member_name: 'Sam' })
    for (const name of ['', '   ', 'x'.repeat(41)]) expect((await handler.fetch(request('POST', { action: 'add-member', householdId: household, name }))).status).toBe(400)
    expect(createUser).toHaveBeenCalledTimes(1)
  })

  it('deletes the hidden account when its membership cannot be saved', async () => {
    memberships('creator', null, { message: 'down' })
    createUser.mockResolvedValue({ data: { user: { id: memberId } }, error: null })
    expect((await handler.fetch(request('POST', { action: 'add-member', householdId: household, name: 'Sam' }))).status).toBe(500)
    expect(deleteUser).toHaveBeenCalledWith(memberId)
  })

  it('shows the creator a short-lived code and stores only its hash', async () => {
    const { invitation, filters } = memberships('creator', { email: address })
    const response = await handler.fetch(request('POST', { action: 'create-tablet-code', householdId: household, userId: memberId }))
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body).toEqual({ inviteId: 'invite-id', code: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/), expiresAt: expect.any(String) })
    const row = invitation.mock.calls[0][0]
    expect(row).toEqual({ token_hash: sha(body.code.replace('-', '')), email: address, role: 'member', household_id: household, expires_at: body.expiresAt })
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(9 * 60_000)
    expect(Date.parse(body.expiresAt) - Date.now()).toBeLessThanOrEqual(10 * 60_000)
    expect(filters.slice(-3)).toEqual([['household_id', household], ['user_id', memberId], ['not', 'member_name', 'is', null]])
  })

  it('has no code for an email member or someone outside the household', async () => {
    const { invitation } = memberships('creator', null)
    expect((await handler.fetch(request('POST', { action: 'create-tablet-code', householdId: household, userId: memberId }))).status).toBe(404)
    expect(invitation).not.toHaveBeenCalled()
  })

  it('lets the database decide who may name a member, and passes on its answer', async () => {
    const body = { action: 'name-member', householdId: household, userId: memberId, dinerId: 'ava' }
    for (const status of [200, 400, 403, 404, 409]) {
      rpc.mockResolvedValue({ data: status, error: null })
      expect((await handler.fetch(request('POST', body))).status).toBe(status)
    }
    expect(rpc).toHaveBeenCalledWith('name_household_member', { p_household_id: household, p_actor_id: 'user-id', p_user_id: memberId, p_diner_id: 'ava' })
    await handler.fetch(request('POST', { ...body, dinerId: null }))
    expect(rpc).toHaveBeenLastCalledWith('name_household_member', expect.objectContaining({ p_diner_id: null }))
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect((await handler.fetch(request('POST', body))).status).toBe(500)
    for (const bad of [{ dinerId: 'a b' }, { dinerId: undefined }, { dinerId: '' }]) expect((await handler.fetch(request('POST', { ...body, ...bad }))).status).toBe(400)
    expect(from).not.toHaveBeenCalled()
  })
})
