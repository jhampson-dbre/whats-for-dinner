import { sameValue, validSharedState } from '../state/records'
import type { AppStateV4 } from '../state/schema'
import { dinnerIssues } from './dinnerIssues'
import { namesClash, type GroceryName } from './groceryGroups'
import { wastesFreshFood } from './shoppingList'
import { lostCheck, reopenShopping, sharedName, usedLines } from './swaps'
import { mealRecipes, recheck } from './upkeep'
import type { Meal } from './upkeep'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]
type Household = AppStateV4['household']
type Shopping = NonNullable<Plan['shopping']>

export type Reapplied =
  /**
   * `rechecks` counts meals whose earlier confirmation no longer covers what they are checked against.
   * `replaces` says that something they changed would not be kept.
   */
  | { kind: 'ready'; next: AppStateV4; rechecks: number; replaces: boolean }
  | { kind: 'redo'; reason: string }

/** Thrown inside, and returned as `redo`: the change has to be made again from the household's version. */
class Redo extends Error {}

const byId = <T extends { id?: string }>(items: T[] = []) => new Map(items.map((item) => [item.id, item]))
const lower = (text: string) => text.trim().toLowerCase()
/** What a dinner is. These fields only make sense together. */
const dinnerFields = ['mealId', 'recipeId', 'leftoverFromSlotId', 'leftoverLotIds', 'leftoverDependencyIds']

const changedKeys = (before: object, after: object) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !sameValue((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key]))

function take<T extends object>(from: object, onto: T, keys: string[]): T {
  const next = { ...onto } as Record<string, unknown>
  for (const key of keys) {
    const value = (from as Record<string, unknown>)[key]
    if (value === undefined) delete next[key]
    else next[key] = value
  }
  return next as T
}

/** Puts what the draft changed since `base` onto `current`. `merge` settles an item that both have. */
function mergeList<T extends { id?: string }>(base: T[] = [], draft: T[] = [], current: T[] = [], merge: (before: T, mine: T, theirs: T) => T): T[] {
  const [before, mine, theirs] = [byId(base), byId(draft), byId(current)]
  if (draft.some((item) => before.has(item.id) && !theirs.has(item.id) && !sameValue(before.get(item.id), item))) throw new Redo('Something you changed was removed in the meantime. Make your change again if it still matters.')
  return [
    ...current.filter((item) => !before.has(item.id) || mine.has(item.id)).map((item) => {
      const [prior, changed] = [before.get(item.id), mine.get(item.id)]
      return prior && changed && !sameValue(prior, changed) ? merge(prior, changed, item) : item
    }),
    ...draft.filter((item) => !before.has(item.id) && !theirs.has(item.id)),
  ]
}

const mergeFields = <T extends object>(before: T, mine: T, theirs: T): T => take(mine, theirs, changedKeys(before, mine))

function mergeNames(base: GroceryName[] = [], draft: GroceryName[] = [], current: GroceryName[] = []): GroceryName[] {
  const redo = ({ name }: GroceryName) => new Redo(`How ${name} is listed was changed in the meantime. Look at the shopping list again before you change it.`)
  const removed = base.find((item) => !byId(draft).has(item.id) && byId(current).has(item.id) && !sameValue(byId(current).get(item.id), item))
  if (removed) throw redo(removed)
  // Two people who put the same items together have said one thing.
  const said = draft.filter((item) => byId(base).has(item.id) || !current.some((other) => other.name === item.name && other.as === item.as))
  const names = mergeList(base, said, current, (before, mine, theirs) => {
    if (!sameValue(before, theirs) && !sameValue(mine, theirs)) throw redo(before)
    return mine
  })
  const clash = sameValue(base, draft) || namesClash(draft) || namesClash(current) ? undefined : namesClash(names)
  if (clash) throw redo(clash)
  return names
}

