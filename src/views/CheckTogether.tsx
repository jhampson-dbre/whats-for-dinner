import { useState } from 'react'
import type { Meal } from '../domain/upkeep'
import type { AppStateV4 } from '../state/schema'
import { count, restrictionsText } from './dinners'

/** One answer for many meals. Nothing is ticked to begin with, because the app never assumes that a meal is safe. */
export function CheckTogether({ state, meals, onConfirm }: { state: AppStateV4; meals: Meal[]; onConfirm: (ids: string[]) => void }) {
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set())
  /** The household that was checked. Any change to it or to the ticks asks again. */
  const [checkedFor, setCheckedFor] = useState<AppStateV4>()
  const ticked = meals.filter((meal) => ticks.has(meal.id))
  const all = ticked.length === meals.length
  const choose = (ids: Iterable<string>) => { setTicks(new Set(ids)); setCheckedFor(undefined) }
  return <section className="surface recipe-import" aria-labelledby="check-together-heading">
    <h2 id="check-together-heading" tabIndex={-1}>Check meals together</h2>
    <p>Your hard restrictions: {restrictionsText(state)}. Tick the meals that work for everyone. Any you leave keep waiting, and stay out of plans. Open a meal below to see its ingredients.</p>
    <button onClick={() => choose(all ? [] : meals.map((meal) => meal.id))}>{all ? 'Untick all' : `Tick all ${meals.length}`}</button>
    <ul className="tick-list" tabIndex={0} aria-label="Meals to check together">{meals.map((meal) => <li key={meal.id}>
      <label className="check-label"><input type="checkbox" checked={ticks.has(meal.id)} onChange={(event) => choose(event.target.checked ? [...ticks, meal.id] : [...ticks].filter((id) => id !== meal.id))} /><span>{meal.name}</span></label>
    </li>)}</ul>
    <label className="check-label"><input type="checkbox" disabled={!ticked.length} checked={checkedFor === state} onChange={(event) => setCheckedFor(event.target.checked ? state : undefined)} /><span>I have checked every ticked meal, and it works for everyone in our household.</span></label>
    <p className="small muted">This is your own check. The app does not certify allergy safety.</p>
    <button className="primary" disabled={!ticked.length || checkedFor !== state} onClick={() => onConfirm(ticked.map((meal) => meal.id))}>{ticked.length ? `Confirm ${count(ticked.length, 'meal')}` : 'Nothing is ticked'}</button>
  </section>
}
