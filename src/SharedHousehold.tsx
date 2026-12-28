import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { localToday } from './ui/dates'
import { reapplyChange, type Reapplied } from './domain/unsavedChange'
import type { AppStateV4 } from './state/schema'
import { createSharedHousehold, type HouseholdSession, type SharedHousehold as Household, type SharedSnapshot } from './state/sharedHousehold'
import { SaveConflict } from './views/SaveConflict'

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
    // A retry repeats the same write, so it is safe without asking.
    const onOnline = () => { const { access, save } = household.getSnapshot(); if (save === 'failed') void household.retry(); else if (access === 'ready' || access === 'load-failed') void household.refresh() }
    // An unsaved change is held only in memory.
    const onLeave = (event: BeforeUnloadEvent) => { if (household.getSnapshot().draft) event.preventDefault() }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('online', onOnline)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [household])

  if (snapshot.access === 'ready' && snapshot.state) return children({ household, snapshot: { ...snapshot, state: snapshot.state } })
  const { title, text, action } = notReady[snapshot.access]
  // Starting over checks the sign-in again, and that screen takes a new code. Nothing is left here to lose.
  const again = () => { if (snapshot.access === 'revoked') window.location.reload(); else void household.refresh() }
  return (
    <main className="shell">
      <h1>{title}</h1>
      <div className="empty-state">
        <p role="status">{text}</p>
        {action && <button className="primary" onClick={again}>{action}</button>}
      </div>
      {/* A lost tablet can still be shut out while the records cannot be read. */}
      {snapshot.access === 'load-failed' && access}
    </main>
  )
}

const loading = { title: 'What’s for dinner?', text: 'Loading your household…', action: undefined }
const notReady = {
  loading, ready: loading,
  'load-failed': { title: 'Can’t load your household', text: 'Your household could not be loaded. Nothing saved is lost. Check the internet connection, then try again.', action: 'Try again' },
  'signed-out': { title: 'Sign in again', text: 'Sign in again to see your household.', action: 'Try again' },
  revoked: { title: 'Your access has ended', text: 'You no longer have access to this household, so nothing from it is shown here. Ask the person who set it up for a new code.', action: 'I have a new code' },
}

const people = (changedBy: SharedSnapshot['changedBy']) => changedBy?.length
  ? new Intl.ListFormat('en').format(changedBy.map(({ name, self }) => self ? 'you on another device' : name)) : 'someone else'

const unsavedText = {
  failed: 'Your last change is not saved yet. It is kept here while the app stays open, and is tried again when this device is back online.',
  'signed-out': 'Your last change is not saved yet, because your sign-in was not accepted. Signing out loses it, so try saving again first.',
  rejected: 'Your last change cannot be saved as it is.',
}

export function SharedSaveStatus({ shared: { household, snapshot }, blocked, onDropped, onReapplied }: { shared: Shared; blocked: number; onDropped: () => void; onReapplied: () => void }) {
  const { save, state, base, draft, changedBy, refreshFailed } = snapshot
  const [refused, setRefused] = useState<AppStateV4>()
  const alert = useRef<HTMLDivElement>(null)
  // The page is long. Bring the notice into view, or an edit further down would just seem to vanish.
  useEffect(() => { alert.current?.focus() }, [save, blocked])
  const drop = () => { void household.discardDraft().then((dropped) => { if (dropped) onDropped() }) }
  const compared = save === 'conflict' && !refreshFailed && base && draft ? { base, draft } : undefined
  const merged = compared && reapplyChange(compared.base, compared.draft, state, localToday())
  const reapplied: Reapplied | undefined = merged?.kind === 'ready' && !household.maySave(merged.next) ? { kind: 'redo', reason: 'This was changed in a way that only a grown-up can change back.' } : merged
  if (save === 'saved' || save === 'pending') return (
    <p className="save-status" aria-live="polite"><span>{save === 'saved' ? 'Saved for your household.' : 'Saving for your household…'}</span>{refreshFailed && <span> The last check for updates failed.</span>} <button disabled={save === 'pending'} onClick={() => void household.refresh()}>Check for updates</button></p>
  )
  return (
    <div className={`save-alert${compared ? ' conflict' : ''}`} role="alert" tabIndex={-1} ref={alert}>
      {compared && reapplied ? <SaveConflict who={people(changedBy)} {...compared} current={state} reapplied={reapplied} refused={refused === state} onKeep={drop}
        onReapply={() => { if (reapplied.kind === 'ready') { if (household.reapply(reapplied.next, state).accepted) onReapplied(); else setRefused(state) } }} /> : <>
        <p>{save === 'conflict' ? 'Someone else changed your household first, so your change was not saved.' : `${unsavedText[save]} Finish with it before you change anything else.`}</p>
        {refreshFailed && <p>The household’s latest version could not be loaded.</p>}
        <p className="actions">
          {save === 'conflict' && <button onClick={() => void household.refresh()}>Load the latest version</button>}
          {(save === 'failed' || save === 'signed-out') && <button onClick={() => void household.retry()}>Try saving again</button>}
          <button onClick={drop}>{save === 'conflict' ? 'Use the household’s version' : 'Drop this change'}</button>
        </p>
      </>}
    </div>
  )
}
