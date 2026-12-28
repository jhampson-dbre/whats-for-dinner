import { describe, expect, it, vi } from 'vitest'
import { createEmptyAppState } from './storage'
import type { AppStateV4 } from './schema'
import { changedRecords, fromRecords, toRecords, type RecordChange } from './records'
import { createSharedHousehold } from './sharedHousehold'
import { confirmTrip, setAvailability, setPerishable, shoppingList } from '../domain/shoppingList'

const householdId = '31a95af5-89dc-4858-9546-5c039852f63a'

/** Revisioned stand-in for /api/records: pinned pages, compare-and-set, and idempotent replay. */
function fakeServer(initial: AppStateV4 = createEmptyAppState()) {
  const rows = toRecords(initial)
  const people = new Map<string, string>()
  const requests = new Map<string, { body: string; revision: number }>()
  const posts: Array<{ expectedRevision: number; idempotencyKey: string; changes: RecordChange[] }> = []
  const gets: URL[] = []
  const server = {
    revision: 0, posts, gets, pageSize: 100,
    /** Runs in place of, or before, the next matching request. */
    next: undefined as undefined | ((method: string, apply: () => Response) => Response | Promise<Response>),
    write(change: (state: AppStateV4) => AppStateV4, name?: string) {
      for (const row of changedRecords(rows, toRecords(change(fromRecords([...rows.values()]))))) {
        rows.set(`${row.kind}:${row.id}`, row)
        if (name) people.set(`${row.kind}:${row.id}`, name)
      }
      server.revision += 1
    },
    state: () => fromRecords([...rows.values()]),
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://dinner.example')
      const method = init?.method ?? 'GET'
      const respond = () => {
        if (method === 'GET') {
          gets.push(url)
          const revision = url.searchParams.get('revision')
          if (revision !== null && Number(revision) !== server.revision) return Response.json({}, { status: 409 })
          const after = Number(url.searchParams.get('after') ?? 0)
          const matching = [...rows.values()].map((row, index) => ({ ...row, seq: index + 1, changedBy: people.has(`${row.kind}:${row.id}`) ? { name: people.get(`${row.kind}:${row.id}`), self: false } : null })).filter((row) => row.kind === url.searchParams.get('kind') && row.seq > after)
          const records = matching.slice(0, server.pageSize)
          return Response.json({ revision: server.revision, records, nextCursor: matching.length > records.length ? records.at(-1)!.seq : null })
        }
        const text = String(init?.body)
        const body = JSON.parse(text)
        posts.push(body)
        const replay = requests.get(body.idempotencyKey)
        if (replay) return Response.json(replay.body === text ? { revision: replay.revision } : {}, { status: replay.body === text ? 200 : 409 })
        if (body.expectedRevision !== server.revision) return Response.json({}, { status: 409 })
        for (const row of body.changes) rows.set(`${row.kind}:${row.id}`, row)
        server.revision += 1
        requests.set(body.idempotencyKey, { body: text, revision: server.revision })
        return Response.json({ revision: server.revision })
      }
      const intercept = server.next
      if (!intercept) return respond()
      server.next = undefined
      return intercept(method, respond)
    }) as typeof fetch,
  }
  return server
}

const withMeal = (state: AppStateV4, id: string, name = id): AppStateV4 => ({ ...state, meals: [...state.meals.filter((meal) => meal.id !== id), { id, name, active: true }] })
const session = { householdId, getAccessToken: async () => 'token' }
const settled = (store: ReturnType<typeof createSharedHousehold>) => vi.waitFor(() => expect(store.getSnapshot().save).not.toBe('pending'))

async function open(server: ReturnType<typeof fakeServer>, as = session) {
  const store = createSharedHousehold(as, server.fetch)
  await store.refresh()
  return store
}
function edit(store: ReturnType<typeof createSharedHousehold>, change: (state: AppStateV4) => AppStateV4) {
  const from = store.getSnapshot().state!
  return store.commit(change(from), from)
}

