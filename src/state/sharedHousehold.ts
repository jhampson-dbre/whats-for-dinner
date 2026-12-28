import { mergeShoppingMarks, onlyMarksShopping } from '../domain/sharedShopping'
import { onlyChecksShopping } from '../domain/shoppingOnly'
import type { AppStateV4 } from './schema'
import { canSave, changedRecords, fromRecords, nextBatch, recordKey, recordKinds, toRecords, validSharedState, type RecordChange, type RecordKind } from './records'

/** What sign-in supplies. */
export type HouseholdSession = {
  householdId: string
  /** This person may look at everything, but only check off shopping. The server enforces it too. */
  shoppingOnly?: boolean
  /**
   * A token for the person this session was made for, and nobody else. Null when they must sign in again;
   * throws when that is unknown, such as offline. `refresh` asks for a new one after the server refused the last.
   */
  getAccessToken: (refresh?: boolean) => Promise<string | null>
  /** Hears when an unsaved change appears, and whether it was then settled by the person or lost. */
  onUnsaved?: (change: 'unsaved' | 'settled' | 'lost') => void
}

export type SharedSnapshot = {
  access: 'loading' | 'ready' | 'load-failed' | 'signed-out' | 'revoked'
  /**
   * `failed` and `signed-out` are uncertain or unsent saves that can be retried. `rejected` cannot
   * be saved as it is. `conflict` means someone else saved first, and a person has to decide. Shopping marks that
   * do not clash with theirs are put on top and sent again instead.
   */
  save: 'saved' | 'pending' | 'failed' | 'signed-out' | 'rejected' | 'conflict'
  /** What to show: the draft while it is being saved or retried, otherwise the household's version. */
  state?: AppStateV4
  /** The household revision that `state` was saved at or is based on. */
  revision?: number
  /** The unsaved change. Kept until it is saved or discarded. */
  draft?: AppStateV4
  /**
   * During a conflict, the version the draft was made from. `state` is then the household's version.
   * While `refreshFailed` is set it may be out of date, or still `base` if that version never loaded.
   */
  base?: AppStateV4
  /** During a conflict, who last changed what this change also touched, or else anything. Empty when they have left. */
  changedBy?: ChangedBy[]
  /** Changes when `state` was replaced from the server. Previews and form controls built earlier are stale. */
  serverVersion: number
  refreshFailed: boolean
}

export type CommitResult = { accepted: true } | { accepted: false; reason: 'stale' | 'blocked' | 'invalid' | 'removal' | 'too-large' | 'shopping-only' }
export type SharedHousehold = ReturnType<typeof createSharedHousehold>

export type ChangedBy = { name: string; self: boolean }
type Row = RecordChange & { seq: number; changedBy?: ChangedBy | null }
type Loaded = { status: 200; revision: number; records: Map<string, RecordChange>; changedBy: Map<string, ChangedBy>; state: AppStateV4 } | { status: number; records?: undefined }

const unreachable = 0
const timeoutMs = 30_000
/** How often a shopping mark is put onto newer versions in a row before it waits for a retry instead. */
const maxCatchUps = 5

