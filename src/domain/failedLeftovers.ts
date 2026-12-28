import { freshFoodFor } from './shoppingList'
import type { AppStateV4 } from '../state/schema'
import { batchMultiplier, batchReason, buildGroceryList, normalizedIngredientLine, scaledIngredientLine, type GroceryItem } from './grocery'
import { correctedOutcomes } from './outcomes'
import { clearDependents, previewRepair, replacementChoice, type RepairChoice } from './repair'
import { mealFitsDate, recipeFor } from './weeklyPlan'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]

export type FailedLeftover = { planId: string; sourceSlotId: string; dependentSlotId: string; mealId: string; recipeId?: string; outcomeId: string }
export type FutureBatch = 'stop' | 1.5 | 2
export type Replacement = { kind: 'meal'; mealId: string } | { kind: 'leftovers'; leftoverLotId: string } | { kind: 'takeout'; takeoutContext?: RepairChoice['takeoutContext'] }
/** `others` replaces the dinners from `otherLeftoverDinners`, by slot id. Stopping needs all of them. */
export type FailedLeftoverChoice = { replacement: Replacement; future: FutureBatch; others?: Record<string, Replacement> }
export type ReplacementOptions = {
  meals: Array<{ mealId: string; name: string; plannedDates: string[]; recovery: boolean; unfamiliar: boolean }>
  leftovers: Array<{ leftoverLotId: string; name: string; cookedDate: string }>
  /** Never a dinner already in the week or one the household has not tried. */
  defaultMealId?: string
}
export type FailedLeftoverOptions = ReplacementOptions & { future: FutureBatch[] }
/** Another dinner that loses its leftovers with this change, so it needs a replacement too. `past` is a dinner nobody recorded on a day that has gone by. */
export type OtherLeftoverDinner = { planId: string; slotId: string; date: string; past: boolean; options: ReplacementOptions; replacement?: Replacement }
export type FailedLeftoverPreview = {
  groceries: { added: string[]; removed: string[]; changed: Array<{ before: string; after: string }>; manual: string[] }
  /** Amounts the next time the source recipe is cooked. No `after` means adjust by hand. */
  batch: Array<{ before: string; after?: string }>
  perishable: string[]
  /** Dinners that keep leftovers already made and confirmed. */
  kept: Array<{ slotId: string; date: string }>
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

function availableLeftovers(state: AppStateV4, date: string, spare: boolean): FailedLeftoverOptions['leftovers'] {
  const slots = state.plans.flatMap((plan) => plan.slots)
  return state.leftoverLots.flatMap((lot) => {
    const source = slots.find((slot) => slot.id === lot.sourceSlotId)
    const meal = state.meals.find((item) => item.id === lot.sourceMealId)
    const dependents = slots.filter((slot) => slot.leftoverFromSlotId === lot.sourceSlotId)
    const promised = lot.dinnerCoverage === 'one' ? dependents.length > 0 : dependents.some((slot) => !slot.dinnerReadyAt) && !(spare && dependents.length === 1)
    const available = lot.active !== false && (lot.dinnerCoverage === 'one' || lot.dinnerCoverage === 'more-than-one') && !promised && !slots.some((slot) => slot.leftoverLotIds?.includes(lot.id))
    return available && source?.dinnerReadyAt && source.date < date && meal ? [{ leftoverLotId: lot.id, name: meal.name, cookedDate: source.date }] : []
  })
}

type Target = { planId: string; slotId: string; mealId: string }
/**
 * `spare` also offers the second dinner of a batch that made more than one, while the first is still planned.
 * `cookAgain` offers the target's own meal, cooked, ahead of the others.
 */
type Offer = { spare?: boolean; cookAgain?: boolean }

export function replacementOptions(state: AppStateV4, target: Omit<Target, 'mealId'> & { mealId?: string }, { spare = false, cookAgain = false }: Offer = {}): ReplacementOptions {
  const plan = state.plans.find((item) => item.id === target.planId)!
  const { date } = plan.slots.find((item) => item.id === target.slotId)!
  const recoveryMealIds = state.meals.find((item) => item.id === target.mealId)?.recoveryMealIds
  const accepted = new Set(correctedOutcomes(state.outcomes).flatMap((outcome) => outcome.acceptance === 'accepted' && outcome.mealId ? [outcome.mealId] : []))
  const meals = state.meals.filter((item) => (cookAgain || item.id !== target.mealId) && mealFitsDate(state, plan, item, recipeFor(item, state.recipes), date)).map((item) => ({
    mealId: item.id,
    name: item.name,
    plannedDates: plan.slots.filter((slot) => slot.mealId === item.id && !isLeftovers(slot)).map((slot) => slot.date),
    recovery: recoveryMealIds?.includes(item.id) ?? false,
    unfamiliar: Boolean(item.provisional && !accepted.has(item.id)),
  }))
  const rank = (item: typeof meals[number]) => (item.plannedDates.length ? 8 : 0) + (item.unfamiliar ? 4 : 0) + (item.mealId === target.mealId ? 0 : item.recovery ? 1 : 2)
  meals.sort((a, b) => rank(a) - rank(b))
  const leftovers = availableLeftovers(state, date, spare).filter((lot) => {
    try { return Boolean(clearDependents(state, plan, { slotId: target.slotId, kind: 'leftovers', leftoverLotId: lot.leftoverLotId })) } catch { return false }
  })
  return { meals, leftovers, defaultMealId: meals.find((item) => !item.plannedDates.length && !item.unfamiliar)?.mealId }
}

const isOffered = (options: ReplacementOptions, replacement: Replacement) => replacement.kind === 'takeout'
  || (replacement.kind === 'meal' ? options.meals.some((item) => item.mealId === replacement.mealId) : options.leftovers.some((item) => item.leftoverLotId === replacement.leftoverLotId))

const targetOf = (failure: FailedLeftover): Target => ({ planId: failure.planId, slotId: failure.dependentSlotId, mealId: failure.mealId })

export function failedLeftoverOptions(state: AppStateV4, failure: FailedLeftover): FailedLeftoverOptions {
  const { plan, meal, recipe } = locate(state, failure)
  const source = plan.slots.find((slot) => slot.id === failure.sourceSlotId)!
  // Only amounts larger than the batch that failed, and never less than one already chosen since.
  const larger = meal.plannedLeftoverDinner && recipe?.ingredients?.length ? ([1.5, 2] as const).filter((amount) => amount > batchMultiplier(state.plans, recipe, source) && amount >= (recipe.leftoverQuantityMultiplier ?? 1)) : []
  return { ...replacementOptions(state, targetOf(failure)), future: ['stop', ...larger] }
}

function repairFor(state: AppStateV4, { planId, slotId }: Omit<Target, 'mealId'>, replacement: Replacement) {
  const plan = state.plans.find((item) => item.id === planId)!
  return previewRepair(state, plan, replacementChoice(slotId, replacement))
}

function replaceDinner(state: AppStateV4, target: Target, replacement: Replacement, offer?: Offer): AppStateV4 {
  if (!isOffered(replacementOptions(state, target, offer), replacement)) throw new Error('That dinner no longer fits. Choose another replacement.')
  const repair = repairFor(state, target, replacement)
  return { ...state, plans: state.plans.map((plan) => repair.plans.find((item) => item.id === plan.id) as Plan | undefined ?? plan), leftoverLots: repair.leftoverLots as AppStateV4['leftoverLots'] }
}

/**
 * Settles every other dinner linked to `mealId`, because a meal cannot stop planning leftovers while a dinner
 * is still linked to it and unfinished. Leftovers that were already made keep their dinner.
 */
function releaseLinks(state: AppStateV4, mealId: string): { state: AppStateV4; replace: Target[]; kept: Array<Target & { leftoverLotId: string }>; awaitingFeedback?: string } {
  const canServe = (target: Target, leftoverLotId: string) => {
    try { return Boolean(repairFor(state, target, { kind: 'leftovers', leftoverLotId })) } catch { return false }
  }
  const replace: Target[] = []
  const kept: Array<Target & { leftoverLotId: string }> = []
  let awaitingFeedback: string | undefined
  const plans = state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => {
    const source = slot.leftoverFromSlotId && slot.mealId === mealId && plan.slots.find((item) => item.id === slot.leftoverFromSlotId)
    if (!source) return slot
    const reported = state.outcomes.some((outcome) => outcome.planId === plan.id && outcome.planSlotId === source.id)
    if (source.dinnerReadyAt && (!source.feedbackDismissed || (!slot.dinnerReadyAt && !reported))) { awaitingFeedback ??= source.date; return slot }
    if (slot.dinnerReadyAt) { if (!slot.feedbackDismissed) awaitingFeedback ??= slot.date; return slot }
    const lot = source.dinnerReadyAt && !leftoversUncovered(state, plan, slot) && state.leftoverLots.find((item) => item.sourceSlotId === source.id && canServe({ planId: plan.id, slotId: slot.id, mealId }, item.id))
    if (lot) {
      kept.push({ planId: plan.id, slotId: slot.id, mealId, leftoverLotId: lot.id })
      return { ...without(without(slot, 'leftoverFromSlotId'), 'recipeId'), leftoverLotIds: [lot.id] }
    }
    replace.push({ planId: plan.id, slotId: slot.id, mealId })
    return slot
  }) }))
  return { state: { ...state, plans }, replace, kept, awaitingFeedback }
}