describe('household records', () => {
  it('round-trips a full state and reports only the changed records, whatever the key order', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'one', date: '2026-08-17', mealId: 'soup' }, { id: 'two', date: '2026-08-18' }], repairRevisions: [{ id: 'fix', createdAt: '2026-08-17T00:00:00.000Z', slotId: 'two', kind: 'takeout' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'one_0', label: 'Beans', sourceLines: ['Beans'], mealIds: ['soup'], perishable: false, availability: 'available' }] } })
    const rows = toRecords(state)
    expect(fromRecords([...rows.values()].reverse())).toEqual(state)
    expect(rows.get('plan:plan')?.value).not.toHaveProperty('slots')

    const reordered = new Map([...rows].map(([key, row]) => [key, { ...row, value: Object.fromEntries(Object.entries(row.value as object).reverse()) }]))
    expect(changedRecords(reordered, rows)).toEqual([])
    const cooked = structuredClone(state)
    cooked.plans[0].slots[1].cookingStartedAt = '2026-08-18T17:00:00.000Z'
    expect(changedRecords(rows, toRecords(cooked))).toEqual([expect.objectContaining({ kind: 'slot', id: 'two', planId: 'plan', position: 1 })])
  })

  it('assembles history past the browser-only size limits', () => {
    const state = createEmptyAppState()
    for (let index = 0; index < 130; index += 1) state.plans.push({ id: `plan${index}`, slots: [] })
    expect(fromRecords([...toRecords(state).values()]).plans).toHaveLength(130)
  })
})

