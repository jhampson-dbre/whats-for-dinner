import type { AppStateV4 } from '../state/schema'
import { buildGroceryList, normalizedIngredientLine, scaledIngredientLine, type GroceryItem } from './grocery'
import { correctedOutcomes } from './outcomes'
import { previewRepair, type RepairChoice } from './repair'
import { mealFitsDate, recipeFor } from './weeklyPlan'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]
type Meal = AppStateV4['meals'][number]

export type FailedLeftover = { planId: string; sourceSlotId: string; dependentSlotId: string; mealId: string; recipeId?: string; outcomeId: string }
export type FutureBatch = 'stop' | 1.5 | 2
export type Replacement = { kind: 'meal'; mealId: string } | { kind: 'leftovers'; leftoverLotId: string } | { kind: 'takeout'; takeoutContext?: RepairChoice['takeoutContext'] }
export type FailedLeftoverChoice = { replacement: Replacement; future: FutureBatch }
export type FailedLeftoverOptions = {
  meals: Array<{ mealId: string; name: string; plannedDates: string[]; recovery: boolean; unfamiliar: boolean }>
  leftovers: Array<{ leftoverLotId: string; name: string; cookedDate: string }>
  future: FutureBatch[]
  /** Never a dinner already in the week or one the household has not tried. */
  defaultMealId?: string
}
export type FailedLeftoverPreview = {
  groceries: { added: string[]; removed: string[]; changed: Array<{ before: string; after: string }>; manual: string[]; alreadyShopped: boolean }
  /** Amounts the next time the source recipe is cooked. No `after` means adjust by hand. */
  batch: Array<{ before: string; after?: string }>
  /** Other dinners that were counting on this meal's leftovers. */
  uncovered: Array<{ planId: string; slotId: string; date: string }>
  perishable: string[]
}

const isLeftovers = (slot: Slot) => Boolean(slot.leftoverFromSlotId || slot.leftoverLotIds?.length)
const isUncooked = (slot: Slot) => !slot.cookingStartedAt && !slot.dinnerReadyAt

/** Latest report first. A failure ends when its dinner is replaced or recorded, or the report is corrected. */
export function unresolvedFailedLeftovers(state: AppStateV4): FailedLeftover[] {
  return correctedOutcomes(state.outcomes).slice().reverse().flatMap((outcome) => {
    if (outcome.leftoverCoverage !== 'none' && outcome.leftoverCoverage !== 'some') return []
    const plan = state.plans.find((candidate) => candidate.id === outcome.planId && candidate.confirmed)
    const source = plan?.slots.find((slot) => slot.id === outcome.planSlotId)
    const dependent = source && plan?.slots.find((slot) => slot.leftoverFromSlotId === source.id && !slot.dinnerReadyAt)
    return plan && source?.mealId && dependent ? [{ planId: plan.id, sourceSlotId: source.id, dependentSlotId: dependent.id, mealId: source.mealId, ...(source.recipeId && { recipeId: source.recipeId }), outcomeId: outcome.id }] : []
  })
}

/** Whether an unfinished dinner relies on planned leftovers that fell short or will no longer be made. */
export function leftoversUncovered(state: AppStateV4, plan: Plan, slot: Slot): boolean {
  if (!slot.leftoverFromSlotId || slot.dinnerReadyAt) return false
  const source = plan.slots.find((item) => item.id === slot.leftoverFromSlotId)
  if (source?.dinnerReadyAt) return correctedOutcomes(state.outcomes).some((outcome) => outcome.planId === plan.id && outcome.planSlotId === source.id && (outcome.leftoverCoverage === 'none' || outcome.leftoverCoverage === 'some'))
  return state.meals.find((meal) => meal.id === source?.mealId)?.plannedLeftoverDinner !== true
}

function locate(state: AppStateV4, failure: FailedLeftover) {
  const plan = state.plans.find((item) => item.id === failure.planId)!
  return { plan, since: plan.slots.find((item) => item.id === failure.sourceSlotId)!.date, dependent: plan.slots.find((item) => item.id === failure.dependentSlotId)!, meal: state.meals.find((item) => item.id === failure.mealId)!, recipe: state.recipes.find((item) => item.id === failure.recipeId) }
}

function availableLeftovers(state: AppStateV4, date: string): FailedLeftoverOptions['leftovers'] {
  const slots = state.plans.flatMap((plan) => plan.slots)
  return state.leftoverLots.flatMap((lot) => {
    const source = slots.find((slot) => slot.id === lot.sourceSlotId)
    const meal = state.meals.find((item) => item.id === lot.sourceMealId)
    const promised = lot.dinnerCoverage === 'one' && slots.some((slot) => slot.leftoverFromSlotId === lot.sourceSlotId)
    const available = lot.active !== false && (lot.dinnerCoverage === 'one' || lot.dinnerCoverage === 'more-than-one') && !promised && !slots.some((slot) => slot.leftoverLotIds?.includes(lot.id))
    return available && source?.dinnerReadyAt && source.date < date && meal ? [{ leftoverLotId: lot.id, name: meal.name, cookedDate: source.date }] : []
  })
}

