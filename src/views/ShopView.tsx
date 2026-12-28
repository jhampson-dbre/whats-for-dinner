import { dinnersMissingIngredients, shoppingHistory, shoppingList, stillUnavailable, type RowStatus, type ShoppingRow, type TripRecord } from '../domain/shoppingList'
import { shownGrocery } from '../domain/swaps'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { fullDate, shortWeekday, weekday, localToday } from '../ui/dates'
import { WeekChoice } from './controls'
import { count, dinnerName, dinnerTitle, type Plan } from './dinners'

const statusText: Record<RowStatus, string> = { open: 'Unchecked', checked: 'Checked', 'partly-checked': 'Partly checked', unavailable: 'Unavailable', 'rest-unavailable': 'Partly checked, rest unavailable' }
const isUnavailable = (row: ShoppingRow) => row.status === 'unavailable' || row.status === 'rest-unavailable'

export type ShopActions = {
  onMark: (id: string, availability: 'available' | 'unavailable' | 'skipped') => void
  onPerishable: (id: string, perishable: boolean) => void
  onConfirm: () => void
  onChange: (slotId: string) => void
}

function GroceryRow({ state, plan, row, actions }: { state: AppStateV4; plan: Plan; row: ShoppingRow; actions: ShopActions }) {
  const canEdit = useCanEdit()
  const checked = row.status === 'checked'
  const partly = row.status === 'partly-checked' || row.status === 'rest-unavailable'
  const have = row.lines.filter((line) => line.checked)
  /** What went into a dinner that is over is not there any more. */
  const left = have.filter((line) => { const slot = plan.slots.find((item) => item.id === line.slotId); return slot && !slot.dinnerReadyAt && !slot.cookingStartedAt && slot.date >= localToday() })
  const dinner = (slotId: string) => { const slot = plan.slots.find((item) => item.id === slotId)!; return `${dinnerName(state, slot)}, ${shortWeekday(slot.date)}` }
  const needing = plan.slots.filter((slot) => row.lines.some((line) => line.slotId === slot.id))
  const shown = (label: string) => shownGrocery(state, needing, label)
  const { text: label, was, avoid } = shown(row.label)
  return <li className={`grocery-row${checked ? ' checked' : ''}`}>
    <label className="check-label">
      <input type="checkbox" aria-label={avoid.length ? `${label}, not ${avoid.join(' or ')}` : label} disabled={!canEdit && row.marked} checked={checked} ref={(input) => { if (input) input.indeterminate = partly }} onChange={() => actions.onMark(row.id, checked ? 'skipped' : 'available')} />
      <span>
        <span className="item-name">{label}</span>{avoid.length > 0 && <> <span className="badge warning">Not {avoid.join(' or ')}</span></>}{isUnavailable(row) && <> <span className="badge warning">{partly ? 'Rest unavailable' : 'Unavailable'}</span></>}
        {was && <small>Instead of {was}</small>}
        {partly && <small>Partly checked.{left.length > 0 && ` You have ${left.map((line) => shown(line.label).text).join(', ')}.`}</small>}
        {row.adjustByHand && <small>Adjust this amount by hand for the larger batch.</small>}
        {!canEdit && row.marked && <small>Marked unavailable, so a grown-up has to change this one.</small>}
        <small>For {row.lines.map((line) => row.lines.length > 1 ? `${dinner(line.slotId)} (${shown(line.label).text})` : dinner(line.slotId)).join('; ')}</small>
      </span>
    </label>
    {canEdit && <div className="grocery-actions">
      {!checked && <button className="text-button" aria-label={isUnavailable(row) ? `Undo unavailable for ${label}` : `Mark ${partly ? 'the rest of ' : ''}${label} unavailable`} onClick={() => actions.onMark(row.id, isUnavailable(row) ? 'skipped' : 'unavailable')}>{isUnavailable(row) ? 'Undo' : partly ? 'Rest not available?' : 'Not available?'}</button>}
      {have.length > 0 && <label className="check-label small"><input type="checkbox" aria-label={`${label} spoils soon`} checked={row.perishable} onChange={(event) => actions.onPerishable(row.id, event.target.checked)} /> Spoils soon</label>}
    </div>}
  </li>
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
  const trips = shoppingHistory(state, plan.id)
  const slotOf = (slotId: string) => plan.slots.find((slot) => slot.id === slotId)!
  const checked = rows.filter((row) => row.status === 'checked').length
  const open = rows.filter((row) => row.status === 'open' || row.status === 'partly-checked').length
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
      <ul className="action-list">{remembered.map((item) => <li key={item.id}><strong>{item.label}</strong>{canEdit && <button aria-label={`${item.label} is available again`} onClick={() => actions.onMark(item.id, 'skipped')}>Available again</button>}</li>)}</ul>
    </section>}
    <div className="side-layout">
      <section className="surface" aria-labelledby="grocery-heading">
        <h2 id="grocery-heading" tabIndex={-1}>Known ingredients</h2>
        {rows.length ? <ul className="grocery-list">{rows.map((row) => <GroceryRow key={row.id} state={state} plan={plan} row={row} actions={actions} />)}</ul> : <p className="muted">No ingredients are known for this week.</p>}
      </section>
      <aside aria-label="Shopping trips">
        <h2>Bring the week home</h2>
        <p>{!canEdit ? 'Check what you have or buy. Checks save as you go.' : !trips.length ? 'Check what you have or buy. Checks save as you go. Confirm each trip when you’re done.'
          : changedSinceTrip ? 'Your list has changed since the last trip. Confirm again when this trip is done.'
            : open ? `Trip ${trips.length} is recorded. ${count(open, 'item is', 'items are')} still to get.` : `Trip ${trips.length} is recorded. Nothing is left to get.`}</p>
        {trips.length > 0 && <details><summary>Shopping history ({trips.length})</summary>{trips.map((trip, index) => <Trip key={trip.id} trip={trip} number={index + 1} />)}</details>}
        <div className="action-dock"><small>{checked} of {rows.length} checked</small>{canEdit && <button className="primary" onClick={actions.onConfirm}>{trips.length ? 'Confirm this trip too' : 'Confirm shopping trip'}</button>}</div>
      </aside>
    </div>
  </>
}