function mergeHousehold(base: Household, draft: Household, current: Household): Household {
  const nights = (household: Household, date: string) => household.scheduleExceptions.filter((item) => item.date === date)
  const dates = [...new Set([...base.scheduleExceptions, ...draft.scheduleExceptions].map((item) => item.date))].filter((date) => !sameValue(nights(base, date), nights(draft, date)))
  // What a restriction says and who it is for are one statement. Half of each would be one that nobody made.
  const removed = base.hardRestrictions.find((item) => !byId(draft.hardRestrictions).has(item.id) && byId(current.hardRestrictions).has(item.id) && !sameValue(byId(current.hardRestrictions).get(item.id), item))
  if (removed) throw new Redo(`${removed.label} was changed in the meantime. Look at the restriction again before you remove it.`)
  const removedSwap = base.swaps?.find((item) => !byId(draft.swaps).has(item.id) && byId(current.swaps).has(item.id) && !sameValue(byId(current.swaps).get(item.id), item))
  if (removedSwap) throw new Redo(`${removedSwap.use} was changed in the meantime. Look at the swap again before you remove it.`)
  const swaps = mergeList(base.swaps, draft.swaps, current.swaps, (before, mine, theirs) => {
    if (!sameValue(before, theirs) && !sameValue(mine, theirs)) throw new Redo(`${before.use} was changed in the meantime. Look at the swap again before you change it.`)
    return mine
  })
  const clash = !sameValue(base.swaps, draft.swaps) && sharedName(swaps)
  if (clash) throw new Redo(`${clash[0].use} and ${clash[1].use} are both for ${clash[1].from}. Look at the swaps again before you add yours.`)
  const groceryNames = mergeNames(base.groceryNames, draft.groceryNames, current.groceryNames)
  return {
    ...(swaps.length && { swaps }), ...(groceryNames.length && { groceryNames }),
    diners: mergeList(base.diners, draft.diners, current.diners, mergeFields),
    hardRestrictions: mergeList(base.hardRestrictions, draft.hardRestrictions, current.hardRestrictions, (before, mine, theirs) => {
      if (!sameValue(before, theirs) && !sameValue(mine, theirs)) throw new Redo(`${before.label} was changed in the meantime. Look at the restriction again before you change it.`)
      return mine
    }),
    // One date has one setting, whoever made its record.
    scheduleExceptions: [...current.scheduleExceptions.filter((item) => !dates.includes(item.date)), ...draft.scheduleExceptions.filter((item) => dates.includes(item.date))],
  }
}

/** Lists of ids are linked to other records, so two different edits of one are not put together. */
function mergeLinked<T extends Record<string, unknown>>(before: T, mine: T, theirs: T, links: string[], name: string): T {
  const both = changedKeys(before, mine).filter((key) => links.includes(key) && !sameValue(before[key], theirs[key]) && !sameValue(mine[key], theirs[key]))
  if (both.length) throw new Redo(`${name} was changed in the same place. Make your change again from the household’s version.`)
  return mergeFields(before, mine, theirs)
}

function mergeMeal(before: Meal, mine: Meal, theirs: Meal): Meal {
  const next = mergeLinked(before, mine, theirs, ['recipeIds', 'adaptations', 'recoveryMealIds'], theirs.name)
  const reviewed = !sameValue(before.safetyReview, mine.safetyReview) && !sameValue(before.safetyReview, theirs.safetyReview)
  if (reviewed && mine.safetyReview !== theirs.safetyReview) throw new Redo(`${theirs.name}’s compatibility was changed too. Check the meal again.`)
  return next
}

function mergeSlot(before: Slot, mine: Slot, theirs: Slot): Slot {
  const [ours, others] = [changedKeys(before, mine), changedKeys(before, theirs)]
  const onlyDinner = (keys: string[]) => keys.every((key) => dinnerFields.includes(key))
  if (!others.length) return mine
  if (onlyDinner(ours) && onlyDinner(others)) return take(mine, theirs, dinnerFields)
  if ([...ours, ...others].some((key) => dinnerFields.includes(key)) || ours.some((key) => others.includes(key))) throw new Redo('That dinner was changed or recorded in the meantime. Look at it again before you change it.')
  return take(mine, theirs, ours)
}

