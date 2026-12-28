import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { addOwnDiner, loadDiners, nameMember, nameProblem, sameName, SessionError, type Diner, type Household, type Member } from './session'

/** Diners nobody else who signs in is linked to, whether or not they are expected at dinner. */
const free = (household: Household, member: Member, diners: Diner[]) =>
  diners.filter((diner) => !household.members.some((other) => other.user_id !== member.user_id && other.diner_id === diner.id))

/** Changes which diner someone is. New diners are added in the list of diners. */
export function MemberNameForm({ household, member, diners, busy, onSave, onCancel }: {
  household: Household
  member: Member
  diners: Diner[]
  busy: boolean
  onSave: (dinerId: string | null) => void
  onCancel: () => void
}) {
  const offered = free(household, member, diners)
  const [chosen, setChosen] = useState(offered.find((diner) => diner.id === member.diner_id)?.id ?? '')
  const submit = (event: FormEvent) => { event.preventDefault(); onSave(chosen || null) }
  return <form className="upkeep-form" onSubmit={submit}>
    <label>{member.user_id === household.userId ? 'Which diner are you?' : `Which diner is ${member.name}?`}<select autoFocus required={!member.member_name} value={chosen} onChange={(event) => setChosen(event.target.value)}>
      {(member.member_name || !chosen) && <option value="">{member.member_name ? `No diner, use “${member.member_name}”` : 'Choose one'}</option>}
      {offered.map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}
    </select></label>
    <p className="small muted">Someone who isn’t listed? Add them as a diner first.</p>
    <p className="actions"><button className="primary" disabled={busy}>Save name</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></p>
  </form>
}

const someoneNew = 'new'

function WhoAreYou({ household, member, diners, busy, onSave }: { household: Household; member: Member; diners: Diner[]; busy: boolean; onSave: (find: () => Promise<string>) => void }) {
  const offered = free(household, member, diners)
  const [picked, setChosen] = useState('')
  // Someone else may have become the chosen diner since.
  const chosen = !offered.length || picked === someoneNew ? someoneNew : offered.some((diner) => diner.id === picked) ? picked : ''
  const [name, setName] = useState('')
  const [often, setOften] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSave(async () => {
      if (chosen !== someoneNew) return chosen
      // Checked first, or a diner would be added that this person then cannot be.
      if (household.members.some((other) => other !== member && sameName(other.name, name))) throw new SessionError('taken')
      return addOwnDiner(household.id, name, often === 'most')
    })
  }
  return <form className="upkeep-form" onSubmit={submit}>
    {offered.length > 0 && <label>Which diner are you?<select required value={chosen} onChange={(event) => setChosen(event.target.value)}>
      <option value="">Choose one</option>
      {offered.map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}
      <option value={someoneNew}>I’m not listed yet</option>
    </select></label>}
    {chosen === someoneNew && <>
      <label>Your name<input value={name} onChange={(event) => setName(event.target.value)} required pattern=".*\S.*" maxLength={160} autoComplete="given-name" /></label>
      <label>How often do you eat dinner here?<select required value={often} onChange={(event) => setOften(event.target.value)}>
        <option value="">Choose one</option>
        <option value="most">Most nights</option>
        <option value="sometimes">Only sometimes</option>
      </select></label>
      {often === 'sometimes' && <p className="small muted">You won’t be counted at dinner until someone adds you under Household.</p>}
    </>}
    <p className="actions"><button className="primary" disabled={busy}>Continue</button></p>
  </form>
}

/** Asked once, before an adult can change anything. */
export function AskName({ household, onNamed }: { household: Household; onNamed: () => Promise<void> }) {
  const [diners, setDiners] = useState<Diner[] | 'failed'>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const load = useCallback(() => loadDiners(household.id).then(setDiners, () => setDiners('failed')), [household.id])
  useEffect(() => { void load() }, [load])
  const save = async (find: () => Promise<string>) => {
    setBusy(true)
    setProblem('')
    try { await nameMember(household, household.userId, await find()) } catch (error) { setProblem(nameProblem(error)); await loadDiners(household.id).then(setDiners, () => undefined) }
    await onNamed() // Even after a failure: the server may have finished before the connection dropped.
    setBusy(false)
  }
  return <main className="shell">
    <h1>Who are you?</h1>
    <p>When you change something, your household sees your name, so they know who to ask.</p>
    {diners === undefined && <p role="status">Loading your household’s diners…</p>}
    {diners === 'failed' && <p role="alert">Couldn’t load your household’s diners. Check the internet connection. <button type="button" onClick={() => { setDiners(undefined); void load() }}>Try again</button></p>}
    {Array.isArray(diners) && <WhoAreYou household={household} member={household.members.find((member) => member.user_id === household.userId)!} diners={diners} busy={busy} onSave={(find) => void save(find)} />}
    {problem && <p role="alert">{problem}</p>}
  </main>
}
