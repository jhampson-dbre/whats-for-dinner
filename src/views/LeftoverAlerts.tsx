import { fullDate, weekday } from '../ui/dates'
import { useCanEdit } from '../ui/canEdit'
import type { Dinner } from './dinners'

/** Dinners whose planned leftovers did not work out. */
export function LeftoverAlerts({ failed, onChange }: { failed: Dinner[]; onChange: (dinner: Dinner) => void }) {
  const canEdit = useCanEdit()
  return failed.map((item) => <section className="alert" key={item.slot.id}>
    <h2>{weekday(item.slot.date)}’s leftovers need another plan</h2>
    <p>The dinner they were coming from didn’t leave enough.</p>
    {canEdit && <button aria-label={`Change dinner for ${fullDate(item.slot.date)}`} onClick={() => onChange(item)}>Choose another dinner</button>}
  </section>)
}