const covers = ({ sourceSlotIds, sourceLines }: Shopping['items'][number]) => JSON.stringify([sourceSlotIds, sourceLines])

function mergePlan(before: Plan, mine: Plan, theirs: Plan): Plan {
  const keys = changedKeys(before, mine).filter((key) => !['slots', 'shopping', 'repairRevisions'].includes(key))
  const next: Plan = { ...take(mine, theirs, keys), slots: mergeList(before.slots, mine.slots, theirs.slots, mergeSlot) }
  const revisions = mergeList(before.repairRevisions, mine.repairRevisions, theirs.repairRevisions, mergeFields)
  if (revisions.length) next.repairRevisions = revisions
  if (!mine.shopping || sameValue(before.shopping, mine.shopping)) return next

  const newTrip = !sameValue(before.shopping?.trips, mine.shopping.trips)
  if (newTrip && (!sameValue(before.shopping, theirs.shopping) || !sameValue(before.slots, theirs.slots))) throw new Redo('The shopping list changed too. Look at it, then record the trip again.')
  // Two people who check the same line each make a record for it. Keep the one that is saved.
  const saved = theirs.shopping?.items ?? []
  const prior = byId(before.shopping?.items)
  const twin = (item: Shopping['items'][number]) => prior.has(item.id) ? undefined : saved.find((other) => !prior.has(other.id) && covers(other) === covers(item))
  const twins = new Map(mine.shopping.items.flatMap((item) => { const other = twin(item); return other ? [[other.id, item] as const] : [] }))
  const items = mergeList(before.shopping?.items, mine.shopping.items.filter((item) => !twin(item)), saved, mergeFields)
    .map((item) => { const own = twins.get(item.id); return own ? { ...item, availability: own.availability, perishable: own.perishable } : item })
  return { ...next, shopping: { ...(newTrip ? mine.shopping : theirs.shopping ?? mine.shopping), items } }
}

/** Whether what was confirmed for this meal in `reviewed` still covers everything it has to be checked against in `next`. */
function stillConfirmed(reviewed: AppStateV4, next: AppStateV4, id: string): boolean {
  const meal = reviewed.meals.find((item) => item.id === id)
  if (meal?.safetyReview !== 'approved') return false
  const restrictions = (state: AppStateV4) => state.household.hardRestrictions.filter((item) => !item.dinerId || state.household.diners.some((diner) => diner.id === item.dinerId && diner.active))
  const cooked = (state: AppStateV4) => mealRecipes(state, state.meals.find((item) => item.id === id)!).map((recipe) => [recipe.id, usedLines(state, recipe)])
  return restrictions(next).every((item) => restrictions(reviewed).some((other) => sameValue(other, item))) && sameValue(cooked(reviewed), cooked(next))
    && !lostCheck(reviewed, next, mealRecipes(next, next.meals.find((item) => item.id === id)!))
}

function checkDiners(current: AppStateV4, next: AppStateV4) {
  const here = (state: AppStateV4, dinerId?: string) => state.household.diners.some((diner) => diner.active && diner.id === dinerId)
  if (current.household.diners.some((diner) => diner.active) && !next.household.diners.some((diner) => diner.active)) throw new Redo('That would leave nobody at the table. Look at the diners again.')
  // A restriction for someone who is not at the table applies to nobody.
  const unused = next.household.hardRestrictions.find((item) => item.dinerId && !here(next, item.dinerId) && (here(current, item.dinerId) || !current.household.hardRestrictions.some((other) => other.id === item.id && other.dinerId === item.dinerId)))
  if (unused) throw new Redo(`${unused.label} is for someone who is no longer at the table. Choose who it applies to.`)
}

