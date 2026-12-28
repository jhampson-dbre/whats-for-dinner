import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useDiners } from '../ui/diners'
import { MemberNameForm } from './MemberName'
import { callHouseholds, nameMember, nameProblem, sameName, usesTabletCode, type Household, type Member } from './session'

type Code = { name: string; code: string; expiresAt: string }

/** Who can sign in. Only the person who set the household up can add or remove someone. */
export function SharedAccess({ household, onChanged }: { household: Household; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState<Code>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [naming, setNaming] = useState<string>()
  const [named, setNamed] = useState<string>()
  const diners = useDiners()
  // The form that had the focus is gone, so it goes back to the button that opened it.
  useEffect(() => { if (named && !busy) list.current?.querySelector<HTMLElement>(`[data-name="${named}"]`)?.focus() }, [named, busy])

  // The diner's current name, because the member list is not loaded again after a diner is renamed.
  const plainName = (member: Member) => diners?.find(({ id }) => id === member.diner_id)?.name ?? member.name
  /** A repeated name is numbered in joining order, as in the database. */
  const shownName = (member: Member) => {
    const alike = household.members.filter((other) => sameName(plainName(other), plainName(member))).indexOf(member)
    return alike > 0 ? `${plainName(member)} (${alike + 1})` : plainName(member)
  }

  const act = async (action: () => Promise<void>, explain: (error: unknown) => string = () => 'Couldn’t finish that. Check the list and try again.') => {
    setBusy(true)
    setNamed(undefined)
    setProblem('')
    setCode(undefined)
    try { await action() } catch (error) { setProblem(explain(error)) }
    await onChanged() // Even after a failure: the server may have finished before the connection dropped.
    setBusy(false)
  }
  const post = <T,>(action: string, body: object) => callHouseholds<T>('', { action, householdId: household.id, ...body })
  const connect = async (userId: string, memberName: string) =>
    setCode({ name: memberName, ...await post<Omit<Code, 'name'>>('create-tablet-code', { userId }) })
  const add = (event: FormEvent) => {
    event.preventDefault()
    if (household.members.some((member) => sameName(plainName(member), name))) { setProblem('Someone who signs in already has that name. Use a different one, so everyone can tell them apart.'); return }
    void act(async () => {
      const { userId } = await post<{ userId: string }>('add-member', { name })
      setName('')
      await connect(userId, name.trim())
    })
  }
  const remove = (member: Member, label: string) => {
    if (window.confirm(`Revoke access for ${label}?\n\nTheir devices can no longer open this household. Everything they saved stays, and the list of diners doesn’t change.`)) void act(() => post('revoke-member', { userId: member.user_id })).then(() => heading.current?.focus())
  }

  const rename = (userId: string, dinerId: string | null) => act(async () => { await nameMember(household, userId, dinerId); setNaming(undefined); setNamed(userId) }, nameProblem)

  const creator = household.role === 'creator'
  const adult = !usesTabletCode(household)
  return <section className="surface" aria-labelledby="access-heading">
    <h2 id="access-heading" tabIndex={-1} ref={heading}>Shared access</h2>
    <p className="small muted">These people can sign in. Anyone who uses a tablet code can look at everything and check off shopping. Everyone else can edit. {creator ? 'Family members join with a code you create, without an email.' : 'Only the person who set up the household can add or remove someone.'}{adult && ' Names here also show who changed something.'}</p>
    <ul className="action-list" ref={list}>
      {household.members.map((member) => {
        const { user_id: userId, member_name: memberName } = member
        const note = [userId === household.userId && 'You', member.role === 'creator' ? 'Set up this household' : memberName ? 'Family member with a tablet code' : 'Member'].filter(Boolean).join(' · ')
        const label = shownName(member)
        const close = () => { setProblem(''); setNaming(undefined); setNamed(userId) }
        if (diners && naming === userId) return <li key={userId}><MemberNameForm household={household} member={member} diners={diners} busy={busy} onSave={(dinerId) => void rename(userId, dinerId)} onCancel={close} /></li>
        const mayName = Boolean(diners?.length) && (creator || (adult && userId === household.userId))
        // A name can come from a diner, so this says which account it stands for.
        const account = adult && (memberName ? memberName !== label && `Added as ${memberName}` : member.email !== label && member.email)
        return <li key={userId}>
          <span><strong>{label}</strong><small>{[note, account].filter(Boolean).join(' · ')}</small></span>
          {(creator || mayName) && <span className="row-actions">
            {mayName && <button type="button" className="text-button" data-name={userId} disabled={busy} aria-label={`Change name for ${label}`} onClick={() => { setNamed(undefined); setNaming(userId) }}>Change name</button>}
            {creator && memberName && <button type="button" className="text-button" disabled={busy} aria-label={`Connect a tablet for ${label}`} onClick={() => void act(() => connect(userId, memberName))}>Connect a tablet</button>}
            {creator && member.role === 'member' && <button type="button" className="text-button" disabled={busy} aria-label={`Revoke access for ${label}`} onClick={() => remove(member, label)}>Revoke access</button>}
          </span>}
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
    {problem && <p role="alert">{problem}</p>}
  </section>
}