export function failedLeftoverOptions(state: AppStateV4, failure: FailedLeftover): FailedLeftoverOptions {
  const { plan, dependent, meal, recipe } = locate(state, failure)
  const accepted = new Set(correctedOutcomes(state.outcomes).flatMap((outcome) => outcome.acceptance === 'accepted' && outcome.mealId ? [outcome.mealId] : []))
  const meals = state.meals.filter((item) => item.id !== meal.id && mealFitsDate(state, plan, item, recipeFor(item, state.recipes), dependent.date)).map((item) => ({
    mealId: item.id,
    name: item.name,
    plannedDates: plan.slots.filter((slot) => slot.mealId === item.id && !isLeftovers(slot)).map((slot) => slot.date),
    recovery: meal.recoveryMealIds?.includes(item.id) ?? false,
    unfamiliar: Boolean(item.provisional && !accepted.has(item.id)),
  }))
  const rank = (item: typeof meals[number]) => (item.plannedDates.length ? 4 : 0) + (item.unfamiliar ? 2 : 0) + (item.recovery ? 0 : 1)
  meals.sort((a, b) => rank(a) - rank(b))
  const larger = meal.plannedLeftoverDinner && recipe?.ingredients?.length ? ([1.5, 2] as const).filter((amount) => amount > (recipe.leftoverQuantityMultiplier ?? 1)) : []
  const leftovers = availableLeftovers(state, dependent.date).filter((lot) => {
    try { return Boolean(repairFor(state, failure, { kind: 'leftovers', leftoverLotId: lot.leftoverLotId })) } catch { return false }
  })
  return { meals, leftovers, future: ['stop', ...larger], defaultMealId: meals.find((item) => !item.plannedDates.length && !item.unfamiliar)?.mealId }
}

function repairFor(state: AppStateV4, failure: FailedLeftover, replacement: Replacement) {
  const { plan } = locate(state, failure)
  const slotId = failure.dependentSlotId
  return previewRepair(state, plan, replacement.kind === 'meal' ? { slotId, kind: 'recovery', mealId: replacement.mealId } : { slotId, ...replacement })
}

function without<T extends object, K extends keyof T>(value: T, key: K): T {
  const next = { ...value }
  delete next[key]
  return next
}

/** The household after both choices, before repair history is added. */
function repaired(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice) {
  const failure = unresolvedFailedLeftovers(state).find((item) => item.planId === target.planId && item.dependentSlotId === target.dependentSlotId)
  if (!failure) throw new Error('These leftovers no longer need a repair.')
  const options = failedLeftoverOptions(state, failure)
  const { replacement, future } = choice
  if (replacement.kind === 'meal' && !options.meals.some((item) => item.mealId === replacement.mealId) || replacement.kind === 'leftovers' && !options.leftovers.some((item) => item.leftoverLotId === replacement.leftoverLotId)) throw new Error('That dinner no longer fits. Choose another replacement.')
  if (!options.future.includes(future)) throw new Error('Choose what to do the next time you cook this meal.')
  const repair = repairFor(state, failure, replacement)
  const ofMeal = (recipe: AppStateV4['recipes'][number], meal: Meal) => recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id)
  const { meal } = locate(state, failure)
  const next: AppStateV4 = {
    ...state,
    meals: future === 'stop' ? state.meals.map((item) => item.id === meal.id ? without(item, 'plannedLeftoverDinner') : item) : state.meals,
    recipes: state.recipes.map((recipe) => future === 'stop' ? ofMeal(recipe, meal) ? without(recipe, 'leftoverQuantityMultiplier') : recipe : recipe.id === failure.recipeId ? { ...recipe, leftoverQuantityMultiplier: future } : recipe),
    plans: state.plans.map((plan) => repair.plans.find((item) => item.id === plan.id) as Plan | undefined ?? plan),
    leftoverLots: repair.leftoverLots as AppStateV4['leftoverLots'],
  }
  return { failure, next }
}

/** Groceries for unstarted dinners from `since` on. Older dinners nobody recorded are not still to buy. */
function remainingGroceries(state: AppStateV4, since: string): GroceryItem[] {
  return state.plans.filter((plan) => plan.confirmed).flatMap((plan) => buildGroceryList({ ...state, plans: [{ ...plan, slots: plan.slots.filter((slot) => slot.date >= since && isUncooked(slot)) }] }, plan.id).items.map((item) => ({ ...item, id: `${plan.id}/${item.id}` })))
}