function checkNames(draft: AppStateV4, base: AppStateV4, next: AppStateV4) {
  const taken = (own: { id: string; name: string }[], was: { id: string; name: string }[], all: { id: string; name: string }[]) => own.find((item) => was.find((other) => other.id === item.id)?.name !== item.name && all.some((other) => other.id !== item.id && lower(other.name) === lower(item.name)))
  const name = taken(draft.household.diners, base.household.diners, next.household.diners) ?? taken(draft.meals, base.meals, next.meals)
  if (name) throw new Redo(`${name.name} is already in the household’s version.`)
  const imported = draft.recipes.find((recipe) => recipe.externalId && !base.recipes.some((other) => other.id === recipe.id) && next.recipes.some((other) => other.id !== recipe.id && other.externalId === recipe.externalId))
  if (imported) throw new Redo(`${imported.title} is already in the household’s version.`)
}

/** Whether anything they changed since `base` is missing from `next`. */
function replacesTheirs(base: AppStateV4, current: AppStateV4, next: AppStateV4): boolean {
  const records = ({ household, meals, recipes, plans, leftoverLots, outcomes }: AppStateV4) => new Map<string, object>([
    ...household.diners.map((item) => [`diner ${item.id}`, item] as const), ...household.hardRestrictions.map((item) => [`restriction ${item.id}`, item] as const), ...(household.swaps ?? []).map((item) => [`swap ${item.id}`, item] as const), ...(household.groceryNames ?? []).map((item) => [`grocery name ${item.id}`, item] as const),
    ...household.scheduleExceptions.map((item) => [`night ${item.date}`, { ...item, id: undefined }] as const),
    ...meals.map((item) => [`meal ${item.id}`, item] as const), ...recipes.map((item) => [`recipe ${item.id}`, item] as const),
    ...plans.flatMap((plan) => [...plan.slots.map((item) => [`slot ${item.id}`, item] as const), ...(plan.shopping?.items ?? []).map((item) => [`item ${plan.id} ${item.id}`, item] as const)]),
    ...leftoverLots.map((item) => [`lot ${item.id}`, item] as const), ...outcomes.map((item) => [`outcome ${item.id}`, item] as const),
  ])
  const [before, theirs, after] = [records(base), records(current), records(next)]
  return [...theirs].some(([key, item]) => { const kept = after.get(key); const changed = changedKeys(before.get(key) ?? {}, item); return changed.length > 0 && (!kept || changedKeys(item, kept).some((field) => changed.includes(field))) })
    // Something they removed, such as a restriction, comes back.
    || [...before.keys()].some((key) => !theirs.has(key) && after.has(key))
}

/** `unchecked` is `next` before any meal lost its confirmation. Only a dinner that this person did not touch is judged by it. */
function checkDinners(base: AppStateV4, draft: AppStateV4, current: AppStateV4, next: AppStateV4, unchecked: AppStateV4) {
  const find = (state: AppStateV4, planId: string, slotId: string) => { const plan = state.plans.find((item) => item.id === planId); const slot = plan?.slots.find((item) => item.id === slotId); return plan && slot ? { plan, slot } : undefined }
  const issues = (state: AppStateV4, planId: string, slotId: string) => { const found = find(state, planId, slotId); return found ? dinnerIssues(state, found.plan, found.slot) : [] }
  const ownChange = (planId: string, slotId: string) => { const [was, mine] = [find(base, planId, slotId), find(draft, planId, slotId)]; return Boolean(mine) && (!was || changedKeys(was.slot, mine!.slot).some((key) => dinnerFields.includes(key))) }
  for (const plan of next.plans.filter((item) => item.confirmed)) {
    const theirs = current.plans.find((item) => item.id === plan.id)
    const own = plan.slots.some((slot) => ownChange(plan.id, slot.id))
    if (!theirs) {
      const dates = new Set(plan.slots.map((slot) => slot.date))
      if (current.plans.some((other) => other.confirmed && !base.plans.some((item) => item.id === other.id) && other.slots.some((slot) => dates.has(slot.date)))) throw new Redo('Someone else planned some of the same dates. Look at that week first.')
    } else if (own && !sameValue(theirs.shopping, base.plans.find((item) => item.id === plan.id)?.shopping) && wastesFreshFood(current, next, [])) {
      throw new Redo('Fresh food was bought for a dinner you changed. Look at it again before you change it.')
    }
    for (const slot of plan.slots) {
      // Starting to cook relies on the same checks as choosing the dinner.
      const mine = ownChange(plan.id, slot.id) || Boolean(slot.cookingStartedAt && !find(current, plan.id, slot.id)?.slot.cookingStartedAt)
      const known = [...issues(draft, plan.id, slot.id), ...(mine ? [] : issues(current, plan.id, slot.id))]
      if (dinnerIssues(mine ? next : unchecked, plan, slot).some((issue) => !known.includes(issue))) throw new Redo('A planned dinner would no longer work with both changes. Make yours again from the household’s version.')
    }
  }
  const used = next.plans.flatMap((plan) => plan.slots.flatMap((slot) => [...(slot.leftoverLotIds ?? []), ...(slot.leftoverFromSlotId ? [slot.leftoverFromSlotId] : [])]))
  if (new Set(used).size !== used.length) throw new Redo('Those leftovers are planned for another dinner now. Choose again.')
}