describe('shared household state', () => {
  it('assembles every page at one revision and restarts when the household changes midway', async () => {
    const initial = createEmptyAppState()
    for (let index = 0; index < 5; index += 1) initial.meals.push({ id: `meal${index}`, name: `Meal ${index}`, active: true })
    const server = fakeServer(initial)
    server.pageSize = 2
    server.next = (_method, respond) => { const first = respond(); server.write((state) => withMeal(state, 'late')); return first }
    const store = createSharedHousehold(session, server.fetch)
    expect(store.getSnapshot().access).toBe('loading')
    await store.refresh()

    expect(store.getSnapshot()).toMatchObject({ access: 'ready', save: 'saved', revision: 1 })
    expect(store.getSnapshot().state?.meals.map((meal) => meal.id)).toEqual(['meal0', 'meal1', 'meal2', 'meal3', 'meal4', 'late'])
  })

  it('shows pending, then saved, and sends only the changed record with its revision', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'old'))
    const store = await open(server)
    expect(edit(store, (state) => withMeal(state, 'new'))).toEqual({ accepted: true })
    expect(store.getSnapshot()).toMatchObject({ save: 'pending' })
    expect(store.getSnapshot().state?.meals).toHaveLength(2)
    await settled(store)

    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 1 })
    expect(server.posts).toEqual([expect.objectContaining({ expectedRevision: 0, changes: [expect.objectContaining({ kind: 'meal', id: 'new' })] })])
  })

  it('folds edits made during a save into one following write', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal', 'S'))
    const store = await open(server)
    for (const name of ['So', 'Sou', 'Soup']) edit(store, (state) => withMeal(state, 'meal', name))
    await settled(store)

    expect(server.posts.map((post) => post.expectedRevision)).toEqual([0, 1])
    expect(server.state().meals[0].name).toBe('Soup')
  })

  it('keeps the draft beside the household version on a conflict and never merges', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal', 'Soup'))
    const store = await open(server)
    server.write((state) => withMeal(state, 'meal', 'Stew'))
    edit(store, (state) => withMeal(state, 'meal', 'Chili'))
    await settled(store)

    const conflict = store.getSnapshot()
    expect(conflict).toMatchObject({ save: 'conflict', revision: 1 })
    expect(conflict.state?.meals[0].name).toBe('Stew')
    expect(conflict.draft?.meals[0].name).toBe('Chili')
    expect(conflict.base?.meals[0].name).toBe('Soup')
    expect(edit(store, (state) => withMeal(state, 'other'))).toEqual({ accepted: false, reason: 'blocked' })

    server.write((state) => withMeal(state, 'meal', 'Curry'))
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ save: 'conflict', revision: 2 })
    expect(store.getSnapshot().state?.meals[0].name).toBe('Curry')
    expect(store.getSnapshot().draft?.meals[0].name).toBe('Chili')

    expect(await store.discardDraft()).toBe(true)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', draft: undefined })
    expect(server.state().meals[0].name).toBe('Curry')
    expect(server.posts).toHaveLength(1)
  })

  it('saves a reviewed change over a conflict, and keeps the draft if that change is refused', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal', 'Soup'))
    const store = await open(server)
    server.write((state) => withMeal(state, 'theirs'))
    edit(store, (state) => withMeal(state, 'meal', 'Chili'))
    await settled(store)
    const { state } = store.getSnapshot()
    expect(store.reapply(withMeal(state!, 'meal', ' '), state!)).toEqual({ accepted: false, reason: 'invalid' })
    expect(store.getSnapshot()).toMatchObject({ save: 'conflict' })
    expect(store.getSnapshot().draft?.meals[0].name).toBe('Chili')

    expect(store.reapply(withMeal(state!, 'meal', 'Chili'), state!)).toEqual({ accepted: true })
    await settled(store)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', base: undefined, revision: 2 })
    expect(server.state().meals.map((meal) => meal.name).sort()).toEqual(['Chili', 'theirs'])
  })

  it('still notices revoked access while a failed save is waiting', async () => {
    const server = fakeServer()
    const store = await open(server)
    server.next = () => Response.json({}, { status: 500 })
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)
    expect(await store.refresh()).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ save: 'failed' })
    server.next = () => Response.json({}, { status: 403 })
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ access: 'revoked', state: undefined, draft: undefined })
  })

  it('looks for other changes after a retry, even when an access check was already running', async () => {
    const server = fakeServer()
    const store = await open(server)
    server.next = () => Response.json({}, { status: 500 })
    edit(store, (state) => withMeal(state, 'mine'))
    await settled(store)
    let release = () => {}
    server.next = async (_method, respond) => { await new Promise<void>((resolve) => { release = resolve }); return respond() }
    const checking = store.refresh()
    await vi.waitFor(() => expect(server.next).toBeUndefined())
    server.next = (_method, respond) => { const saved = respond(); server.write((state) => withMeal(state, 'theirs')); return saved }
    const retrying = store.retry()
    await vi.waitFor(() => expect(store.getSnapshot().save).toBe('saved'))
    release()
    await Promise.all([checking, retrying])
    expect(store.getSnapshot().state?.meals.map((meal) => meal.id)).toEqual(['mine', 'theirs'])
  })

  it('retries an uncertain save with the same key, so a write that landed is not repeated', async () => {
    const server = fakeServer()
    const store = await open(server)
    server.next = (_method, respond) => { respond(); throw new TypeError('connection lost') }
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)
    expect(store.getSnapshot()).toMatchObject({ save: 'failed', revision: 0 })
    expect(store.getSnapshot().draft?.meals).toHaveLength(1)
    expect(edit(store, (state) => withMeal(state, 'other'))).toEqual({ accepted: false, reason: 'blocked' })

    server.write((state) => withMeal(state, 'theirs'))
    await store.retry()
    expect(server.posts[1]).toEqual(server.posts[0])
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 2 })
    expect(store.getSnapshot().state?.meals.map((meal) => meal.id)).toEqual(['meal', 'theirs'])
  })

  it.each([500, 503])('keeps the draft on a %i and saves it on retry', async (status) => {
    const server = fakeServer()
    const store = await open(server)
    server.next = () => Response.json({}, { status })
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)
    expect(store.getSnapshot().save).toBe('failed')
    await store.retry()
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 1 })
  })

  it('reloads before dropping an uncertain draft, because the write may have landed', async () => {
    const server = fakeServer()
    const store = await open(server)
    server.next = (_method, respond) => { respond(); throw new TypeError('connection lost') }
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)

    server.next = () => { throw new TypeError('offline') }
    expect(await store.discardDraft()).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ save: 'failed' })
    expect(store.getSnapshot().draft?.meals).toHaveLength(1)
    expect(await store.discardDraft()).toBe(true)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 1 })
    expect(store.getSnapshot().state?.meals).toHaveLength(1)
  })

  it.each(['GET', 'POST'])('drops all household content when a %s finds access revoked', async (method) => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal'))
    const store = await open(server)
    server.next = () => Response.json({}, { status: 403 })
    if (method === 'GET') await store.refresh()
    else { edit(store, (state) => withMeal(state, 'new')); await settled(store) }

    const { access, state, draft, base } = store.getSnapshot()
    expect({ access, state, draft, base }).toEqual({ access: 'revoked', state: undefined, draft: undefined, base: undefined })
  })

  it('keeps the draft through an expired sign-in and saves it with the renewed token', async () => {
    const server = fakeServer()
    let token: string | null = 'token'
    const store = await open(server, { householdId, getAccessToken: async () => token! })
    token = null
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)
    expect(store.getSnapshot().save).toBe('signed-out')
    token = 'renewed'
    await store.retry()
    expect(store.getSnapshot().save).toBe('saved')
  })

  it('repeats a save once with a renewed token when the server keeps refusing it', async () => {
    const server = fakeServer()
    const bodies: unknown[] = []
    const renewals: boolean[] = []
    const refusing = (async (input, init) => {
      if (init?.method !== 'POST') return server.fetch(input, init)
      bodies.push(init.body)
      return Response.json({}, { status: 401 })
    }) as typeof fetch
    const store = createSharedHousehold({ householdId, getAccessToken: async (renew = false) => { renewals.push(renew); return 'token' } }, refusing)
    await store.refresh()
    renewals.length = 0
    edit(store, (state) => withMeal(state, 'meal'))
    await settled(store)
    expect(store.getSnapshot()).toMatchObject({ access: 'ready', save: 'signed-out', draft: { meals: [{ id: 'meal' }] } })
    expect(renewals).toEqual([false, true])
    expect(bodies).toEqual([bodies[0], bodies[0]])
  })

  it('treats a refusal at an unchanged revision as rejected, not as a conflict', async () => {
    for (const status of [400, 409, 413]) {
      const server = fakeServer()
      const store = await open(server)
      server.next = () => Response.json({}, { status })
      edit(store, (state) => withMeal(state, 'meal'))
      await settled(store)
      expect(store.getSnapshot()).toMatchObject({ save: 'rejected', revision: 0 })
      expect(await store.discardDraft()).toBe(true)
      expect(store.getSnapshot().state?.meals).toEqual([])
    }
  })

  it('checks cheaply for changes, and bumps serverVersion only when others changed something', async () => {
    const server = fakeServer()
    const store = await open(server)
    const { serverVersion, state } = store.getSnapshot()
    server.gets.length = 0
    expect(await store.refresh()).toBe(true)
    expect(server.gets).toHaveLength(1)
    expect(store.getSnapshot().serverVersion).toBe(serverVersion)
    expect(store.getSnapshot().state).toBe(state)

    server.write((current) => withMeal(current, 'theirs'))
    expect(await store.refresh()).toBe(true)
    expect(store.getSnapshot().serverVersion).toBe(serverVersion + 1)
    expect(store.commit(withMeal(state!, 'mine'), state!)).toEqual({ accepted: false, reason: 'stale' })
    expect(server.posts).toHaveLength(0)
  })

  it('does not let a slow refresh overwrite an edit made meanwhile', async () => {
    const server = fakeServer()
    const store = await open(server)
    let release = () => {}
    server.next = async (_method, respond) => { await new Promise<void>((resolve) => { release = resolve }); return respond() }
    const refreshing = store.refresh()
    await vi.waitFor(() => expect(server.next).toBeUndefined())
    edit(store, (state) => withMeal(state, 'mine'))
    await settled(store)
    release()
    expect(await refreshing).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 1 })
    expect(store.getSnapshot().state?.meals).toHaveLength(1)
  })

  it('reports a failed check without dropping what is on screen', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal'))
    const store = await open(server)
    server.next = () => { throw new TypeError('offline') }
    expect(await store.refresh()).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ access: 'ready', save: 'saved', refreshFailed: true })
    expect(await store.refresh()).toBe(true)
    expect(store.getSnapshot().refreshFailed).toBe(false)
  })

  it('refuses changes the shared household cannot store, leaving the state alone', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'meal'))
    const store = await open(server)
    const before = store.getSnapshot()
    expect(edit(store, () => createEmptyAppState())).toEqual({ accepted: false, reason: 'removal' })
    expect(edit(store, (state) => withMeal(state, 'blank', ' '))).toEqual({ accepted: false, reason: 'invalid' })
    expect(edit(store, (state) => ({ ...state, recipes: [{ id: 'long', title: 'Long', ingredients: Array(80).fill('x'.repeat(500)) }] }))).toEqual({ accepted: false, reason: 'too-large' })
    expect(edit(store, (state) => ({ ...state, plans: Array.from({ length: 101 }, (_, index) => ({ id: `p${index}`, slots: [] })) }))).toEqual({ accepted: false, reason: 'too-large' })
    expect(store.getSnapshot()).toBe(before)
  })

  const library = (state: AppStateV4, size: number): AppStateV4 => ({
    ...state,
    meals: [...state.meals, ...Array.from({ length: size }, (_, index) => ({ id: `new${index}`, name: `New ${index}`, active: true, recipeIds: [`recipe${index}`] }))],
    recipes: [...state.recipes, ...Array.from({ length: size }, (_, index) => ({ id: `recipe${index}`, title: `New ${index}`, mealId: `new${index}`, instructions: ['x'.repeat(2000), 'y'.repeat(2000)] }))],
  })
  /** Every meal a write adds comes with its recipes, and no recipe comes without its meal. */
  const whole = ({ changes }: { changes: RecordChange[] }) => {
    const ids = (kind: string) => changes.filter((row) => row.kind === kind).map((row) => row.id.replace(/\D+/, '')).sort()
    return JSON.stringify(ids('meal')) === JSON.stringify(ids('recipe'))
  }
  const landed = (store: Awaited<ReturnType<typeof open>>) => Array.from({ length: 240 }, (_, index) => store.isSaved('recipe', `recipe${index}`)).filter(Boolean).length
  /** Runs `event` in place of the third write. */
  const atThirdWrite = (server: ReturnType<typeof fakeServer>, event: (apply: () => Response) => Response) => {
    let posts = 0
    const step = (method: string, apply: () => Response): Response => { const third = method === 'POST' && ++posts === 3; server.next = third ? undefined : step; return third ? event(apply) : apply() }
    server.next = step
  }

  it('saves a long import in several writes, each with whole meals', async () => {
    const server = fakeServer(withMeal(createEmptyAppState(), 'old'))
    const store = await open(server)
    expect(edit(store, (state) => library(state, 240))).toEqual({ accepted: true })
    await settled(store)
    expect(store.getSnapshot().save).toBe('saved')
    expect(server.state().meals).toHaveLength(241)
    expect(server.state().recipes).toHaveLength(240)
    expect(server.posts.length).toBeGreaterThan(4)
    for (const post of server.posts) { expect(post.changes.length).toBeLessThanOrEqual(100); expect(JSON.stringify(post).length).toBeLessThan(256 * 1024); expect(whole(post)).toBe(true) }
  })

  it('finishes a long import after a lost connection, knowing what had landed', async () => {
    const server = fakeServer()
    const store = await open(server)
    atThirdWrite(server, () => { throw new TypeError('offline') })
    edit(store, (state) => library(state, 240))
    await settled(store)
    expect(store.getSnapshot().save).toBe('failed')
    expect(landed(store)).toBe(100)
    await store.retry()
    expect(store.getSnapshot().save).toBe('saved')
    expect(landed(store)).toBe(240)
  })

  it('keeps what had landed when someone else saves during a long import', async () => {
    const server = fakeServer()
    const store = await open(server)
    atThirdWrite(server, (apply) => { server.write((state) => withMeal(state, 'theirs'), 'Sam'); return apply() })
    edit(store, (state) => library(state, 240))
    await settled(store)
    expect(store.getSnapshot().save).toBe('conflict')
    expect(landed(store)).toBe(100)
    expect(store.getSnapshot().state?.meals).toHaveLength(101)
  })

  it('saves edits made while a long, already checked import is still going out', async () => {
    const server = fakeServer()
    const store = await open(server)
    const checked = (state: AppStateV4): AppStateV4 => ({ ...state, meals: state.meals.map((meal) => ({ ...meal, safetyReview: 'approved' })) })
    edit(store, (state) => checked(library(state, 240)))
    expect(edit(store, (state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'recipe0' ? { ...recipe, prepMinutes: 5 } : recipe) }))).toEqual({ accepted: true })
    expect(edit(store, (state) => ({ ...state, household: { ...state.household, diners: [{ id: 'ava', name: 'Ava', active: true }], scheduleExceptions: [{ id: 'late', date: '2026-12-30', constrained: true }] } }))).toEqual({ accepted: true })
    await settled(store)
    expect(store.getSnapshot().save).toBe('saved')
    expect(server.state().recipes.find((recipe) => recipe.id === 'recipe0')?.prepMinutes).toBe(5)
    expect(server.state().meals.filter((meal) => meal.safetyReview === 'approved')).toHaveLength(240)
  })

  it('never saves a compatibility answer ahead of the restriction it was given beside', async () => {
    const server = fakeServer(library(createEmptyAppState(), 150))
    const store = await open(server)
    const approve = (state: AppStateV4): AppStateV4 => ({ ...state, meals: state.meals.map((meal) => ({ ...meal, safetyReview: 'approved' })) })
    expect(edit(store, (state) => approve({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] } }))).toEqual({ accepted: false, reason: 'too-large' })
    expect(edit(store, approve)).toEqual({ accepted: true })
    await settled(store)
    expect(server.posts).toHaveLength(2)
    expect(server.state().meals.every((meal) => meal.safetyReview === 'approved')).toBe(true)
  })

  it('adds a restriction in a large library by clearing every compatibility check before saving the restriction', async () => {
    const initial = createEmptyAppState()
    for (let index = 0; index < 150; index += 1) initial.meals.push({ id: `meal${index}`, name: `Meal ${index}`, active: true, safetyReview: 'approved' })
    const server = fakeServer(initial)
    const store = await open(server)
    edit(store, (state) => ({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] }, meals: state.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) }))
    await settled(store)

    expect(store.getSnapshot().save).toBe('saved')
    expect(server.posts.map((post) => post.changes.length)).toEqual([100, 51])
    expect(server.posts[0].changes.every((change) => change.kind === 'meal')).toBe(true)
    expect(server.state().household.hardRestrictions).toHaveLength(1)
  })

  it('saves a shopping list longer than one write before the trip that refers to it', async () => {
    const initial = withMeal(createEmptyAppState(), 'soup')
    initial.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'soup' }] })
    const server = fakeServer(initial)
    const store = await open(server)
    const items = Array.from({ length: 150 }, (_, index) => ({ id: `item${index}`, label: `Item ${index}`, sourceLines: [`Item ${index}`], sourceSlotIds: ['slot'], mealIds: ['soup'], perishable: false, availability: 'skipped' as const }))
    const trip = { id: 'trip', confirmedAt: '2026-08-17T12:00:00.000Z', incompleteMealIds: [], checkedItemIds: [], unavailableItemIds: [], uncheckedItemIds: items.map((item) => item.id) }
    expect(edit(store, (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, shopping: { partial: false, skippedIncompleteMealIds: [], items, trips: [trip] } })) }))).toEqual({ accepted: true })
    await settled(store)
    expect(server.posts.map((post) => post.changes.length)).toEqual([100, 52])
    expect(server.posts[0].changes[0]).toMatchObject({ kind: 'plan' })
    expect(server.posts[1].changes.at(-1)).toMatchObject({ kind: 'shopping-trip' })
    expect(store.getSnapshot().state).toEqual(server.state())
  })

  it('names whoever changed the same thing, and otherwise whoever changed anything', async () => {
    const server = fakeServer(withMeal(withMeal(createEmptyAppState(), 'soup'), 'stew'))
    const conflictAfter = async (...changes: Array<[string, string]>) => {
      const store = await open(server)
      for (const [name, id] of changes) server.write((state) => withMeal(state, id, `${id} by ${name} ${server.revision}`), name)
      edit(store, (state) => withMeal(state, 'soup', 'Mine'))
      await settled(store)
      expect(store.getSnapshot().save).toBe('conflict')
      return store.getSnapshot().changedBy?.map((person) => person.name)
    }
    expect(await conflictAfter(['Robin', 'soup'], ['Alex', 'stew'])).toEqual(['Robin'])
    expect(await conflictAfter(['Alex', 'stew'])).toEqual(['Alex'])
  })
})