export function createSharedHousehold(session: HouseholdSession, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
  let snapshot: SharedSnapshot = { access: 'loading', save: 'saved', serverVersion: 0, refreshFailed: false }
  let { getAccessToken } = session
  let records = new Map<string, RecordChange>()
  let inFlight: { body: string; changes: RecordChange[] } | undefined
  let refreshing: Promise<boolean> | undefined
  let sending: Promise<void> | undefined
  // Moves on every local change, so a read that started earlier cannot overwrite it.
  let epoch = 0
  const listeners = new Set<() => void>()

  const publish = (next: Partial<SharedSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }
  const revoke = () => {
    epoch += 1
    records = new Map()
    inFlight = undefined
    publish({ access: 'revoked', save: 'saved', state: undefined, draft: undefined, base: undefined, changedBy: undefined, revision: undefined, refreshFailed: false })
  }
  const showHousehold = (loaded: Extract<Loaded, { status: 200; revision: number }>, next: Partial<SharedSnapshot> = {}) => {
    records = loaded.records
    publish({ access: 'ready', save: 'saved', state: loaded.state, revision: loaded.revision, draft: undefined, base: undefined, changedBy: undefined, serverVersion: snapshot.serverVersion + 1, refreshFailed: false, ...next })
  }

  const request = async (path: string, body?: string, renewed = false): Promise<{ status: number; body?: Record<string, unknown> }> => {
    try {
      const token = await getAccessToken(renewed)
      if (!token) return { status: 401 }
      const response = await fetcher(path, {
        method: body === undefined ? 'GET' : 'POST', body, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
      })
      if (response.status === 401 && !renewed) return request(path, body, true)
      if (!response.ok) return { status: response.status }
      const parsed = await response.json() as Record<string, unknown>
      return Number.isSafeInteger(parsed.revision) ? { status: 200, body: parsed } : { status: unreachable }
    } catch {
      return { status: unreachable }
    }
  }
  const page = (kind: RecordKind, limit: number, revision?: number, after = 0) => request(`/api/records?${new URLSearchParams({
    householdId: session.householdId, kind, limit: String(limit), ...(revision !== undefined && { revision: String(revision) }), ...(after && { after: String(after) }),
  })}`)

  const load = async (): Promise<Loaded> => {
    let status = 409
    // A change between pages answers 409. Start again rather than mix revisions.
    for (let attempt = 0; attempt < 4 && status === 409; attempt += 1) {
      const first = await page('settings', 100)
      if (!first.body) { status = first.status; continue }
      const revision = first.body.revision as number
      const rows = [...first.body.records as Row[]]
      const statuses = await Promise.all(recordKinds.filter((kind) => kind !== 'settings').map(async (kind) => {
        let after: number | null = 0
        while (after !== null) {
          const result = await page(kind, 100, revision, after)
          if (!result.body) return result.status
          rows.push(...result.body.records as Row[])
          after = result.body.nextCursor as number | null
        }
        return 200
      }))
      status = statuses.find((value) => value === 403) ?? statuses.find((value) => value !== 200) ?? 200
      if (status !== 200) continue
      try {
        const plain = rows.sort((a, b) => a.seq - b.seq).map(({ kind, id, planId, position, value }): RecordChange => ({ kind, id, ...(planId != null && { planId, position }), value }))
        const changedBy = new Map(rows.flatMap((row) => row.changedBy ? [[recordKey(row), row.changedBy] as const] : []))
        return { status: 200, revision, changedBy, records: new Map(plain.map((row) => [recordKey(row), row])), state: fromRecords(plain) }
      } catch {
        return { status: unreachable }
      }
    }
    return { status }
  }

  const permits = (changes: RecordChange[], saved = records) => !session.shoppingOnly || onlyChecksShopping(changes, (key) => saved.get(key)?.value)

  /** Everything an open conflict shows: the change and its base, beside who made the household's version. */
  const conflictWith = (loaded: Extract<Loaded, { status: 200; revision: number }>, base: AppStateV4): Partial<SharedSnapshot> => {
    const before = toRecords(base)
    const mine = new Set(snapshot.draft && changedRecords(before, toRecords(snapshot.draft)).map(recordKey))
    const theirs = changedRecords(before, loaded.records).map(recordKey)
    const shared = theirs.filter((key) => mine.has(key))
    const people = (shared.length ? shared : theirs).flatMap((key) => loaded.changedBy.get(key) ?? [])
    return { save: 'conflict', draft: snapshot.draft, base, changedBy: [...new Map(people.map((person) => [person.name, person])).values()] }
  }

  /** Handles a save that came after someone else's. True when the draft now goes on top of theirs and can be sent again. */
  const catchUp = async (mayRepeat: boolean): Promise<boolean> => {
    const base = fromRecords([...records.values()])
    const { revision } = snapshot
    const loaded = await load()
    if (loaded.status === 403) { revoke(); return false }
    const marksOnly = onlyMarksShopping(base, snapshot.draft!)
    if (!loaded.records) {
      // A shopping mark may well need no decision, so it waits to be sent again like any other lost connection.
      if (marksOnly) publish({ save: loaded.status === 401 ? 'signed-out' : 'failed' })
      else publish({ save: 'conflict', state: base, base, serverVersion: snapshot.serverVersion + 1, refreshFailed: true })
      return false
    }
    // The server also answers 409 for a few history rules. Nobody else saved, so retrying cannot help.
    if (loaded.revision === revision) { publish({ save: 'rejected' }); return false }
    const merged = marksOnly ? mergeShoppingMarks(base, snapshot.draft!, loaded.state) : undefined
    const changes = merged && changedRecords(loaded.records, toRecords(merged))
    if (!merged || !changes || !permits(changes, loaded.records) || !canSave(loaded.records, changes)) { showHousehold(loaded, conflictWith(loaded, base)); return false }
    epoch += 1
    showHousehold(loaded, { state: merged, draft: merged, save: mayRepeat ? 'pending' : 'failed' })
    return mayRepeat
  }

  const send = async () => {
    let catchUps = 0
    while (snapshot.draft) {
      if (!inFlight) {
        const changes = nextBatch(records, changedRecords(records, toRecords(snapshot.draft)))
        if (!changes.length) { publish({ save: 'saved', draft: undefined }); return }
        inFlight = { changes, body: JSON.stringify({ householdId: session.householdId, expectedRevision: snapshot.revision, idempotencyKey: crypto.randomUUID(), changes }) }
      }
      const { status, body } = await request('/api/records', inFlight.body)
      if (snapshot.access !== 'ready') return
      if (body) {
        for (const row of inFlight.changes) records.set(recordKey(row), row)
        inFlight = undefined
        catchUps = 0
        publish({ revision: body.revision as number })
      } else if (status === 403) revoke()
      else if (status === 409) { inFlight = undefined; catchUps += 1; if (!await catchUp(catchUps < maxCatchUps)) return }
      else if (status === 400 || status === 413) { inFlight = undefined; publish({ save: 'rejected' }); return }
      // The write may have landed. Keep its key so that a retry cannot apply it twice.
      else { publish({ save: status === 401 ? 'signed-out' : 'failed' }); return }
    }
  }

  const runRefresh = async (): Promise<boolean> => {
    if (snapshot.save === 'pending') await sending
    if (snapshot.save !== 'saved' && snapshot.save !== 'conflict') {
      // Keep the unsaved draft and its base, but still find out if access was removed.
      if ((await page('settings', 1)).status === 403) revoke()
      return false
    }
    const started = epoch
    if (snapshot.access === 'ready' && (snapshot.save === 'saved' || !snapshot.refreshFailed)) {
      const probe = await page('settings', 1, snapshot.revision)
      if (started !== epoch) return false
      if (probe.body) { if (snapshot.refreshFailed) publish({ refreshFailed: false }); return true }
      if (probe.status === 403) { revoke(); return false }
      if (probe.status !== 409) { publish({ refreshFailed: true }); return false }
    } else if (snapshot.access !== 'ready') publish({ access: 'loading' })
    const loaded = await load()
    if (started !== epoch) return false
    if (loaded.status === 403) { revoke(); return false }
    if (!loaded.records) {
      publish(snapshot.access === 'ready' ? { refreshFailed: true } : { access: loaded.status === 401 ? 'signed-out' : 'load-failed' })
      return false
    }
    showHousehold(loaded, snapshot.save === 'conflict' && snapshot.base ? conflictWith(loaded, snapshot.base) : {})
    return true
  }

  /** Loads, or checks for other people's changes. True when `state` is known to be current. */
  const refresh = (): Promise<boolean> => refreshing ??= runRefresh().finally(() => { refreshing = undefined })

  const accept = (next: AppStateV4, from: AppStateV4): CommitResult => {
    if (from !== snapshot.state) return { accepted: false, reason: 'stale' }
    if (!validSharedState(next)) return { accepted: false, reason: 'invalid' }
    const target = toRecords(next)
    if ([...toRecords(from).keys()].some((key) => !target.has(key))) return { accepted: false, reason: 'removal' }
    const changes = changedRecords(records, target)
    if (!permits(changes)) return { accepted: false, reason: 'shopping-only' }
    if (!canSave(records, changes)) return { accepted: false, reason: 'too-large' }
    const alreadySending = snapshot.save === 'pending'
    epoch += 1
    publish({ state: next, draft: next, base: undefined, changedBy: undefined, save: 'pending' })
    if (!alreadySending) sending = send()
    return { accepted: true }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    refresh,
    /** Uses this session's token from now on. It must be the same person and household. */
    renew: (next: HouseholdSession) => { getAccessToken = next.getAccessToken },

    /** Saves `next`, which must have been worked out from the `state` object passed as `from`. */
    commit(next: AppStateV4, from: AppStateV4): CommitResult {
      if (snapshot.access !== 'ready' || (snapshot.save !== 'saved' && snapshot.save !== 'pending')) return { accepted: false, reason: 'blocked' }
      return accept(next, from)
    },

    /** Whether the household has this record, as far as this device knows. A long change is saved in parts. */
    isSaved: (kind: RecordKind, id: string) => records.has(recordKey({ kind, id })),

    /** Waits for the save that is under way, and gives how it ended. */
    settled: () => new Promise<SharedSnapshot['save']>((resolve) => {
      const check = () => { if (snapshot.save !== 'pending') { listeners.delete(check); resolve(snapshot.save) } }
      listeners.add(check)
      check()
    }),

    /** Whether this person may save `next` over the household's version. */
    maySave: (next: AppStateV4) => permits(changedRecords(records, toRecords(next))),

    /** During a conflict, saves a change that was reviewed against the household's version, in place of the draft. */
    reapply(next: AppStateV4, from: AppStateV4): CommitResult {
      return snapshot.access === 'ready' && snapshot.save === 'conflict' && !snapshot.refreshFailed ? accept(next, from) : { accepted: false, reason: 'blocked' }
    },

    /** Repeats an uncertain save exactly, then picks up anything saved by others meanwhile. */
    async retry(): Promise<void> {
      if (snapshot.save !== 'failed' && snapshot.save !== 'signed-out') return
      epoch += 1
      publish({ save: 'pending' })
      await (sending = send())
      if (snapshot.draft) return
      // A check that began before the save only looked at access.
      await refreshing
      await refresh()
    },

    /** Drops the unsaved change and shows the household's version. False if that version could not be loaded. */
    async discardDraft(): Promise<boolean> {
      if (!snapshot.draft || snapshot.save === 'pending') return false
      const current = snapshot.save === 'rejected' || (snapshot.save === 'conflict' && !snapshot.refreshFailed)
      if (!current) {
        const started = epoch
        const loaded = await load()
        if (started !== epoch) return false
        if (loaded.status === 403) { revoke(); return true }
        if (!loaded.records) { publish({ refreshFailed: true }); return false }
        records = loaded.records
        publish({ revision: loaded.revision })
      }
      epoch += 1
      inFlight = undefined
      publish({ save: 'saved', state: fromRecords([...records.values()]), draft: undefined, base: undefined, changedBy: undefined, serverVersion: snapshot.serverVersion + 1, refreshFailed: false })
      return true
    },
  }
}