const attempt = (state: AppStateV4, target: Target, replacement?: Replacement, offer?: Offer) => {
  try { return replacement && replaceDinner(state, target, replacement, offer) } catch { return undefined }
}

/** What each dinner could become, in order, starting from the household's picks. Each one's options account for the choices before it. */
export function settleDinners(state: AppStateV4, targets: Target[], picks: Record<string, Replacement> | undefined, today: string, offer?: Offer): OtherLeftoverDinner[] {
  let current = state
  return targets.map((target) => {
    const slot = current.plans.find((plan) => plan.id === target.planId)!.slots.find((item) => item.id === target.slotId)!
    const options = replacementOptions(current, target, offer)
    const past = slot.date < today
    const chosen = picks?.[target.slotId] ?? (past ? { kind: 'takeout' as const } : options.defaultMealId ? { kind: 'meal' as const, mealId: options.defaultMealId } : undefined)
    const next = attempt(current, target, chosen, offer)
    current = next ?? current
    return { planId: target.planId, slotId: target.slotId, date: slot.date, past, options, ...(next && { replacement: chosen }) }
  })
}

/** The other dinners to replace when stopping. */
export function otherLeftoverDinners(state: AppStateV4, failure: FailedLeftover, choice: { replacement?: Replacement; others?: Record<string, Replacement> }, today = locate(state, failure).since): OtherLeftoverDinner[] {
  const released = releaseLinks(attempt(state, targetOf(failure), choice.replacement) ?? state, failure.mealId)
  return settleDinners(released.state, released.replace.filter((target) => target.slotId !== failure.dependentSlotId), choice.others, today)
}

