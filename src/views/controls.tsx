import { effectiveCapacity } from '../domain/weeklyPlan'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { fullDate } from '../ui/dates'
import { planDates, type Capacity, type Plan } from './dinners'

export function WeekChoice({ plans, plan, onChoose }: { plans: Plan[]; plan?: Plan; onChoose: (planId: string) => void }) {
  if (plans.length < 2) return null
  const dates = plans.map(planDates)
  const label = (index: number) => {
    const same = dates.flatMap((other, position) => other === dates[index] ? [position] : [])
    return `${dates[index]}${same.length > 1 ? ` (${same.indexOf(index) + 1})` : ''}`
  }
  return <div className="week-choice"><label htmlFor="week-choice">Week</label>
    <select id="week-choice" value={plan?.id ?? ''} onChange={(event) => onChoose(event.target.value)}>
      {!plan && <option value="" disabled>Choose a week</option>}
      {plans.map((item, index) => <option key={item.id} value={item.id}>{label(index)}</option>)}
    </select></div>
}

/** How much cooking one date allows. The words are short so that a phone shows them whole. */
export function CapacitySelect({ state, date, disabled, onChange }: { state: AppStateV4; date: string; disabled?: boolean; onChange: (date: string, capacity: Capacity) => void }) {
  const canEdit = useCanEdit()
  return <select className="capacity-select" aria-label={`Cooking availability for ${fullDate(date)}`} disabled={disabled || !canEdit} value={effectiveCapacity(state, date)} onChange={(event) => onChange(date, event.target.value as Capacity)}>
    <option value="normal">Hands-on</option>
    <option value="constrained">Quick, 30 min</option>
    <option value="hands-off">Hands-off</option>
  </select>
}