function groceryChanges(before: AppStateV4, after: AppStateV4, since: string): FailedLeftoverPreview['groceries'] {
  const group = (items: GroceryItem[]) => {
    const groups = new Map<string, string[]>()
    for (const item of items) {
      const key = `${item.id.split('/')[0]}/${normalizedIngredientLine(item.sourceLines[0])}`
      groups.set(key, [...groups.get(key) ?? [], item.label])
    }
    return groups
  }
  const beforeItems = remainingGroceries(before, since)
  const afterItems = remainingGroceries(after, since)
  const [was, now] = [group(beforeItems), group(afterItems)]
  const changes: FailedLeftoverPreview['groceries'] = { added: [], removed: [], changed: [], manual: [], alreadyShopped: false }
  const shopped = new Set(before.plans.filter((plan) => plan.shopping).map((plan) => plan.id))
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const [old, next] = [was.get(key) ?? [], now.get(key) ?? []]
    if (next.length && shopped.has(key.split('/')[0]) && (next.length > old.length || next.length === 1 && old[0] !== next[0])) changes.alreadyShopped = true
    if (old.length === 1 && next.length === 1) { if (old[0] !== next[0]) changes.changed.push({ before: old[0], after: next[0] }) }
    else if (next.length > old.length) changes.added.push(...next.slice(old.length))
    else changes.removed.push(...old.slice(next.length))
  }
  const alreadyManual = new Set(beforeItems.filter((item) => item.manualQuantityAdjustment).map((item) => item.id))
  changes.manual = afterItems.filter((item) => item.manualQuantityAdjustment && !alreadyManual.has(item.id)).map((item) => item.label)
  return changes
}

/** Fresh food already bought for a later larger batch that would go back to the normal amount. */
function shrunkPerishables(before: AppStateV4, after: AppStateV4, since: string): string[] {
  const shrunk = new Set(before.recipes.filter((recipe) => recipe.leftoverQuantityMultiplier && !after.recipes.find((item) => item.id === recipe.id)?.leftoverQuantityMultiplier).map((recipe) => recipe.id))
  return before.plans.filter((plan) => plan.confirmed).flatMap((plan) => {
    const slots = plan.slots.filter((slot) => slot.date >= since && isUncooked(slot) && !isLeftovers(slot) && slot.recipeId && shrunk.has(slot.recipeId))
    return plan.shopping?.items.filter((item) => item.perishable && item.availability === 'available' && slots.some((slot) => item.sourceSlotIds ? item.sourceSlotIds.includes(slot.id) : slot.mealId && item.mealIds.includes(slot.mealId))).map((item) => item.label) ?? []
  })
}

export function previewFailedLeftover(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice): FailedLeftoverPreview {
  const { failure, next } = repaired(state, target, choice)
  const { recipe, since } = locate(state, failure)
  const { future } = choice
  return {
    groceries: groceryChanges(state, next, since),
    batch: future === 'stop' ? [] : (recipe?.ingredients ?? []).map((line) => ({ before: scaledIngredientLine(line, recipe?.leftoverQuantityMultiplier ?? 1) ?? line, after: scaledIngredientLine(line, future) })),
    uncovered: next.plans.filter((plan) => plan.confirmed).flatMap((plan) => plan.slots.filter((slot) => slot.date >= since && leftoversUncovered(next, plan, slot) && !leftoversUncovered(state, plan, slot)).map((slot) => ({ planId: plan.id, slotId: slot.id, date: slot.date }))),
    perishable: shrunkPerishables(state, next, since),
  }
}

/** Rechecks both choices against `state`, then returns the next household. Never mutates `state`. */
export function confirmFailedLeftover(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice, context: { now: string; newId: () => string; perishableAcknowledged?: boolean }): AppStateV4 {
  const { failure, next } = repaired(state, target, choice)
  const perishable = shrunkPerishables(state, next, locate(state, failure).since).length > 0
  if (perishable && !context.perishableAcknowledged) throw new Error('Confirm that some fresh food you already bought may not be used.')
  const { replacement } = choice
  const revision = {
    id: context.newId(), createdAt: context.now, slotId: failure.dependentSlotId,
    kind: replacement.kind === 'meal' ? 'recovery' as const : replacement.kind,
    ...(replacement.kind === 'leftovers' && { leftoverLotId: replacement.leftoverLotId }),
    ...(replacement.kind === 'takeout' && replacement.takeoutContext && { takeoutContext: replacement.takeoutContext }),
    ...(perishable && { perishableDisposition: 'acknowledged-preservation-risk' as const }),
  }
  return { ...next, plans: next.plans.map((plan) => plan.id === failure.planId ? { ...plan, repairRevisions: [...(plan.repairRevisions ?? []), revision] } : plan) }
}
