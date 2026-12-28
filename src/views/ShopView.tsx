import { useState } from 'react'
import { groceryGroups, nameText, type GroceryGroup } from '../domain/groceryGroups'
import { dinnersMissingIngredients, shoppingHistory, shoppingList, stillUnavailable, type RowStatus, type ShoppingRow, type TripRecord } from '../domain/shoppingList'
import { shownGrocery } from '../domain/swaps'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { fullDate, shortWeekday, weekday, localToday } from '../ui/dates'
import { WeekChoice } from './controls'
import { count, dinnerName, dinnerTitle, type Plan } from './dinners'

const statusText: Record<RowStatus, string> = { open: 'Unchecked', checked: 'Checked', 'partly-checked': 'Partly checked', unavailable: 'Unavailable', 'rest-unavailable': 'Partly checked, rest unavailable' }
const isUnavailable = ({ status }: { status: RowStatus }) => status === 'unavailable' || status === 'rest-unavailable'

export type ShopActions = {
  onMark: (ids: string[], availability: 'available' | 'unavailable' | 'skipped') => void
  onPerishable: (ids: string[], perishable: boolean) => void
  /** Lists the first of two items as the second. Returns whether it did. */
  onCombine: (from: GroceryGroup, into: GroceryGroup) => boolean
  onListSeparately: (name: GroceryGroup['names'][number], group: GroceryGroup) => void
  onConfirm: () => void
  onChange: (slotId: string) => void
}

function GroceryItem({ state, plan, group, actions }: { state: AppStateV4; plan: Plan; group: GroceryGroup; actions: ShopActions }) {
  const canEdit = useCanEdit()
  const { label, title, amount, was, avoid, own, lines, names } = group
  const several = group.rows.length > 1
  const checked = group.status === 'checked'
  const partly = group.status === 'partly-checked' || group.status === 'rest-unavailable'
  const have = lines.filter((line) => line.checked)
  /** What went into a dinner that is over is not there any more. */
  const left = have.filter((line) => { const slot = plan.slots.find((item) => item.id === line.slotId); return slot && !slot.dinnerReadyAt && !slot.cookingStartedAt && slot.date >= localToday() })
  const dinner = (slotId: string) => { const slot = plan.slots.find((item) => item.id === slotId)!; return `${dinnerName(state, slot)}, ${shortWeekday(slot.date)}` }
  const shown = (row: ShoppingRow, text = row.label) => shownGrocery(state, plan.slots.filter((slot) => row.lines.some((line) => line.slotId === slot.id)), text).text
  const worded = (rows: ShoppingRow[]) => rows.map((row) => shown(row)).join(', ')
  const ids = (rows: ShoppingRow[]) => rows.map((row) => row.id)
  // Someone who can only check things off leaves what is marked unavailable as it is.
  const mine = canEdit ? own : own.filter((row) => !row.marked)
  const open = own.filter((row) => row.status !== 'checked')
  const marked = open.filter(isUnavailable)
  const locked = canEdit ? [] : own.filter((row) => row.marked)
  const toCheck = mine.filter((row) => row.status !== 'checked')
  return <li className={`grocery-row${checked ? ' checked' : ''}`}>
    <label className="check-label">
      <input type="checkbox" aria-label={avoid.length ? `${label}, not ${avoid.join(' or ')}` : label} disabled={!mine.length} checked={checked} ref={(input) => { if (input) input.indeterminate = partly }} onChange={() => toCheck.length ? actions.onMark(ids(toCheck), 'available') : actions.onMark(ids(mine), 'skipped')} />
      <span>
        <span className="item-name">{several ? title : label}</span>{several && amount && <> <span className="item-amount">{amount}</span></>}{avoid.length > 0 && <> <span className="badge warning">Not {avoid.join(' or ')}</span></>}{isUnavailable(group) && <> <span className="badge warning">{partly ? 'Rest unavailable' : 'Unavailable'}</span></>}
        {was.length > 0 && <small>Instead of {was.join('; ')}</small>}
        {partly && <small>Partly checked.{left.length > 0 && ` You have ${left.map((line) => shown(line.row, line.label)).join(', ')}.`}</small>}
        {canEdit && marked.length > 0 && marked.length < open.length && <small>Only {worded(marked)} is marked unavailable.</small>}
        {own.some((row) => row.adjustByHand) && <small>Adjust {several ? `the amount of ${worded(own.filter((row) => row.adjustByHand))}` : 'this amount'} by hand for the larger batch.</small>}
        {locked.length > 0 && <small>{mine.length ? `${worded(locked)} is marked unavailable, so a grown-up has to change that one.` : 'Marked unavailable, so a grown-up has to change this one.'}</small>}
        <small>For {lines.map((line) => lines.length > 1 ? `${dinner(line.slotId)} (${shown(line.row, line.label)})` : dinner(line.slotId)).join('; ')}</small>
      </span>
    </label>
    {canEdit && <div className="grocery-actions">
      {!checked && <button className="text-button" aria-label={isUnavailable(group) ? `Undo unavailable for ${label}` : `Mark ${partly ? 'the rest of ' : ''}${label} unavailable`} onClick={() => isUnavailable(group) ? actions.onMark(ids(marked), 'skipped') : actions.onMark(ids(open), 'unavailable')}>{isUnavailable(group) ? 'Undo' : partly ? 'Rest not available?' : 'Not available?'}</button>}
      {have.length > 0 && <label className="check-label small"><input type="checkbox" aria-label={`${label} spoils soon`} checked={group.perishable} ref={(input) => { if (input) input.indeterminate = group.partlyPerishable && !group.perishable }} onChange={() => actions.onPerishable(ids(own), !group.perishable)} /> Spoils soon</label>}
    </div>}
    {canEdit && names.length > 1 && <details className="grocery-names"><summary>Combined from {names.length} wordings</summary>
      <ul className="action-list">{names.map((name) => <li key={name.name}><span>{nameText(name.name)}<small>{name.example}</small></span>{name.name === group.product ? <small className="muted">The name used here</small> : <button className="text-button" aria-label={`List ${nameText(name.name)} separately`} onClick={() => actions.onListSeparately(name, group)}>List separately</button>}</li>)}</ul>
    </details>}
  </li>
}

