import { useId, useState, type FormEvent } from 'react'
import { restrictionLabels, swapChecked, type LineSwap, type ShownLine, type Swap } from '../domain/swaps'
import type { AppStateV4 } from '../state/schema'
import { restrictionsText } from './dinners'

export type SwapDraft = Omit<Swap, 'id'> & { id?: string }

/** An ingredient as the household makes it. What the recipe says, and what not to buy, stay in sight. */
export function IngredientText({ line }: { line: ShownLine }) {
  return <>{line.text}{line.avoid.length > 0 && <> <span className="badge warning">Not {line.avoid.join(' or ')}</span></>}{line.was && <small className="muted swapped">The recipe says {line.was}</small>}</>
}

function Checked({ state, checked, onChange }: { state: AppStateV4; checked: boolean; onChange: (checked: boolean) => void }) {
  const restrictions = restrictionsText(state)
  return restrictions ? <label className="check-label"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>I have checked that this is fine for our hard restrictions: {restrictions}.</span></label> : null
}

type Text = { value: string; onChange: (value: string) => void }
function Field({ label, hint, max = 160, focus, value, onChange }: Text & { label: string; hint: string; max?: number; focus?: boolean }) {
  const id = useId()
  return <div><label>{label}<input autoFocus={focus} aria-describedby={id} maxLength={max} value={value} onChange={(event) => onChange(event.target.value)} /></label><small id={id} className="muted">{hint}</small></div>
}
const Avoid = (props: Text) => <Field label="Don’t buy (optional)" hint="A brand that is easy to pick up by mistake. The shopping list warns about it." {...props} />

/** Something the household always uses instead. `onSave` returns whether it was saved. */
export function SwapForm({ state, start, onSave, onCancel }: { state: AppStateV4; start?: Partial<SwapDraft>; onSave: (swap: SwapDraft) => boolean; onCancel?: () => void }) {
  const [from, setFrom] = useState(start?.from ?? '')
  const [use, setUse] = useState(start?.use ?? '')
  const [avoid, setAvoid] = useState(start?.avoid ?? '')
  const known = Boolean(start?.id) && swapChecked(state, start!)
  /** What the person ticked for. Another product or another restriction asks again. */
  const labels = restrictionLabels(state)
  const about = JSON.stringify([use.trim(), labels])
  const [checkedFor, setCheckedFor] = useState(known ? about : undefined)
  const checked = checkedFor === about
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (onSave({ ...(start?.id && { id: start.id }), from, use, avoid, ...(checked && { checkedFor: labels }) })) { setFrom(''); setUse(''); setAvoid(''); setCheckedFor(undefined) }
  }
  return <form className="upkeep-form" onSubmit={submit}>
    <Field label="When a recipe says" hint="Put a comma between different names for it." focus={Boolean(onCancel)} value={from} onChange={setFrom} />
    <Field label="We always use" hint="Name the exact product if the brand matters. Leave out the amount." value={use} onChange={setUse} />
    <Avoid value={avoid} onChange={setAvoid} />
    <Checked state={state} checked={checked} onChange={(next) => setCheckedFor(next ? about : undefined)} />
    <p className="actions"><button className={onCancel ? 'primary' : undefined}>{start?.id ? 'Save swap' : 'Add swap'}</button>{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}</p>
  </form>
}

/** Changes one line of one recipe. */
export function LineForm({ state, line, start, onSave, onCancel }: { state: AppStateV4; line: string; start?: LineSwap; onSave: (swap: LineSwap) => boolean; onCancel: () => void }) {
  const [use, setUse] = useState(line)
  const [avoid, setAvoid] = useState(start?.avoid ?? '')
  const labels = restrictionLabels(state)
  const about = JSON.stringify([use.trim(), labels])
  const [checkedFor, setCheckedFor] = useState(start?.checkedFor && swapChecked(state, start) ? about : undefined)
  const checked = checkedFor === about
  return <form className="upkeep-form" onSubmit={(event) => { event.preventDefault(); onSave({ use, avoid, ...(checked && { checkedFor: labels }) }) }}>
    <label>We use, with the amount<input autoFocus maxLength={2048} value={use} onChange={(event) => setUse(event.target.value)} /></label>
    <Avoid value={avoid} onChange={setAvoid} />
    <Checked state={state} checked={checked} onChange={(next) => setCheckedFor(next ? about : undefined)} />
    <p className="actions"><button className="primary">Save for this recipe</button><button type="button" onClick={() => onSave({})}>Leave it out</button><button type="button" onClick={onCancel}>Cancel</button></p>
  </form>
}
