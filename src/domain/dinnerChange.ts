import type { AppStateV4 } from '../state/schema'
import { dinnerIssues, leftoverConsumer } from './dinnerIssues'
import { groceryChanges, replacementOptions, settleDinners, type FailedLeftoverPreview, type OtherLeftoverDinner, type ReplacementOptions } from './failedLeftovers'
import { clearDependents, previewRepair, type RepairChoice, type RepairPreview } from './repair'
import { wastesFreshFood } from './shoppingList'
import { mealFitsDate, recipeFor } from './weeklyPlan'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]

export type DinnerChoices = ReplacementOptions & {
  /** This dinner's own meal, cooked, when what is planned cannot go ahead as it stands. */
  again?: { mealId: string; name: string }
  simpler: Array<{ adaptationId: string; name: string; recipeId: string }>
  swaps: Array<{ slotId: string; date: string; name: string }>
}

/** Every way to change this dinner that can be carried out. Takeout always can. */
export function dinnerChoices(state: AppStateV4, plan: Plan, slot: Slot): DinnerChoices {
  const works = (choice: Omit<RepairChoice, 'slotId'>) => { try { return Boolean(clearDependents(state, plan, { slotId: slot.id, ...choice })) } catch { return false } }
  const options = replacementOptions(state, { planId: plan.id, slotId: slot.id, mealId: slot.mealId }, { spare: true })
  const meal = state.meals.find((item) => item.id === slot.mealId)
  const cookable = meal && mealFitsDate(state, plan, meal, recipeFor(meal, state.recipes), slot.date) && (leftoverConsumer(slot) || dinnerIssues(state, plan, slot).length > 0)
  return {
    ...options,
    ...(cookable && { again: { mealId: meal.id, name: meal.name } }),
    simpler: leftoverConsumer(slot) ? [] : (meal?.adaptations ?? []).flatMap(({ id, name, recipeId }) => recipeId && works({ kind: 'simpler', adaptationId: id, recipeId }) ? [{ adaptationId: id, name, recipeId }] : []),
    swaps: plan.slots.flatMap((other) => {
      const linked = (item: Slot) => leftoverConsumer(item) || plan.slots.some((dependent) => !dependent.dinnerReadyAt && dependent.leftoverFromSlotId === item.id)
      const name = other.id !== slot.id && slot.mealId && !linked(slot) && !linked(other) && state.meals.find((item) => item.id === other.mealId)?.name
      return name && works({ kind: 'swap', swapSlotId: other.id }) ? [{ slotId: other.id, date: other.date, name }] : []
    }),
  }
}

const withRepair = (state: AppStateV4, preview: Pick<RepairPreview, 'plans'>): AppStateV4 => ({ ...state, plans: state.plans.map((plan) => preview.plans.find((repaired) => repaired.id === plan.id) as Plan | undefined ?? plan) })

/** A dinner's change while it is looked over. `choice.others` holds only what the household picked itself. */
export type DinnerReview = {
  choice: RepairChoice
  /** Dinners that relied on this one's leftovers, each with what it would become. */
  others: OtherLeftoverDinner[]
  /** Undefined until every dinner in `others` has an answer. */
  preview?: RepairPreview
}

/** Works out a change and what it asks of the dinners that relied on its leftovers. Throws when the change cannot be made. */
export function reviewDinner(state: AppStateV4, plan: Plan, choice: RepairChoice, today: string): DinnerReview {
  const cleared = clearDependents(state, plan, choice)
  const slots = state.plans.flatMap((item) => item.slots)
  const targets = cleared.dependents.flatMap(({ planId, slotId }) => { const slot = slots.find((item) => item.id === slotId); return slot?.mealId ? [{ planId, slotId, mealId: slot.mealId, date: slot.date }] : [] }).sort((a, b) => a.date.localeCompare(b.date))
  const after = { ...withRepair(state, cleared as Pick<RepairPreview, 'plans'>), leftoverLots: cleared.leftoverLots as AppStateV4['leftoverLots'] }
  const others = settleDinners(after, targets, choice.others, today, { spare: true, cookAgain: true })
  const answers = Object.fromEntries(others.flatMap(({ slotId, replacement }) => replacement ? [[slotId, replacement]] : []))
  return { choice, others, ...(others.every((item) => item.replacement) && { preview: previewRepair(state, plan, { ...choice, others: answers }) }) }
}

export const repairWastesFood = (state: AppStateV4, preview: RepairPreview) => wastesFreshFood(state, withRepair(state, preview), preview.perishableRisks)

export type DinnerChange = {
  dinners: Array<{ planId: string; slotId: string; date: string; before: Slot; after: Slot }>
  groceries: FailedLeftoverPreview['groceries']
  /** Fresh food already bought that may go unused. Undefined when none would. */
  freshFood?: string[]
}

/** Everything a previewed change would do, before it is saved. */
export function dinnerChange(state: AppStateV4, preview: RepairPreview): DinnerChange {
  const after = withRepair(state, preview)
  const find = (from: AppStateV4, planId: string, slotId: string) => from.plans.find((plan) => plan.id === planId)!.slots.find((slot) => slot.id === slotId)!
  const dinners = preview.revisionDrafts.map(({ planId, slotId }) => ({ planId, slotId, date: find(state, planId, slotId).date, before: find(state, planId, slotId), after: find(after, planId, slotId) })).sort((a, b) => a.date.localeCompare(b.date))
  return {
    dinners,
    groceries: dinners.length ? groceryChanges(state, after, dinners[0].date) : { added: [], removed: [], changed: [], manual: [] },
    ...(repairWastesFood(state, preview) && { freshFood: [...new Set(preview.perishableRisks.map((risk) => risk.sourceLine))] }),
  }
}