function without<T extends object, K extends keyof T>(value: T, key: K): T {
  const next = { ...value }
  delete next[key]
  return next
}

/** The household after every choice, before repair history is added. */
function repaired(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice) {
  const failure = unresolvedFailedLeftovers(state).find((item) => item.planId === target.planId && item.dependentSlotId === target.dependentSlotId)
  if (!failure) throw new Error('These leftovers no longer need a repair.')
  const { future } = choice
  if (!failedLeftoverOptions(state, failure).future.includes(future)) throw new Error('Choose what to do the next time you cook this meal.')
  const { meal } = locate(state, failure)
  const replaced: Array<{ planId: string; slotId: string; replacement: Replacement }> = [{ ...targetOf(failure), replacement: choice.replacement }]
  let next = replaceDinner(state, targetOf(failure), choice.replacement)
  if (future !== 'stop') return { failure, replaced, kept: [], next: { ...next, recipes: next.recipes.map((recipe) => recipe.id === failure.recipeId ? { ...recipe, leftoverQuantityMultiplier: future } : recipe) } }
  const released = releaseLinks(next, meal.id)
  if (released.awaitingFeedback) throw new Error(`Finish the feedback for ${meal.name} on ${released.awaitingFeedback} before you stop planning its leftovers.`)
  next = released.state
  for (const other of released.replace) {
    const replacement = choice.others?.[other.slotId]
    if (!replacement) throw new Error('Choose a new dinner for each night that relied on these leftovers.')
    next = replaceDinner(next, other, replacement)
    replaced.push({ ...other, replacement })
  }
  return { failure, replaced, kept: released.kept, next: {
    ...next,
    meals: next.meals.map((item) => item.id === meal.id ? without(item, 'plannedLeftoverDinner') : item),
    recipes: next.recipes.map((recipe) => recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id) ? without(recipe, 'leftoverQuantityMultiplier') : recipe),
  } }
}