describe('two people shopping from one list', () => {
  type Availability = 'available' | 'skipped' | 'unavailable'
  const row = (state: AppStateV4, label: string) => shoppingList(state, 'plan').rows.find((item) => item.label === label)!
  const mark = (label: string, availability: Availability) => (state: AppStateV4) => setAvailability(state, 'plan', row(state, label).id, availability)
  const statuses = (state: AppStateV4) => Object.fromEntries(shoppingList(state, 'plan').rows.map((item) => [item.label, item.status]))
  const trip = (state: AppStateV4) => confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
  const week = (): AppStateV4 => ({
    ...createEmptyAppState(),
    meals: ['chili', 'soup'].map((id) => ({ id, name: id, active: true, recipeIds: [`${id}-recipe`] })),
    recipes: [{ id: 'chili-recipe', title: 'Chili', mealId: 'chili', ingredients: ['1 cup beans', '1 onion'] }, { id: 'soup-recipe', title: 'Soup', mealId: 'soup', ingredients: ['1 cup lentils', '1 onion'] }],
    plans: [{ id: 'plan', confirmed: true, slots: [{ id: 'one', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe' }, { id: 'two', date: '2026-08-18', mealId: 'soup', recipeId: 'soup-recipe' }] }],
  })
  const swapDays = (state: AppStateV4): AppStateV4 => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'one' ? { ...slot, mealId: 'soup', recipeId: 'soup-recipe' } : { ...slot, mealId: 'chili', recipeId: 'chili-recipe' }) })) })
  const spoils = (label: string) => (state: AppStateV4) => setPerishable(state, 'plan', row(state, label).id, true)
  /** Mine is made on a screen that has not seen theirs. */
  async function both(before: Array<(state: AppStateV4) => AppStateV4>, theirs: (state: AppStateV4) => AppStateV4, mine: (state: AppStateV4) => AppStateV4, shoppingOnly = false) {
    const server = fakeServer(before.reduce((state, change) => change(state), week()))
    const store = await open(server, { ...session, shoppingOnly } as typeof session)
    server.write(theirs, 'Robin')
    expect(edit(store, mine)).toEqual({ accepted: true })
    await settled(store)
    return { server, store }
  }

  it.each([false, true])('keeps both checks of different items without asking (shopping only: %s)', async (shoppingOnly) => {
    const { server, store } = await both([], mark('1 cup beans', 'available'), mark('1 cup lentils', 'available'), shoppingOnly)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', draft: undefined, revision: 2 })
    expect(statuses(server.state())).toMatchObject({ '1 cup beans': 'checked', '1 cup lentils': 'checked', '1 onion': 'open' })
    expect(store.getSnapshot().state).toEqual(server.state())
  })

  it('needs nothing more when both checked the same item', async () => {
    const { server, store } = await both([], mark('1 cup beans', 'available'), mark('1 cup beans', 'available'))
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', revision: 1 })
    expect(server.state().plans[0].shopping?.items).toHaveLength(1)
  })

  it('checks an item that someone only recorded as open on their trip, without a second record for it', async () => {
    const { server, store } = await both([mark('1 cup beans', 'available')], trip, mark('1 cup lentils', 'available'))
    expect(store.getSnapshot().save).toBe('saved')
    expect(statuses(server.state())).toMatchObject({ '1 cup beans': 'checked', '1 cup lentils': 'checked' })
    expect(server.state().plans[0].shopping?.items).toHaveLength(4)
    expect(server.state().plans[0].shopping?.trips).toHaveLength(1)
  })

  it.each<[string, Array<(state: AppStateV4) => AppStateV4>, (state: AppStateV4) => AppStateV4, (state: AppStateV4) => AppStateV4]>([
    ['they also said it spoils soon', [], (state) => spoils('1 cup beans')(mark('1 cup beans', 'available')(state)), mark('1 cup beans', 'available')],
    ['I also said it spoils soon', [], mark('1 cup beans', 'available'), (state) => spoils('1 cup beans')(mark('1 cup beans', 'available')(state))],
  ])('keeps an item that both checked when %s', async (_case, before, theirs, mine) => {
    const { server, store } = await both(before, theirs, mine)
    expect(store.getSnapshot().save).toBe('saved')
    expect(server.state().plans[0].shopping?.items).toEqual([expect.objectContaining({ availability: 'available', perishable: true })])
  })

  it('goes on past unrelated changes to the household', async () => {
    const { server, store } = await both([], (state) => withMeal(state, 'stew'), mark('1 cup lentils', 'unavailable'))
    expect(store.getSnapshot().save).toBe('saved')
    expect(server.state().meals).toHaveLength(3)
    expect(statuses(server.state())['1 cup lentils']).toBe('unavailable')
  })

  it.each<[string, Array<(state: AppStateV4) => AppStateV4>, (state: AppStateV4) => AppStateV4, (state: AppStateV4) => AppStateV4]>([
    ['one marks unavailable what the other checked', [], mark('1 cup beans', 'unavailable'), mark('1 cup beans', 'available')],
    ['the same ingredient of another dinner is unavailable', [], (state) => setAvailability(state, 'plan', 'one:1', 'unavailable'), (state) => setAvailability(state, 'plan', 'two:1', 'available')],
    ['one unchecks what the other says spoils soon', [mark('1 cup beans', 'available')], (state) => setPerishable(state, 'plan', row(state, '1 cup beans').id, true), mark('1 cup beans', 'skipped')],
    ['the recipe now needs something else', [], (state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'chili-recipe' ? { ...recipe, ingredients: ['3 cups beans'] } : recipe) }), mark('1 cup beans', 'available')],
    ['the dinner was changed', [], (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'one' ? { id: 'one', date: slot.date } : slot) })) }), mark('1 cup beans', 'available')],
    ['they unchecked one dinner’s part of the line', [(state) => setAvailability(state, 'plan', 'one:1', 'available')], (state) => setAvailability(state, 'plan', 'one:1', 'skipped'), (state) => setAvailability(state, 'plan', 'two:1', 'available')],
    ['the dinner that the food moved to was changed', [mark('1 cup beans', 'available'), mark('1 cup beans', 'skipped'), swapDays], (state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'two' ? { id: 'two', date: slot.date } : slot) })) }), mark('1 cup beans', 'available')],
    ['a swap was added', [], (state) => ({ ...state, household: { ...state.household, swaps: [{ id: 'swap', from: 'beans', use: 'white beans' }] } }), mark('1 cup beans', 'available')],
    ['a household rule changed', [], (state) => ({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'nuts', label: 'Nuts' }] } }), mark('1 cup beans', 'available')],
    ['a trip was recorded without what the list now says', [], mark('1 cup beans', 'available'), trip],
  ])('still asks when %s', async (_case, before, theirs, mine) => {
    const { server, store } = await both(before, theirs, mine)
    expect(store.getSnapshot()).toMatchObject({ save: 'conflict', changedBy: [{ name: 'Robin' }] })
    expect(store.getSnapshot().draft).toBeDefined()
    expect(store.getSnapshot().base).toBeDefined()
    expect(store.getSnapshot().state).toEqual(server.state())
    expect(server.posts).toHaveLength(1)
  })

  it('keeps checks made while the first is still being put together with theirs', async () => {
    const server = fakeServer(week())
    const store = await open(server)
    server.write(mark('1 cup beans', 'available'))
    let release = () => {}
    server.next = async (_method, respond) => {
      const refused = respond()
      server.next = async (_next, load) => { await new Promise<void>((resolve) => { release = resolve }); return load() }
      return refused
    }
    edit(store, mark('1 cup lentils', 'available'))
    await vi.waitFor(() => { expect(server.posts).toHaveLength(1); expect(server.next).toBeUndefined() })
    expect(edit(store, (state) => setAvailability(state, 'plan', 'one:1', 'available'))).toEqual({ accepted: true })
    release()
    await settled(store)
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', state: server.state() })
    expect(shoppingList(server.state(), 'plan').rows.map((item) => item.status)).toEqual(['checked', 'checked', 'checked', 'open'])
  })

  it('waits for a retry when the connection drops before their version loads', async () => {
    const server = fakeServer(week())
    const store = await open(server)
    server.write(mark('1 cup beans', 'available'))
    server.next = (_method, respond) => { const refused = respond(); server.next = () => { throw new TypeError('offline') }; return refused }
    edit(store, mark('1 cup lentils', 'available'))
    await settled(store)
    expect(store.getSnapshot()).toMatchObject({ save: 'failed' })
    await store.retry()
    expect(store.getSnapshot()).toMatchObject({ save: 'saved', state: server.state() })
    expect(statuses(server.state())).toMatchObject({ '1 cup beans': 'checked', '1 cup lentils': 'checked' })
  })

  it('keeps going through a long run of checks when every other save comes second', async () => {
    const server = fakeServer(week())
    let posts = 0
    const store = createSharedHousehold(session, (async (input, init) => {
      if (init?.method === 'POST') {
        posts += 1
        if (posts % 2) server.write((state) => withMeal(state, 'stew', `Stew ${posts}`))
        else if (posts < 16) edit(store, mark('1 cup beans', posts % 4 ? 'available' : 'skipped'))
      }
      return server.fetch(input, init)
    }) as typeof fetch)
    await store.refresh()
    edit(store, mark('1 cup lentils', 'available'))
    await settled(store)
    expect(posts).toBeGreaterThan(10)
    expect(store.getSnapshot().save).toBe('saved')
  })

  it('stops after a few tries when someone always saves first, and keeps the check', async () => {
    const server = fakeServer(week())
    const busy = (async (input, init) => { if (init?.method === 'POST') server.write((state) => withMeal(state, 'stew', `Stew ${server.revision}`)); return server.fetch(input, init) }) as typeof fetch
    let post = busy
    const store = createSharedHousehold(session, (input, init) => post(input, init))
    await store.refresh()
    edit(store, mark('1 cup beans', 'available'))
    await settled(store)
    expect(store.getSnapshot().save).toBe('failed')
    expect(server.posts).toHaveLength(5)
    post = server.fetch
    await store.retry()
    expect(store.getSnapshot().save).toBe('saved')
    expect(statuses(server.state())['1 cup beans']).toBe('checked')
  })
})
