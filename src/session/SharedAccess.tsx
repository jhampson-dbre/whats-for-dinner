import { useRef, useState, type FormEvent } from 'react'
import { callHouseholds, type Household, type Member } from './session'

type Code = { name: string; code: string; expiresAt: string }

/** Who can sign in. Only the person who set the household up can change it. */
export function SharedAccess({ household, onChanged }: { household: Household; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState<Code>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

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
    if (window.confirm(`Revoke access for ${label}?\n\nTheir devices can no longer open this household. Everything they saved stays, and the list of diners doesn’t change.`)) void act(() => post('revoke-member', { userId: member.user_id })).then(() => heading.current?.focus())
  }

  const creator = household.role === 'creator'
  return <section className="surface" aria-labelledby="access-heading">
    <h2 id="access-heading" tabIndex={-1} ref={heading}>Shared access</h2>
    <p className="small muted">These people can sign in. Anyone who uses a tablet code can look at everything and check off shopping. Everyone else can edit. {creator ? 'Family members join with a code you create, without an email.' : 'Only the person who set up the household can add or remove someone.'}</p>
    <ul className="action-list">
      {household.members.map((member) => {
        const { user_id: userId, member_name: memberName } = member
        const note = [userId === household.userId && 'You', member.role === 'creator' ? 'Set up this household' : memberName ? 'Family member with a tablet code' : 'Member'].filter(Boolean).join(' · ')
        const label = memberName ?? member.email
        return <li key={userId}>
          <span><strong>{label}</strong><small>{note}</small></span>
          {creator && <span className="row-actions">{memberName && <button type="button" className="text-button" disabled={busy} aria-label={`Connect a tablet for ${label}`} onClick={() => void act(() => connect(userId, memberName))}>Connect a tablet</button>}{member.role === 'member' && <button type="button" className="text-button" disabled={busy} aria-label={`Revoke access for ${label}`} onClick={() => remove(member, label)}>Revoke access</button>}</span>}
        </li>
      })}
    </ul>
    {creator && <form className="actions" onSubmit={add}>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={40} autoComplete="off" /></label>
      <button disabled={busy}>Add family member</button>
    </form>}
    <div role="status">{code && <>
      <p>Code for {code.name}: <strong className="tablet-code">{code.code}</strong></p>
      <p>Works once, until {new Date(code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Open this app on the tablet and type it under “I have a code”.</p>
    </>}</div>
    {failed && <p role="alert">Couldn’t finish that. Check the list and try again.</p>}
  </section>
}
