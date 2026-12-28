import { dinnerChange, dinnerChoices, type DinnerReview } from './domain/dinnerChange'
import { leftoverConsumer } from './domain/dinnerIssues'
import { leftoversUncovered } from './domain/failedLeftovers'
import type { RepairChoice } from './domain/repair'
import { groceryText } from './domain/swaps'
import { effectiveCapacity } from './domain/weeklyPlan'
import type { AppStateV4 } from './state/schema'
import { fullDate, weekday } from './ui/dates'
import { dinnerTitle, type Capacity, type Plan, type Slot } from './views/dinners'
import { parseReplacement, valueOf as replacementValue, type TakeoutContext } from './views/replacements'
import { DinnerSelect, TakeoutReason } from './views/ReplacementFields'

const valueOf = (choice?: RepairChoice) => !choice ? '' : choice.kind === 'recovery' ? `meal:${choice.mealId}` : choice.kind === 'simpler' ? `simpler:${choice.adaptationId}`
  : choice.kind === 'swap' ? `swap:${choice.swapSlotId}` : choice.kind === 'leftovers' ? `leftovers:${choice.leftoverLotId}` : 'takeout'

const capacityNote = (day: string, capacity: Capacity) => capacity !== 'normal' && <p className="small">{day} is a {capacity === 'hands-off' ? 'hands-off night, so only slow-cooker meals are offered' : 'quick night, so only meals with 30 minutes or less hands-on are offered'}, along with any leftovers you have.</p>

