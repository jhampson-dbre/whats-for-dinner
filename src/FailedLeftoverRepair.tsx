import { useEffect, useRef, useState } from 'react'
import { effectiveCapacity } from './domain/weeklyPlan'
import { failedLeftoverOptions, previewFailedLeftover, type FailedLeftover, type FailedLeftoverPreview, type FailedLeftoverChoice, type FutureBatch, type Replacement } from './domain/failedLeftovers'
import type { AppStateV4 } from './state/schema'

type TakeoutContext = Extract<Replacement, { kind: 'takeout' }>['takeoutContext']

const format = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
const weekday = (date: string) => format(date, { weekday: 'long' })
const fullDate = (date: string) => format(date, { weekday: 'long', month: 'long', day: 'numeric' })

function tryPreview(...input: Parameters<typeof previewFailedLeftover>): FailedLeftoverPreview | string {
  try { return previewFailedLeftover(...input) } catch (error) { return error instanceof Error ? error.message : 'That repair is no longer valid.' }
}

export function FailedLeftoverRepair({ state, failure, today, focusHeading, onConfirm, onCorrect, onClose }: {
  state: AppStateV4
  failure: FailedLeftover
  today: string
  focusHeading: boolean
  onConfirm: (choice: FailedLeftoverChoice, perishableAcknowledged: boolean) => void
  onCorrect: () => void
  onClose: () => void
}) {
  const plan = state.plans.find((item) => item.id === failure.planId)!
  const source = plan.slots.find((slot) => slot.id === failure.sourceSlotId)!
  const dependent = plan.slots.find((slot) => slot.id === failure.dependentSlotId)!
  const meal = state.meals.find((item) => item.id === failure.mealId)!
  const recipe = state.recipes.find((item) => item.id === failure.recipeId)
  const options = failedLeftoverOptions(state, failure)
  const [picked, setPicked] = useState(options.defaultMealId ? `meal:${options.defaultMealId}` : '')
  const [takeoutContext, setTakeoutContext] = useState<TakeoutContext | ''>('')
  const [future, setFuture] = useState<FutureBatch | undefined>(options.future.length === 1 ? options.future[0] : undefined)
  const [acknowledged, setAcknowledged] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (focusHeading) heading.current?.focus() }, [focusHeading])

  const day = weekday(dependent.date)
  const capacity = effectiveCapacity(state, dependent.date)
  const sameDay = dependent.date <= today
  const [kind, id] = [picked.slice(0, picked.indexOf(':')), picked.slice(picked.indexOf(':') + 1)]
  const replacement: Replacement | undefined = picked === 'takeout' ? { kind: 'takeout', ...(sameDay ? takeoutContext && { takeoutContext } : { takeoutContext: 'planned' }) }
    : kind === 'meal' ? { kind: 'meal', mealId: id }
      : kind === 'leftovers' ? { kind: 'leftovers', leftoverLotId: id } : undefined
  const choice = replacement && future ? { replacement, future } : undefined
  const result = choice && tryPreview(state, failure, choice)
  const preview = typeof result === 'object' ? result : undefined
  const pickedMeal = options.meals.find((item) => `meal:${item.mealId}` === picked)
  const pickedLeftovers = options.leftovers.find((item) => `leftovers:${item.leftoverLotId}` === picked)
  const outcome = picked === 'takeout' ? 'takeout' : pickedLeftovers ? `${pickedLeftovers.name} leftovers from ${fullDate(pickedLeftovers.cookedDate)}` : pickedMeal?.name
  const pickedHasNoIngredients = pickedMeal && !state.recipes.some((item) => (item.mealId === pickedMeal.mealId || state.meals.find((candidate) => candidate.id === pickedMeal.mealId)?.recipeIds?.includes(item.id)) && item.ingredients?.length)
  const { added, removed, changed, manual, alreadyShopped } = preview?.groceries ?? { added: [], removed: [], changed: [], manual: [], alreadyShopped: false }

  return <section aria-labelledby="failed-leftovers-heading" className="failed-leftovers">
    <h2 id="failed-leftovers-heading" ref={heading} tabIndex={-1}>Replace {day}’s leftovers</h2>
    <p>{weekday(source.date)}’s {meal.name} didn’t make the extra dinner planned for {fullDate(dependent.date)}. Choose a new dinner for {day}, and what to do the next time you cook {meal.name}. Nothing changes until you save both.</p>
    <p><label>New dinner for {day} <select value={picked} onChange={(event) => { setPicked(event.target.value); setAcknowledged(false) }}>
      <option value="" disabled>Choose a dinner</option>
      {options.meals.map((item) => <option key={item.mealId} value={`meal:${item.mealId}`}>{item.name}{item.unfamiliar && ' (new to your household)'}{item.plannedDates.length > 0 && ` (also ${item.plannedDates.map(weekday).join(', ')})`}</option>)}
      {options.leftovers.map((item) => <option key={item.leftoverLotId} value={`leftovers:${item.leftoverLotId}`}>Confirmed leftovers: {item.name} from {fullDate(item.cookedDate)}</option>)}
      <option value="takeout">Takeout</option>
    </select></label></p>
    {capacity !== 'normal' && <p>{day} is a {capacity === 'hands-off' ? 'hands-off night, so only slow-cooker meals are offered' : 'quick-cook night, so only meals with 30 minutes or less hands-on are offered'}, along with any confirmed leftovers and takeout.</p>}
    {options.meals.length === 0 && options.leftovers.length === 0 && <p>No household dinner fits {day}. Choose takeout, or decide later and review your meals first.</p>}
    {options.meals.length > 0 && !options.defaultMealId && !picked && <p>Every dinner that fits is already in this week or new to your household, so nothing is chosen for you.</p>}
    {picked === 'takeout' && sameDay && <p><label>What led to takeout? (optional) <select value={takeoutContext} onChange={(event) => setTakeoutContext(event.target.value as TakeoutContext | '')}>
      <option value="">Not sure</option>
      <option value="unforeseeable-disruption">Something unexpected came up</option>
      <option value="predictable-planning-or-acceptance-failure">The plan didn’t fit the time, effort, or people</option>
    </select></label></p>}
    <fieldset><legend>Next time you cook {meal.name}</legend>
      {options.future.map((value) => <label key={value}><input type="radio" name="future-batch" checked={future === value} onChange={() => { setFuture(value); setAcknowledged(false) }} /> {value === 'stop' ? 'Stop planning leftovers from it' : `Cook ${value}x the recipe and keep planning leftovers`}</label>)}
      {options.future.length === 1 && <p>{!meal.plannedLeftoverDinner ? `${meal.name} is no longer set to cover a leftover dinner, so a larger batch isn’t offered.` : recipe?.leftoverQuantityMultiplier === 2 ? 'Twice the recipe still wasn’t enough, so a larger batch isn’t offered.' : 'This meal has no ingredient list, so there is no amount to increase.'}</p>}
    </fieldset>
    <h3>What will change</h3>
    {!preview || !choice ? <p>{typeof result === 'string' ? result : 'Answer both questions to see the changes.'}</p> : <>
      <ul>
        <li>{fullDate(dependent.date)}: {meal.name} leftovers → {outcome}</li>
        <li>Later {meal.name}: {choice.future === 'stop' ? 'no leftovers planned, normal recipe amounts' : `${choice.future}x the recipe, leftovers still planned`}</li>
        {preview.uncovered.map((slot) => <li key={slot.slotId}>{fullDate(slot.date)}: also relied on {meal.name} leftovers, so it will be marked for review</li>)}
      </ul>
      {preview.batch.length > 0 && <><h4>{meal.name} amounts next time</h4><ul>{preview.batch.map((line, index) => <li key={index}>{line.after ? `${line.before} → ${line.after}` : `${line.before} (adjust by hand)`}</li>)}</ul></>}
      <h4>Groceries still to buy</h4>
      {added.length + removed.length + changed.length + manual.length === 0 && !pickedHasNoIngredients && <p>No changes.</p>}
      <ul>
        {added.map((item, index) => <li key={`add-${index}`}>Add {item}</li>)}
        {changed.map((item, index) => <li key={`change-${index}`}>Change {item.before} to {item.after}</li>)}
        {removed.map((item, index) => <li key={`remove-${index}`}>Remove {item}</li>)}
        {manual.map((item, index) => <li key={`manual-${index}`}>Adjust {item} by hand</li>)}
        {pickedHasNoIngredients && <li>{pickedMeal.name} has no ingredient list, so check what it needs</li>}
      </ul>
      {alreadyShopped && <p>Shopping is already recorded, so some of these won’t appear on that list.</p>}
      <p>{weekday(source.date)}’s dinner and its feedback stay as recorded.</p>
      {preview.perishable.length > 0 && <label><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> Some fresh food you already bought may not be used: {preview.perishable.join(', ')}. Change the plan anyway.</label>}
    </>}
    <p className="actions">
      <button disabled={!preview || (preview.perishable.length > 0 && !acknowledged)} onClick={() => choice && onConfirm(choice, acknowledged)}>Save both choices</button>
      <button onClick={onClose}>Decide later</button>
      <button onClick={onCorrect}>There were enough leftovers</button>
    </p>
  </section>
}
