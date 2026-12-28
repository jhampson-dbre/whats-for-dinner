import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { HouseholdBar } from './HouseholdBar'
import { SharedAccess } from './SharedAccess'
import { accessTokenFor, connectWithCode, emailSignInLink, loadHousehold, SessionError, signOut, supabase, usesTabletCode, type Household } from './session'
import type { HouseholdSession } from '../state/sharedHousehold'
import '../app.css'

type State = { notice?: string } & (
  | { status: 'loading' | 'signed-out' | 'offline' | 'no-household' }
  | { status: 'ready'; household: Household }
)

const ended = 'You’ve been signed out.'
// Auth returns a failed emailed link here with the reason in the URL fragment.
const deadLink = () => new URLSearchParams(window.location.hash.slice(1)).has('error') ? 'That sign-in link has expired or was already used. Send a new one.' : undefined
const unreachable = 'Can’t connect. Check the internet connection and try again.'
/** Longer than a normal start. auth-js keeps retrying an expired session for about half a minute before it reports a failure. */
const slowAfterMs = 5_000

/** `access` shows who can sign in, for the app to place. */
type Children = (household?: HouseholdSession, access?: ReactNode) => ReactNode

/** Opens the app with the signed-in household, or without one when sign-in is not configured. */
export default function SessionGate({ children }: { children: Children }) {
  return supabase ? <Gate auth={supabase.auth}>{children}</Gate> : children()
}

function Gate({ auth, children }: { auth: NonNullable<typeof supabase>['auth']; children: Children }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const latest = useRef(0)
  const userId = useRef<string | null | undefined>(null) // null until the first check finishes
  const leaving = useRef(false)
  const [unsaved, setUnsaved] = useState(false)
  const [lost, setLost] = useState(false)

  const onUnsaved = useCallback((change: 'unsaved' | 'settled' | 'lost') => {
    setUnsaved(change === 'unsaved')
    if (change === 'lost') setLost(true)
  }, [])

  const check = useCallback(async () => {
    const turn = ++latest.current
    let next: State
    try {
      const household = await loadHousehold()
      next = household ? { status: 'ready', household } : { status: 'no-household' }
    } catch (error) {
      next = error instanceof SessionError && error.kind === 'signed-out'
        ? { status: 'signed-out', notice: error.ended ? ended : deadLink() } : { status: 'offline' }
    }
    if (turn !== latest.current) return
    userId.current = next.status === 'ready' ? next.household.userId : next.status === 'offline' ? userId.current ?? undefined : undefined
    // Once the app is open, a connection problem must not discard what someone is typing.
    setState((previous) => next.status === 'offline' && previous.status === 'ready' ? { ...previous, notice: 'Can’t connect. Check the internet connection and try again in a minute.' } : next)
  }, [])

  useEffect(() => {
    // Supabase calls inside this callback can deadlock, so it only starts a separate check.
    const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        latest.current++
        userId.current = undefined
        setState({ status: 'signed-out', notice: leaving.current ? undefined : ended })
      } else if (event === 'SIGNED_IN' && userId.current !== null && session?.user.id !== userId.current) {
        // Someone else signed in, perhaps in another tab. Remove the last person's household before anything can fail.
        if (userId.current) {
          latest.current++
          setState({ status: 'loading' })
        }
        setTimeout(check)
      }
    })
    const recheck = () => { if (document.visibilityState === 'visible' && userId.current) void check() }
    document.addEventListener('visibilitychange', recheck)
    void check()
    return () => {
      subscription.unsubscribe()
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [auth, check])

  const leave = async () => {
    leaving.current = true
    const result = await signOut().catch(() => 'failed' as const)
    leaving.current = false
    if (result === 'failed') setState((previous) => ({ ...previous, notice: 'Couldn’t sign out. Check the internet connection and try again.' }))
    else {
      latest.current++
      userId.current = undefined
      setState({ status: 'signed-out', notice: result === 'local' ? 'Signed out on this device, but the server couldn’t be reached to confirm it.' : undefined })
    }
  }

  // Kept apart from the other notices, which later checks replace, so that it stays until someone has read it.
  const lostNotice = lost && <p role="alert">The last change made here may not have been saved. Check it before you carry on. <button type="button" onClick={() => setLost(false)}>OK</button></p>

  if (state.status === 'ready') return <Fragment key={state.household.userId}>
    <HouseholdBar household={state.household} notice={state.notice} unsaved={unsaved} onRetry={check} onSignOut={leave} />
    {lostNotice}
    {children({ householdId: state.household.id, shoppingOnly: usesTabletCode(state.household), getAccessToken: accessTokenFor(state.household.userId), onUnsaved }, <SharedAccess household={state.household} onChanged={check} />)}
  </Fragment>

  return <main className="shell">
    {state.status === 'loading' || state.status === 'offline' ? <Connecting failed={state.status === 'offline'} /> : <h1>What’s for dinner?</h1>}
    {state.status === 'no-household' && <p>This account or tablet isn’t connected to a household. Ask the person who set up the household for a code.</p>}
    {state.notice && <p role="alert">{state.notice}</p>}
    {lostNotice}
    {(state.status === 'signed-out' || state.status === 'no-household') && <CodeForm onConnected={check} />}
    {state.status === 'signed-out' && <EmailForm />}
    {state.status === 'no-household' && <button type="button" onClick={leave}>Sign out</button>}
  </main>
}

/** Only changes what is shown: a slow check goes on, and still opens the app if it succeeds late. */
function Connecting({ failed }: { failed: boolean }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), slowAfterMs)
    return () => clearTimeout(timer)
  }, [])
  // Until the check ends, it is not known whether this device is signed in.
  return <>
    <h1>{failed ? 'Can’t connect' : slow ? 'Can’t connect yet' : 'What’s for dinner?'}</h1>
    <p role="status">{failed ? 'Check the internet connection. This device is still signed in.'
      : slow ? 'Check the internet connection. Still trying: the app opens by itself once it connects. Waiting won’t sign this device out.' : 'Connecting…'}</p>
    {/* auth-js caches a failed refresh for a minute; a reload clears it. */}
    {(failed || slow) && <button type="button" onClick={() => window.location.reload()}>Try again</button>}
  </>
}

function CodeForm({ onConnected }: { onConnected: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await connectWithCode(code)
      await onConnected()
    } catch (failure) {
      setError(failure instanceof SessionError && failure.kind === 'invalid' ? 'That code didn’t work or has expired. Ask for a new one.' : unreachable)
    }
    setBusy(false)
  }
  return <section>
    <h2>I have a code</h2>
    <form className="actions" onSubmit={submit}>
      <label>Code<input className="tablet-code" value={code} onChange={(event) => setCode(event.target.value)} required maxLength={20} size={10} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} /></label>
      <button disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </section>
}

function EmailForm() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'sent' | 'failed'>()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setResult(undefined)
    setResult(await emailSignInLink(email.trim()).then(() => 'sent' as const, () => 'failed' as const))
    setBusy(false)
  }
  return <section>
    <h2>Use my email</h2>
    <form className="actions" onSubmit={submit}>
      <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
      <button disabled={busy}>Email me a sign-in link</button>
    </form>
    {result === 'sent' && <p role="status">Check your email for the sign-in link, and open it on this device.</p>}
    {result === 'failed' && <p role="alert">Couldn’t send the email. Wait a minute and try again.</p>}
  </section>
}
