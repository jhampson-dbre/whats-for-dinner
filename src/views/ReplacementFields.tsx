import type { ReplacementOptions } from '../domain/failedLeftovers'
import { fullDate, weekday } from '../ui/dates'
import type { TakeoutContext } from './replacements'

/** `cookAgainId` is a meal that was planned here as leftovers, so choosing it means cooking it. */
export function DinnerSelect({ label, options, value, cookAgainId, onChange }: { label: string; options: ReplacementOptions; value: string; cookAgainId?: string; onChange: (picked: string) => void }) {
  return <p><label>{label} <select value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="" disabled>Choose a dinner</option>
    {options.meals.map((item) => <option key={item.mealId} value={`meal:${item.mealId}`}>{item.mealId === cookAgainId && 'Cook '}{item.name}{item.unfamiliar && ' (new to your household)'}{item.plannedDates.length > 0 && ` (also ${item.plannedDates.map(weekday).join(', ')})`}</option>)}
    {options.leftovers.map((item) => <option key={item.leftoverLotId} value={`leftovers:${item.leftoverLotId}`}>Confirmed leftovers: {item.name} from {fullDate(item.cookedDate)}</option>)}
    <option value="takeout">Takeout</option>
  </select></label></p>
}

export function TakeoutReason({ label, value, mayBePlanned = false, onChange }: { label: string; value: TakeoutContext | ''; mayBePlanned?: boolean; onChange: (context: TakeoutContext | '') => void }) {
  return <p><label>{label} <select value={value} onChange={(event) => onChange(event.target.value as TakeoutContext | '')}>
    <option value="">Not sure</option>
    {mayBePlanned && <option value="planned">We planned it</option>}
    <option value="unforeseeable-disruption">Something unexpected came up</option>
    <option value="predictable-planning-or-acceptance-failure">The plan didn’t fit the time, effort, or people</option>
  </select></label></p>
}