/** For two items that are one thing to the family. */
function CombineForm({ groups, onCombine }: { groups: GroceryGroup[]; onCombine: ShopActions['onCombine'] }) {
  // Closed, it would only repeat the whole list for whoever searches the page.
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState({ from: '', into: '' })
  const [from, into] = [chosen.from, chosen.into].map((id) => groups.find((group) => group.id === id))
  const choice = (label: string, key: 'from' | 'into', value?: GroceryGroup) => <label>{label}<select value={value?.id ?? ''} onChange={(event) => setChosen({ ...chosen, [key]: event.target.value })}><option value="">Choose an item</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}</select></label>
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}><summary>Is something listed twice?</summary>
    {open && <form className="upkeep-form" onSubmit={(event) => { event.preventDefault(); if (from && into && onCombine(from, into)) setChosen({ from: '', into: '' }) }}>
      <p className="small muted">This is remembered for every week. Recipes keep their own words.</p>
      {choice('List this item', 'from', from)}
      {choice('as', 'into', into)}
      <button disabled={!from || !into}>Combine</button>
    </form>}
  </details>
}

function Trip({ trip, number }: { trip: TripRecord; number: number }) {
  return <>
    <h3>Trip {number}: {new Date(trip.confirmedAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</h3>
    {trip.incompleteMeals.length > 0 && <p className="small">No ingredient list then: {trip.incompleteMeals.join(', ')}.</p>}
    <ul className="history-list">{trip.rows.map((row) => <li key={row.label}>{row.label}<small>{statusText[row.status]} · {row.meals.join(', ')}</small></li>)}</ul>
  </>
}

export function ShopView({ state, plans, plan, onChoose, onPlan, actions }: { state: AppStateV4; plans: Plan[]; plan?: Plan; onChoose: (planId: string) => void; onPlan: () => void; actions: ShopActions }) {
  const canEdit = useCanEdit()
  const choice = <WeekChoice plans={plans} plan={plan} onChoose={onChoose} />
  if (!plan) return <>{choice}<section className="empty-state"><h2>{plans.length ? 'Choose a week to shop for' : 'Your list follows your plan'}</h2><p>{plans.length ? 'More than one week is confirmed.' : canEdit ? 'Confirm a week, and what its recipes need is listed here.' : 'Once a week is planned, what its recipes need is listed here.'}</p>{canEdit && !plans.length && <button className="primary" onClick={onPlan}>Plan your first week</button>}</section></>
  const { rows, incompleteSlotIds, changedSinceTrip } = shoppingList(state, plan.id)
  const groups = groceryGroups(state, plan, rows)
  const trips = shoppingHistory(state, plan.id)
  const slotOf = (slotId: string) => plan.slots.find((slot) => slot.id === slotId)!
  const checked = groups.filter((group) => group.status === 'checked').length
  const open = groups.filter((group) => group.own.some((row) => row.status === 'open' || row.status === 'partly-checked')).length
  const shown = (label: string) => shownGrocery(state, plan.slots, label).text
  const affected = dinnersMissingIngredients(state, plan.id)
  const remembered = stillUnavailable(state, plan.id).map((item) => ({ ...item, label: shown(item.label) }))
  return <>
    {choice}
    {incompleteSlotIds.length > 0 && <section className="alert">
      <h2>Some meals have no ingredient list</h2>
      <p>{incompleteSlotIds.map((id) => `${weekday(slotOf(id).date)}: ${dinnerTitle(state, slotOf(id))}`).join(', ')}. Check what these need yourself.</p>
    </section>}
    {affected.length > 0 && <section className="alert" aria-labelledby="affected-heading">
      <h2 id="affected-heading">Dinners missing an ingredient</h2>
      <ul className="action-list">{affected.map(({ slotId, ingredients }) => <li key={slotId}><span><strong>{weekday(slotOf(slotId).date)}: {dinnerTitle(state, slotOf(slotId))}</strong><small>{ingredients.map(shown).join(', ')}</small></span>{canEdit && <button aria-label={`Change dinner for ${fullDate(slotOf(slotId).date)}`} onClick={() => actions.onChange(slotId)}>Change dinner</button>}</li>)}</ul>
    </section>}
    {remembered.length > 0 && <section className="alert" aria-labelledby="remembered-heading">
      <h2 id="remembered-heading">Still marked unavailable</h2>
      <p>No dinner is waiting for these now, but meals that use them aren’t offered this week.</p>
      <ul className="action-list">{remembered.map((item) => <li key={item.id}><strong>{item.label}</strong>{canEdit && <button aria-label={`${item.label} is available again`} onClick={() => actions.onMark([item.id], 'skipped')}>Available again</button>}</li>)}</ul>
    </section>}
    <div className="side-layout">
      <section className="surface" aria-labelledby="grocery-heading">
        <h2 id="grocery-heading" tabIndex={-1}>Known ingredients</h2>
        {groups.length ? <ul className="grocery-list">{groups.map((group) => <GroceryItem key={group.id} state={state} plan={plan} group={group} actions={actions} />)}</ul> : <p className="muted">No ingredients are known for this week.</p>}
        {canEdit && groups.length > 1 && <CombineForm groups={groups} onCombine={actions.onCombine} />}
      </section>
      <aside aria-label="Shopping trips">
        <h2>Bring the week home</h2>
        <p>{!canEdit ? 'Check what you have or buy. Checks save as you go.' : !trips.length ? 'Check what you have or buy. Checks save as you go. Confirm each trip when you’re done.'
          : changedSinceTrip ? 'Your list has changed since the last trip. Confirm again when this trip is done.'
            : open ? `Trip ${trips.length} is recorded. ${count(open, 'item is', 'items are')} still to get.` : `Trip ${trips.length} is recorded. Nothing is left to get.`}</p>
        {trips.length > 0 && <details><summary>Shopping history ({trips.length})</summary>{trips.map((trip, index) => <Trip key={trip.id} trip={trip} number={index + 1} />)}</details>}
        <div className="action-dock"><small>{checked} of {groups.length} checked</small>{canEdit && <button className="primary" onClick={actions.onConfirm}>{trips.length ? 'Confirm this trip too' : 'Confirm shopping trip'}</button>}</div>
      </aside>
    </div>
  </>
}
