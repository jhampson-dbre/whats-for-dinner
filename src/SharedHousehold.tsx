import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { changedRecords, toRecords, type RecordChange } from './state/records'
import type { AppStateV4 } from './state/schema'
import { createSharedHousehold, type HouseholdSession, type SharedHousehold as Household, type SharedSnapshot } from './state/sharedHousehold'

export type Shared = { household: Household; snapshot: SharedSnapshot & { state: AppStateV4 } }

/** Loads one household and keeps it current. Mount it once per signed-in person and household. */
export function SharedHousehold({ session, access, children }: { session: HouseholdSession; access?: ReactNode; children: (shared: Shared) => ReactNode }) {
  const [{ household, onUnsaved }] = useState(() => ({ household: createSharedHousehold(session), onUnsaved: session.onUnsaved }))
  const snapshot = useSyncExternalStore(household.subscribe, household.getSnapshot)
  const unsaved = Boolean(snapshot.draft)

  // The parent may pass a new session object with a renewed token at any time.
  // Once this screen is gone, its store gets no more tokens, so nothing it had queued is sent later.
  useEffect(() => {
    household.renew(session)
    return () => household.renew({ ...session, getAccessToken: async () => null })
  }, [household, session])
  useEffect(() => {
    if (!unsaved) return
    onUnsaved?.('unsaved')
    return () => {
      // Still there means this screen is being removed. Losing access also clears it.
      const { draft, access } = household.getSnapshot()
      onUnsaved?.(draft || access === 'revoked' ? 'lost' : 'settled')
    }
  }, [household, onUnsaved, unsaved])
  useEffect(() => {
    void household.refresh()
    const onReturn = () => { if (document.visibilityState === 'visible' && household.getSnapshot().access === 'ready') void household.refresh() }
    // An unsaved change is held only in memory.
    const onLeave = (event: BeforeUnloadEvent) => { if (household.getSnapshot().draft) event.preventDefault() }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [household])

  if (snapshot.access === 'ready' && snapshot.state) return children({ household, snapshot: { ...snapshot, state: snapshot.state } })
  return (
    <main className="shell">
      <h1>What’s for dinner?</h1>
      <p role="status">{{
        loading: 'Loading your household…', ready: 'Loading your household…',
        'load-failed': 'Your household could not be loaded.',
        'signed-out': 'Sign in again to see your household.',
        revoked: 'You no longer have access to this household. Ask the person who set it up to invite you again.',
      }[snapshot.access]}</p>
      {snapshot.access !== 'loading' && <button onClick={() => void household.refresh()}>Try again</button>}
      {/* A lost tablet can still be shut out while the records cannot be read. */}
      {snapshot.access === 'load-failed' && access}
    </main>
  )
}

function describe(row: RecordChange, draft: AppStateV4): string {
  const value = row.value as { name?: string; title?: string; date?: string }
  const planDates = draft.plans.find((plan) => plan.id === (row.planId ?? row.id))?.slots.map((slot) => slot.date)
  switch (row.kind) {
    case 'settings': return 'Household settings'
    case 'meal': return `Meal: ${value.name}`
    case 'recipe': return `Recipe: ${value.title}`
    case 'slot': return `Dinner on ${value.date}`
    case 'shopping-item': case 'shopping-trip': return `Shopping for the week of ${planDates?.[0]}`
    case 'plan': case 'repair': return `Plan for the week of ${planDates?.[0]}`
    case 'outcome': case 'leftover-lot': return 'Dinner feedback'
  }
}

const people = (changedBy: SharedSnapshot['changedBy']) => changedBy?.length
  ? new Intl.ListFormat('en').format(changedBy.map(({ name, self }) => self ? 'You, on another device,' : name)) : 'Someone else'

export function SharedSaveStatus({ shared: { household, snapshot }, blocked, onDropped }: { shared: Shared; blocked: number; onDropped: () => void }) {
  const { save, base, draft, changedBy, refreshFailed } = snapshot
  const alert = useRef<HTMLDivElement>(null)
  // The page is long. Bring the notice into view, or an edit further down would just seem to vanish.
  useEffect(() => { alert.current?.focus() }, [save, blocked])
  const drop = () => { void household.discardDraft().then((dropped) => { if (dropped) onDropped() }) }
  if (save === 'saved' || save === 'pending') return (
    <p className="save-status" aria-live="polite"><span>{save === 'saved' ? 'Saved for your household.' : 'Saving for your household…'}</span>{refreshFailed && <span> The last check for updates failed.</span>} <button disabled={save === 'pending'} onClick={() => void household.refresh()}>Check for updates</button></p>
  )
  return (
    <div className="save-alert" role="alert" tabIndex={-1} ref={alert}>
      {save === 'conflict' ? <>
        <p>{people(changedBy)} changed your household first, so your change was not saved.{!refreshFailed && ' The household’s version is shown below.'} Your unsaved change:</p>
        <ul>{base && draft && [...new Set(changedRecords(toRecords(base), toRecords(draft)).map((row) => describe(row, draft)))].map((label) => <li key={label}>{label}</li>)}</ul>
      </> : <p>{save === 'rejected' ? 'Your last change cannot be saved as it is.' : save === 'signed-out' ? 'Your last change is not saved yet, because your sign-in was not accepted. Signing out loses it, so try saving again first.' : 'Your last change is not saved yet.'} Finish with it before you change anything else.</p>}
      {refreshFailed && <p>The household’s latest version could not be loaded.</p>}
      <p className="actions">
        {(save === 'failed' || save === 'signed-out') && <button onClick={() => void household.retry()}>Try saving again</button>}
        <button onClick={drop}>{save === 'conflict' ? 'Use the household’s version' : 'Drop this change'}</button>
      </p>
    </div>
  )
}