/** Groceries for unstarted dinners from `since` on. Older dinners nobody recorded are not still to buy. */
function remainingGroceries(state: AppStateV4, since: string): GroceryItem[] {
  return state.plans.filter((plan) => plan.confirmed).flatMap((plan) => buildGroceryList({ ...state, plans: [{ ...plan, slots: plan.slots.filter((slot) => slot.date >= since && isUncooked(slot)) }] }, plan.id).items.map((item) => ({ ...item, id: `${plan.id}/${item.id}` })))
}

export function groceryChanges(before: AppStateV4, after: AppStateV4, since: string): FailedLeftoverPreview['groceries'] {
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
  const changes: FailedLeftoverPreview['groceries'] = { added: [], removed: [], changed: [], manual: [] }
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const [old, next] = [was.get(key) ?? [], now.get(key) ?? []]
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
    return [...new Set(freshFoodFor(before, plan).filter((food) => slots.some((slot) => slot.id === food.slotId)).map((food) => food.item))].map((item) => item.label)
  })
}

export function previewFailedLeftover(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice): FailedLeftoverPreview {
  const { failure, replaced, kept, next } = repaired(state, target, choice)
  const { recipe, since } = locate(state, failure)
  const { future } = choice
  const dateOf = (slotId: string) => state.plans.flatMap((plan) => plan.slots).find((slot) => slot.id === slotId)!.date
  // A meal picked for an older night adds groceries too.
  const groceriesSince = [since, ...replaced.filter((item) => item.replacement.kind === 'meal').map((item) => dateOf(item.slotId))].sort()[0]
  return {
    groceries: groceryChanges(state, next, groceriesSince),
    batch: future === 'stop' || future === recipe?.leftoverQuantityMultiplier ? [] : (recipe?.ingredients ?? []).map((line) => ({ before: scaledIngredientLine(line, recipe?.leftoverQuantityMultiplier ?? 1) ?? line, after: scaledIngredientLine(line, future) })),
    perishable: shrunkPerishables(state, next, since),
    kept: kept.map(({ slotId }) => ({ slotId, date: dateOf(slotId) })),
  }
}

/** Rechecks every choice against `state`, then returns the next household. Never mutates `state`. */
export function confirmFailedLeftover(state: AppStateV4, target: Pick<FailedLeftover, 'planId' | 'dependentSlotId'>, choice: FailedLeftoverChoice, context: { now: string; newId: () => string; perishableAcknowledged?: boolean }): AppStateV4 {
  const { failure, replaced, kept, next } = repaired(state, target, choice)
  const perishable = shrunkPerishables(state, next, locate(state, failure).since).length > 0
  if (perishable && !context.perishableAcknowledged) throw new Error('Confirm that some fresh food you already bought may not be used.')
  const replacements = replaced.map(({ planId, slotId, replacement }) => ({ planId, revision: {
    id: context.newId(), createdAt: context.now, slotId,
    kind: replacement.kind === 'meal' ? 'recovery' as const : replacement.kind,
    ...(replacement.kind === 'leftovers' && { leftoverLotId: replacement.leftoverLotId }),
    ...(replacement.kind === 'takeout' && replacement.takeoutContext && { takeoutContext: replacement.takeoutContext }),
    ...(perishable && { perishableDisposition: 'acknowledged-preservation-risk' as const }),
    ...(slotId === failure.dependentSlotId && failure.recipeId && { reason: batchReason(failure.recipeId, choice.future === 'stop' ? 1 : choice.future) }),
  } }))
  // No kind: the dinner is unchanged, so its feedback must not count as a recovery.
  const unchanged = kept.map(({ planId, slotId, leftoverLotId }) => ({ planId, revision: { id: context.newId(), createdAt: context.now, slotId, leftoverLotId, reason: 'Kept its confirmed leftovers' } }))
  const revisions = [...replacements, ...unchanged]
  return { ...next, plans: next.plans.map((plan) => {
    const added = revisions.filter((item) => item.planId === plan.id).map((item) => item.revision)
    return added.length ? { ...plan, repairRevisions: [...(plan.repairRevisions ?? []), ...added] } : plan
  }) }
}