/** Changes one dinner. Every effect is shown before anything is saved. */
export function DinnerRepair({ state, plan, slot, today, review, acknowledged, onPick, onAcknowledge, onConfirm, onClose }: {
  state: AppStateV4
  plan: Plan
  slot: Slot
  today: string
  review?: DinnerReview
  acknowledged: boolean
  onPick: (choice: RepairChoice) => void
  onAcknowledge: (acknowledged: boolean) => void
  onConfirm: () => void
  onClose: () => void
}) {
  const day = weekday(slot.date)
  const recorded = Boolean(slot.dinnerReadyAt)
  const future = slot.date > today
  const { preview, others: dependents = [] } = review ?? {}
  const choices = recorded ? undefined : dinnerChoices(state, plan, slot)
  const takeout = (takeoutContext: TakeoutContext): RepairChoice => ({ slotId: slot.id, kind: 'takeout', ...(takeoutContext && { takeoutContext }) })
  /** Keeps what was picked for the nights that relied on this dinner, wherever it still fits. */
  const choose = (choice: RepairChoice) => onPick({ ...choice, ...(review?.choice.others && { others: review.choice.others }) })
  const pickOther = (item: typeof dependents[number], value: string, context: TakeoutContext) => {
    const replacement = parseReplacement(value, item.date > today ? 'planned' : context)
    if (review && replacement) onPick({ ...review.choice, others: { ...review.choice.others, [item.slotId]: replacement } })
  }
  const pick = (value: string) => {
    const [kind, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)]
    if (value === 'takeout') choose(takeout(future ? 'planned' : undefined))
    else if (kind === 'meal') choose({ slotId: slot.id, kind: 'recovery', mealId: id })
    else if (kind === 'swap') choose({ slotId: slot.id, kind, swapSlotId: id })
    else if (kind === 'leftovers') choose({ slotId: slot.id, kind, leftoverLotId: id })
    else if (kind === 'simpler') choose({ slotId: slot.id, kind, mealId: slot.mealId, adaptationId: id, recipeId: choices?.simpler.find((item) => item.adaptationId === id)?.recipeId })
  }
  const backups = choices?.meals.filter((item) => item.recovery) ?? []
  const others = choices?.meals.filter((item) => !item.recovery) ?? []
  const mealOption = (item: typeof others[number]) => <option key={item.mealId} value={`meal:${item.mealId}`}>{item.name}{item.unfamiliar && ' (new to your household)'}{item.plannedDates.length > 0 && ` (also ${item.plannedDates.map(weekday).join(', ')})`}</option>
  const nothingFits = choices && !choices.again && !choices.meals.length && !choices.leftovers.length && !choices.simpler.length && !choices.swaps.length

  const shown = (line: string) => groceryText(state, line)
  const change = preview && dinnerChange(state, preview)
  const { added, removed, changed, manual } = change?.groceries ?? { added: [], removed: [], changed: [], manual: [] }
  const recipeNote = (before: Slot, after: Slot) => before.mealId === after.mealId && before.recipeId !== after.recipeId && !leftoverConsumer(before) && !leftoverConsumer(after) ? state.recipes.find((recipe) => recipe.id === after.recipeId)?.title : undefined
  const noList = change?.dinners.flatMap(({ before, after }) => {
    const meal = after.mealId !== before.mealId && !after.leftoverLotIds?.length && !after.leftoverFromSlotId ? state.meals.find((item) => item.id === after.mealId) : undefined
    return meal && !state.recipes.some((recipe) => (recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id)) && recipe.ingredients?.length) ? [meal.name] : []
  }) ?? []

  return <section className="dinner-repair" aria-labelledby="repair-heading">
    <h3 id="repair-heading" tabIndex={-1}>{recorded ? 'Correct' : 'Change'} dinner for {fullDate(slot.date)}</h3>
    <p className="muted">{recorded ? 'This says your household had takeout instead. Earlier feedback is kept in the dinner’s history.' : 'You’ll see every effect before anything is saved.'}</p>
    {leftoversUncovered(state, plan, slot) && <p>The leftovers planned for this dinner are no longer being made, so it needs another dinner.</p>}
    {choices && <>
      <p><label>New dinner for {day}<select value={valueOf(review?.choice)} onChange={(event) => pick(event.target.value)}>
        <option value="" disabled>Choose a dinner</option>
        {choices.again && <option value={`meal:${choices.again.mealId}`}>Cook {choices.again.name}</option>}
        {choices.simpler.length > 0 && <optgroup label="A simpler version">{choices.simpler.map((item) => <option key={item.adaptationId} value={`simpler:${item.adaptationId}`}>{item.name}</option>)}</optgroup>}
        {backups.length > 0 && <optgroup label="Backup meals">{backups.map(mealOption)}</optgroup>}
        {choices.leftovers.length > 0 && <optgroup label="Leftovers you have">{choices.leftovers.map((item) => <option key={item.leftoverLotId} value={`leftovers:${item.leftoverLotId}`}>{item.name} from {fullDate(item.cookedDate)}</option>)}</optgroup>}
        {choices.swaps.length > 0 && <optgroup label="Swap nights">{choices.swaps.map((item) => <option key={item.slotId} value={`swap:${item.slotId}`}>Swap with {weekday(item.date)}’s {item.name}</option>)}</optgroup>}
        {others.length > 0 && <optgroup label="Other meals that fit">{others.map(mealOption)}</optgroup>}
        <option value="takeout">Takeout</option>
      </select></label></p>
      {capacityNote(day, effectiveCapacity(state, slot.date))}
      {nothingFits && <p>None of your meals fit {day}. Choose takeout, or add and check meals under Recipes first.</p>}
    </>}
    {recorded && !review && <p><button onClick={() => { onPick(takeout(undefined)); document.getElementById('repair-heading')?.focus() }}>Show what will change</button></p>}
    {review?.choice.kind === 'takeout' && !future && <TakeoutReason mayBePlanned label="What led to takeout? (optional)" value={review.choice.takeoutContext ?? ''} onChange={(value) => choose(takeout(value || undefined))} />}
    {dependents.length > 0 && <fieldset><legend>{dependents.length > 1 ? 'Nights' : 'A night'} that relied on this dinner’s leftovers</legend>
      {dependents.map((item) => <div key={item.slotId}>
        <DinnerSelect cookAgainId={state.plans.find((other) => other.id === item.planId)?.slots.find((other) => other.id === item.slotId)?.mealId} label={item.past ? `What happened on ${fullDate(item.date)}? It wasn’t recorded` : `New dinner for ${fullDate(item.date)}`} options={item.options} value={replacementValue(item.replacement)} onChange={(value) => pickOther(item, value, undefined)} />
        {!item.past && capacityNote(weekday(item.date), effectiveCapacity(state, item.date))}
        {!item.replacement && <p>{!item.options.meals.length ? `None of your meals fit ${weekday(item.date)}. Choose ${item.options.leftovers.length ? 'leftovers or ' : ''}takeout, or keep this dinner and add or check meals under Recipes first.` : item.options.defaultMealId ? 'That dinner no longer fits, so choose again.' : 'Every meal that fits is already in this week or new to your household, so nothing is chosen for you.'}</p>}
        {item.replacement?.kind === 'takeout' && item.date <= today && <TakeoutReason mayBePlanned label={`What led to takeout on ${fullDate(item.date)}? (optional)`} value={item.replacement.takeoutContext ?? ''} onChange={(value) => pickOther(item, 'takeout', value || undefined)} />}
      </div>)}
    </fieldset>}
    {review && !preview && <p>Choose a dinner for {dependents.filter((item) => !item.replacement).map((item) => weekday(item.date)).join(' and ')} to see what will change.</p>}
    {change && <>
      <h4>What will change</h4>
      <ul>{change.dinners.map(({ planId, slotId, date, before, after }) => <li key={`${planId}:${slotId}`}>{fullDate(date)}: {dinnerTitle(state, before)} → {before.mealId && before.mealId === after.mealId && leftoverConsumer(before) && !leftoverConsumer(after) && 'Cook '}{dinnerTitle(state, after)}{recipeNote(before, after) && ` (${recipeNote(before, after)})`}</li>)}</ul>
      <h4>Groceries still to buy</h4>
      {added.length + removed.length + changed.length + manual.length + noList.length === 0 ? <p>No changes.</p> : <ul>
        {added.map((item, index) => <li key={`add-${index}`}>Add {shown(item)}</li>)}
        {changed.map((item, index) => <li key={`change-${index}`}>Change {shown(item.before)} to {shown(item.after)}</li>)}
        {removed.map((item, index) => <li key={`remove-${index}`}>Remove {shown(item)}</li>)}
        {manual.map((item, index) => <li key={`manual-${index}`}>Adjust {shown(item)} by hand</li>)}
        {noList.map((name, index) => <li key={`check-${index}`}>{name} has no ingredient list, so check what it needs</li>)}
      </ul>}
      {change.freshFood && <label className="check-label"><input type="checkbox" checked={acknowledged} onChange={(event) => onAcknowledge(event.target.checked)} /> <span>Some fresh food you already bought may not be used{change.freshFood.length > 0 && `: ${change.freshFood.map(shown).join(', ')}`}. Change the plan anyway.</span></label>}
    </>}
    <p className="actions">
      <button className="primary" disabled={!change || Boolean(change.freshFood && !acknowledged)} onClick={onConfirm}>Save this change</button>
      <button onClick={onClose}>{recorded ? 'Keep the record' : 'Keep this dinner'}</button>
    </p>
  </section>
}
