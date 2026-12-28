import { dinnerChange, dinnerChoices } from './domain/dinnerChange'
import { leftoversUncovered } from './domain/failedLeftovers'
import type { RepairChoice, RepairPreview } from './domain/repair'
import { swappedText } from './domain/swaps'
import { effectiveCapacity } from './domain/weeklyPlan'
import type { AppStateV4 } from './state/schema'
import { fullDate, weekday } from './ui/dates'
import { dinnerTitle, type Plan, type Slot } from './views/dinners'

type TakeoutContext = NonNullable<RepairChoice['takeoutContext']>

const valueOf = (choice?: RepairChoice) => !choice ? '' : choice.kind === 'recovery' ? `meal:${choice.mealId}` : choice.kind === 'simpler' ? `simpler:${choice.adaptationId}`
  : choice.kind === 'swap' ? `swap:${choice.swapSlotId}` : choice.kind === 'leftovers' ? `leftovers:${choice.leftoverLotId}` : 'takeout'

/** Changes one dinner. Every effect is shown before anything is saved. */
export function DinnerRepair({ state, plan, slot, today, preview, acknowledged, onPick, onAcknowledge, onConfirm, onClose }: {
  state: AppStateV4
  plan: Plan
  slot: Slot
  today: string
  preview?: RepairPreview
  acknowledged: boolean
  onPick: (choice: RepairChoice) => void
  onAcknowledge: (acknowledged: boolean) => void
  onConfirm: () => void
  onClose: () => void
}) {
  const day = weekday(slot.date)
  const recorded = Boolean(slot.dinnerReadyAt)
  const future = slot.date > today
  const capacity = effectiveCapacity(state, slot.date)
  const choices = recorded ? undefined : dinnerChoices(state, plan, slot)
  const takeout = (takeoutContext: TakeoutContext | undefined): RepairChoice => ({ slotId: slot.id, kind: 'takeout', ...(takeoutContext && { takeoutContext }) })
  const pick = (value: string) => {
    const [kind, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)]
    if (value === 'takeout') onPick(takeout(future ? 'planned' : undefined))
    else if (kind === 'meal') onPick({ slotId: slot.id, kind: 'recovery', mealId: id })
    else if (kind === 'swap') onPick({ slotId: slot.id, kind, swapSlotId: id })
    else if (kind === 'leftovers') onPick({ slotId: slot.id, kind, leftoverLotId: id })
    else if (kind === 'simpler') onPick({ slotId: slot.id, kind, mealId: slot.mealId, adaptationId: id, recipeId: choices?.simpler.find((item) => item.adaptationId === id)?.recipeId })
  }
  const backups = choices?.meals.filter((item) => item.recovery) ?? []
  const others = choices?.meals.filter((item) => !item.recovery) ?? []
  const mealOption = (item: typeof others[number]) => <option key={item.mealId} value={`meal:${item.mealId}`}>{item.name}{item.unfamiliar && ' (new to your household)'}{item.plannedDates.length > 0 && ` (also ${item.plannedDates.map(weekday).join(', ')})`}</option>
  const nothingFits = choices && !choices.again && !choices.meals.length && !choices.leftovers.length && !choices.simpler.length && !choices.swaps.length

  const shown = (line: string) => swappedText(state, line)
  const change = preview && dinnerChange(state, preview)
  const { added, removed, changed, manual } = change?.groceries ?? { added: [], removed: [], changed: [], manual: [] }
  const recipeNote = (before: Slot, after: Slot) => before.mealId === after.mealId && before.recipeId !== after.recipeId && !after.leftoverLotIds?.length ? state.recipes.find((recipe) => recipe.id === after.recipeId)?.title : undefined
  const noList = change?.dinners.flatMap(({ before, after }) => {
    const meal = after.mealId !== before.mealId && !after.leftoverLotIds?.length && !after.leftoverFromSlotId ? state.meals.find((item) => item.id === after.mealId) : undefined
    return meal && !state.recipes.some((recipe) => (recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id)) && recipe.ingredients?.length) ? [meal.name] : []
  }) ?? []
  const alsoReplaced = change?.dinners.filter((item) => item.slotId !== slot.id && preview?.choice.kind !== 'swap') ?? []

  return <section className="dinner-repair" aria-labelledby="repair-heading">
    <h3 id="repair-heading" tabIndex={-1}>{recorded ? 'Correct' : 'Change'} dinner for {fullDate(slot.date)}</h3>
    <p className="muted">{recorded ? 'This says your household had takeout instead. Earlier feedback is kept in the dinner’s history.' : 'You’ll see every effect before anything is saved.'}</p>
    {leftoversUncovered(state, plan, slot) && <p>The leftovers planned for this dinner are no longer being made, so it needs another dinner.</p>}
    {choices && <>
      <p><label>New dinner for {day}<select value={valueOf(preview?.choice)} onChange={(event) => pick(event.target.value)}>
        <option value="" disabled>Choose a dinner</option>
        {choices.again && <option value={`meal:${choices.again.mealId}`}>Cook {choices.again.name}</option>}
        {choices.simpler.length > 0 && <optgroup label="A simpler version">{choices.simpler.map((item) => <option key={item.adaptationId} value={`simpler:${item.adaptationId}`}>{item.name}</option>)}</optgroup>}
        {backups.length > 0 && <optgroup label="Backup meals">{backups.map(mealOption)}</optgroup>}
        {choices.leftovers.length > 0 && <optgroup label="Leftovers you have">{choices.leftovers.map((item) => <option key={item.leftoverLotId} value={`leftovers:${item.leftoverLotId}`}>{item.name} from {fullDate(item.cookedDate)}</option>)}</optgroup>}
        {choices.swaps.length > 0 && <optgroup label="Swap nights">{choices.swaps.map((item) => <option key={item.slotId} value={`swap:${item.slotId}`}>Swap with {weekday(item.date)}’s {item.name}</option>)}</optgroup>}
        {others.length > 0 && <optgroup label="Other meals that fit">{others.map(mealOption)}</optgroup>}
        <option value="takeout">Takeout</option>
      </select></label></p>
      {capacity !== 'normal' && <p className="small">{day} is a {capacity === 'hands-off' ? 'hands-off night, so only slow-cooker meals are offered' : 'quick night, so only meals with 30 minutes or less hands-on are offered'}, along with any leftovers you have.</p>}
      {nothingFits && <p>None of your meals fit {day}. Choose takeout, or add and check meals under Recipes first.</p>}
    </>}
    {recorded && !preview && <p><button onClick={() => { onPick(takeout(undefined)); document.getElementById('repair-heading')?.focus() }}>Show what will change</button></p>}
    {preview?.choice.kind === 'takeout' && !future && <p><label>What led to takeout? (optional)<select value={preview.choice.takeoutContext ?? ''} onChange={(event) => onPick(takeout(event.target.value as TakeoutContext || undefined))}>
      <option value="">Not sure</option>
      <option value="planned">We planned it</option>
      <option value="unforeseeable-disruption">Something unexpected came up</option>
      <option value="predictable-planning-or-acceptance-failure">The plan didn’t fit the time, effort, or people</option>
    </select></label></p>}
    {change && <>
      <h4>What will change</h4>
      <ul>{change.dinners.map(({ planId, slotId, date, before, after }) => <li key={`${planId}:${slotId}`}>{fullDate(date)}: {dinnerTitle(state, before)} → {dinnerTitle(state, after)}{recipeNote(before, after) && ` (${recipeNote(before, after)})`}</li>)}</ul>
      {alsoReplaced.length > 0 && <p>{alsoReplaced.map((item) => weekday(item.date)).join(' and ')} relied on this dinner’s leftovers, so a dinner that fits was picked. You can change it afterwards.</p>}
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