/**
 * Works out the household's version with this person's unsaved change made to it, for them to review.
 * Where both changed the same thing, theirs wins only because they are shown both and choose it.
 * Anything that would guess at safety, or at a dinner's history, has to be made again instead.
 */
export function reapplyChange(base: AppStateV4, unsaved: AppStateV4, current: AppStateV4, today: string): Reapplied {
  // The screens clear a value by setting it to undefined. Saved records leave it out.
  const draft = JSON.parse(JSON.stringify(unsaved)) as AppStateV4
  try {
    const answered = (state: AppStateV4) => new Set(state.outcomes.filter((item) => !base.outcomes.some((other) => other.id === item.id)).map((item) => item.planSlotId))
    const [mine, theirs] = [answered(draft), answered(current)]
    if ([...mine].some((slotId) => theirs.has(slotId))) throw new Redo('Feedback for that dinner was saved in the meantime. Look at it, then correct it if you need to.')
    const together: AppStateV4 = {
      ...current,
      household: mergeHousehold(base.household, draft.household, current.household),
      meals: mergeList(base.meals, draft.meals, current.meals, mergeMeal),
      recipes: mergeList(base.recipes, draft.recipes, current.recipes, (before, own, saved) => mergeLinked(before, own, saved, ['mealId'], saved.title)),
      plans: mergeList(base.plans, draft.plans, current.plans, mergePlan),
      leftoverLots: mergeList(base.leftoverLots, draft.leftoverLots, current.leftoverLots, mergeFields),
      outcomes: mergeList(base.outcomes, draft.outcomes, current.outcomes, mergeFields),
    }
    // Either of them may have bought something under a name that the other has changed.
    const merged = [draft, current].every((seen) => sameValue(seen.household.swaps, together.household.swaps)) ? together : reopenShopping([draft, current], together, today)
    checkDiners(current, merged)
    checkNames(draft, base, merged)
    let rechecks = 0
    const meals = merged.meals.map((meal) => {
      if (meal.safetyReview !== 'approved' || stillConfirmed(draft, merged, meal.id) || stillConfirmed(current, merged, meal.id)) return meal
      if (base.meals.find((item) => item.id === meal.id)?.safetyReview !== 'approved' && draft.meals.find((item) => item.id === meal.id)?.safetyReview === 'approved') throw new Redo(`What ${meal.name} has to be checked against has changed. Check the meal again.`)
      rechecks += 1
      return recheck(meal)
    })
    const next = { ...merged, meals }
    // Without a restriction nothing has to be confirmed, so an old confirmation is dropped without a word.
    if (!next.household.hardRestrictions.length) rechecks = 0
    if (!validSharedState(next)) throw new Redo('Your change no longer fits the household’s version. Make it again from there.')
    checkDinners(base, draft, current, next, merged)
    return { kind: 'ready', next, rechecks, replaces: replacesTheirs(base, current, merged) }
  } catch (error) {
    if (error instanceof Redo) return { kind: 'redo', reason: error.message }
    throw error
  }
}
