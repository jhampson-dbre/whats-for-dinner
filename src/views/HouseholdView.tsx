import { useState, type FormEvent, type ReactNode } from 'react'
import { dinnerIssues, leftoverConsumer } from '../domain/dinnerIssues'
import { nameSentence, unusedNames, type GroceryName } from '../domain/groceryGroups'
import { recipesUsing, swapChecked, type Swap } from '../domain/swaps'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { fullDate } from '../ui/dates'
import { count, dinnerName } from './dinners'
import { SwapForm, type SwapDraft } from './Swaps'

type Diner = AppStateV4['household']['diners'][number]
type Restriction = AppStateV4['household']['hardRestrictions'][number]

/** Each one that saves returns whether it did, so that a form keeps what was typed when it did not. */
export type HouseholdActions = {
  onAddDiner: (name: string) => boolean
  onRenameDiner: (id: string, name: string) => boolean
  onRemoveDiner: (diner: Diner) => void
  onRestoreDiner: (diner: Diner) => void
  /** Without an id it is a new restriction. */
  onSaveRestriction: (restriction: { id?: string; label: string; dinerId?: string }) => boolean
  onRemoveRestriction: (restriction: Restriction) => void
  /** Without an id it is a new swap. */
  onSaveSwap: (swap: SwapDraft) => boolean
  onRemoveSwap: (swap: Swap) => void
  onRemoveName: (entry: GroceryName) => void
  onReviewMeal: (mealId: string) => void
  onPlan: () => void
  onFocus: (id: string) => void
}

function NameForm({ label, action, initial = '', onSave, onCancel, disabled }: { label: string; action: string; initial?: string; onSave: (name: string) => boolean; onCancel?: () => void; disabled?: boolean }) {
  const [name, setName] = useState(initial)
  const submit = (event: FormEvent) => { event.preventDefault(); if (onSave(name)) setName(initial) }
  return <form className="upkeep-form" onSubmit={submit}>
    <label>{label}<input autoFocus={Boolean(onCancel)} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <p className="actions"><button className={onCancel ? 'primary' : undefined} disabled={disabled}>{action}</button>{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}</p>
  </form>
}

function RestrictionForm({ diners, restriction, onSave, onCancel, disabled }: { diners: Diner[]; restriction?: Restriction; onSave: (label: string, dinerId?: string) => boolean; onCancel?: () => void; disabled?: boolean }) {
  const [label, setLabel] = useState(restriction?.label ?? '')
  const [dinerId, setDinerId] = useState(restriction?.dinerId ?? '')
  const offered = diners.filter((diner) => diner.active || diner.id === restriction?.dinerId)
  /** The chosen diner has been removed since, so someone has to choose again. */
  const gone = Boolean(dinerId) && !offered.some((diner) => diner.id === dinerId)
  const submit = (event: FormEvent) => { event.preventDefault(); if (onSave(label, dinerId || undefined)) { setLabel(''); setDinerId('') } }
  return <form className="upkeep-form" onSubmit={submit}>
    <label>{restriction ? 'Restriction' : 'Hard restriction'}<input autoFocus={Boolean(onCancel)} maxLength={160} value={label} onChange={(event) => setLabel(event.target.value)} /></label>
    <label>Applies to<select value={dinerId} onChange={(event) => setDinerId(event.target.value)}>{gone && <option value={dinerId}>Choose who</option>}<option value="">Everyone</option>{offered.map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}</select></label>
    <p className="small muted">Saving clears every compatibility confirmation, so each meal needs checking again before it is planned.</p>
    <p className="actions"><button className={onCancel ? 'primary' : undefined} disabled={disabled}>{restriction ? 'Save restriction' : 'Add restriction'}</button>{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}</p>
  </form>
}

