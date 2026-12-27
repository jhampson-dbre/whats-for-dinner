import { useState, type FormEvent } from 'react'
import { callHouseholds, type Household, type Member } from './session'

type Props = { household: Household; notice?: string; unsaved: boolean; onRetry: () => Promise<void>; onSignOut: () => Promise<void> }
type Code = { name: string; code: string; expiresAt: string }

export function HouseholdBar({ household, notice, unsaved, onRetry, onSignOut }: Props) {
  const [leaving, setLeaving] = useState(false)
  const tabletMember = household.members.some((member) => member.user_id === household.userId && member.member_name)
  const leave = async () => {
    const warnings = [unsaved && 'Your last change is not saved yet and may be lost.', tabletMember && 'You will need a new code to use this tablet again.'].filter(Boolean)
    if (warnings.length && !window.confirm(`Sign out? ${warnings.join(' ')}`)) return
    setLeaving(true)
    await onSignOut()
    setLeaving(false)
  }
  return <header className="household-bar">
    {household.role === 'creator' && <Family household={household} onChanged={onRetry} />}
    {notice && <p role="alert">{notice} <button type="button" onClick={onRetry}>Try again</button></p>}
    <button type="button" disabled={leaving} onClick={leave}>{leaving ? 'Signing out…' : 'Sign out'}</button>
  </header>
}

function Family({ household, onChanged }: { household: Household; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState<Code>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    setCode(undefined)
    try { await action() } catch { setFailed(true) }
    await onChanged() // Even after a failure: the server may have finished before the connection dropped.
    setBusy(false)
  }
  const post = <T,>(action: string, body: object) => callHouseholds<T>('', { action, householdId: household.id, ...body })
  const connect = async (userId: string, memberName: string) =>
    setCode({ name: memberName, ...await post<Omit<Code, 'name'>>('create-tablet-code', { userId }) })
  const add = (event: FormEvent) => {
    event.preventDefault()
    void act(async () => {
      const { userId } = await post<{ userId: string }>('add-member', { name })
      setName('')
      await connect(userId, name.trim())
    })
  }
  const remove = (member: Member, label: string) => {
    if (window.confirm(`Remove ${label}? Their devices lose access to this household.`)) void act(() => post('revoke-member', { userId: member.user_id }))
  }

  return <details>
    <summary>Family</summary>
    <ul>
      {household.members.map((member) => {
        const { user_id: userId, member_name: memberName } = member
        const label = memberName ?? member.email
        return <li key={userId} className="actions">
          <span>{label}</span>
          {memberName && <button type="button" disabled={busy} aria-label={`Connect a tablet for ${label}`} onClick={() => void act(() => connect(userId, memberName))}>Connect a tablet</button>}
          {member.role === 'member' && <button type="button" disabled={busy} aria-label={`Remove ${label}`} onClick={() => remove(member, label)}>Remove</button>}
        </li>
      })}
    </ul>
    <form className="actions" onSubmit={add}>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={40} autoComplete="off" /></label>
      <button disabled={busy}>Add family member</button>
    </form>
    <div role="status">{code && <>
      <p>Code for {code.name}: <strong className="tablet-code">{code.code}</strong></p>
      <p>Works once, until {new Date(code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Open this app on the tablet and type it under “I have a code”.</p>
    </>}</div>
    {failed && <p role="alert">Couldn’t finish that. Check the list and try again.</p>}
  </details>
}