export function HouseholdView({ state, access, data, actions }: {
  state: AppStateV4
  /** Who can sign in, when the app uses sign-in. */
  access?: ReactNode
  /** Copies of the saved data. */
  data: ReactNode
  actions: HouseholdActions
}) {
  const canEdit = useCanEdit()
  const [editing, setEditing] = useState<string>()
  const { diners, hardRestrictions, swaps = [], groceryNames = [] } = state.household
  const unused = unusedNames(state)
  const present = diners.filter((diner) => diner.active)
  const removed = diners.filter((diner) => !diner.active)
  const checks = state.plans.filter((plan) => plan.confirmed).flatMap((plan) => plan.slots.filter((slot) => dinnerIssues(state, plan, slot).includes('compatibility')))
  const stop = (id: string) => { setEditing(undefined); actions.onFocus(`edit-${id}`) }
  const row = (id: string, name: string, note: string, edit: string, onRemove: () => void, removeLabel: string) => <>
    <span><strong>{name}</strong><small>{note}</small></span>
    {canEdit && <span className="row-actions">
      <button className="text-button" id={`edit-${id}`} aria-label={`${edit} ${name}`} onClick={() => setEditing(id)}>{edit}</button>
      <button className="text-button" aria-label={removeLabel} onClick={onRemove}>Remove</button>
    </span>}
  </>
  return <>
    {canEdit && checks.length > 0 && <section className="alert" aria-labelledby="checks-heading">
      <h2 id="checks-heading">{count(checks.length, 'planned dinner needs', 'planned dinners need')} a compatibility check</h2>
      <p>Nothing has been replaced. Check each meal, or change the dinner in Plan.</p>
      <ul className="action-list">{[...new Set(checks.map((slot) => slot.mealId!))].map((mealId) => <li key={mealId}><span><strong>{dinnerName(state, { mealId })}</strong><small>{checks.filter((slot) => slot.mealId === mealId).map((slot) => `${fullDate(slot.date)}${leftoverConsumer(slot) ? ' (leftovers)' : ''}`).join(' · ')}</small></span><button aria-label={`Check ${dinnerName(state, { mealId })}`} onClick={() => actions.onReviewMeal(mealId)}>Check meal</button></li>)}</ul>
      <p><button className="text-button" onClick={actions.onPlan}>See them in Plan</button></p>
    </section>}
    <div className="section-grid">
      <section className="surface" aria-labelledby="diners-heading">
        <h2 id="diners-heading" tabIndex={-1}>Expected diners</h2>
        <p className="small muted">The people at the table. A diner doesn’t need to sign in.</p>
        {present.length > 0 && <ul className="action-list">{present.map((diner) => <li key={diner.id}>{editing === diner.id
          ? <NameForm key={diner.name} label={`New name for ${diner.name}`} action="Save name" initial={diner.name} onCancel={() => stop(diner.id)} onSave={(name) => { if (!actions.onRenameDiner(diner.id, name)) return false; stop(diner.id); return true }} />
          : row(diner.id, diner.name, 'Expected at dinner', 'Rename', () => actions.onRemoveDiner(diner), `Remove ${diner.name} from dinners`)}</li>)}</ul>}
        {canEdit && diners.length >= 20 && <p className="small">A household can have up to 20 diners, including removed ones who are on record.</p>}
        {canEdit && <NameForm label="Diner name" action="Add diner" onSave={actions.onAddDiner} disabled={diners.length >= 20} />}
        {removed.length > 0 && <details><summary>Removed diners ({removed.length})</summary>
          <ul className="action-list">{removed.map((diner) => <li key={diner.id}><span>{diner.name}</span>{canEdit && <button className="text-button" aria-label={`Add ${diner.name} back`} onClick={() => actions.onRestoreDiner(diner)}>Add back</button>}</li>)}</ul>
        </details>}
      </section>
      <section className="surface" aria-labelledby="restrictions-heading">
        <h2 id="restrictions-heading" tabIndex={-1}>Hard restrictions</h2>
        <p className="small muted">Never relaxed{canEdit ? '. The app can sort meals for you to check, but only you confirm them.' : ' or guessed.'}</p>
        {hardRestrictions.length > 0 && <ul className="action-list">{hardRestrictions.map((item) => {
          const diner = diners.find((person) => person.id === item.dinerId)
          return <li key={item.id}>{editing === item.id
            ? <RestrictionForm key={`${item.label}:${item.dinerId}`} diners={diners} restriction={item} onCancel={() => stop(item.id)} onSave={(label, dinerId) => { if (!actions.onSaveRestriction({ id: item.id, label, dinerId })) return false; stop(item.id); return true }} />
            : row(item.id, item.label, !item.dinerId ? 'Applies to everyone' : diner?.active ? `Applies to ${diner.name}` : `Not used while ${diner?.name} is removed`, 'Edit', () => actions.onRemoveRestriction(item), `Remove restriction ${item.label}`)}</li>
        })}</ul>}
        {canEdit && hardRestrictions.length >= 50 && <p className="small">A household can have up to 50 restrictions.</p>}
        {canEdit && <RestrictionForm diners={diners} onSave={(label, dinerId) => actions.onSaveRestriction({ label, dinerId })} disabled={hardRestrictions.length >= 50} />}
      </section>
    </div>
    <section className="surface swaps" aria-labelledby="swaps-heading">
      <h2 id="swaps-heading" tabIndex={-1}>Our swaps</h2>
      <p className="small muted">What you always use instead of what a recipe says. Recipes, the shopping list and meal sorting all follow it.{canEdit && ' To change one recipe only, open it and choose Swap an ingredient.'}</p>
      {swaps.length > 0 && <ul className="action-list">{swaps.map((swap) => <li key={swap.id}>{editing === swap.id
        ? <SwapForm key={JSON.stringify(swap)} state={state} start={swap} onCancel={() => stop(swap.id)} onSave={(next) => { if (!actions.onSaveSwap(next)) return false; stop(swap.id); return true }} />
        : row(swap.id, swap.use, [`Instead of ${swap.from}`, ...(swap.avoid ? [`not ${swap.avoid}`] : []), count(recipesUsing(state, swap).length, 'recipe'), ...(swapChecked(state, swap) ? [] : ['not checked for your hard restrictions yet'])].join(' · '), 'Edit', () => actions.onRemoveSwap(swap), `Remove swap ${swap.use}`)}</li>)}</ul>}
      {canEdit && <details><summary>Add a swap</summary><SwapForm state={state} onSave={actions.onSaveSwap} /></details>}
    </section>
    {(canEdit || groceryNames.length > 0) && <section className="surface swaps" aria-labelledby="grocery-names-heading">
      <h2 id="grocery-names-heading" tabIndex={-1}>Shopping list names</h2>
      <p className="small muted">Recipes can use different words for one thing to buy.{canEdit && ' When the shopping list has something twice, or puts two things together that are not the same, change it there. What you change is kept here.'}</p>
      {groceryNames.length > 0 && <ul className="action-list">{groceryNames.map((entry) => <li key={entry.id}><span>{nameSentence(entry)}{unused.includes(entry) && <small>Not used now, because of your hard restrictions.</small>}</span>{canEdit && <button className="text-button" aria-label={`Remove ${nameSentence(entry)}`} onClick={() => actions.onRemoveName(entry)}>Remove</button>}</li>)}</ul>}
    </section>}
    {access}
    <section className="surface" aria-labelledby="data-heading"><h2 id="data-heading">Copies of your data</h2>{data}</section>
  </>
}
