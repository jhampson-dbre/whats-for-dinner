import type { AppStateV4 } from '../state/schema'
import { buildGroceryList, combinedLabel, exceeds, normalizedIngredientLine } from './grocery'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]
type Shopping = NonNullable<Plan['shopping']>
type Item = Shopping['items'][number] & { id: string }
type Trip = NonNullable<Shopping['trips']>[number]
type Availability = Item['availability']

export type RowStatus = 'open' | 'checked' | 'partly-checked' | 'unavailable' | 'rest-unavailable'
/** What one dinner needs of one ingredient. */
export type ShoppingLine = { slotId: string; mealId: string; label: string; checked: boolean; unavailable: boolean }
export type ShoppingRow = { id: string; label: string; status: RowStatus; perishable: boolean; adjustByHand: boolean; lines: ShoppingLine[]; /** Something with this ingredient is marked unavailable, even if this row is checked. */ marked: boolean }
export type TripRecord = { id: string; confirmedAt: string; incompleteMeals: string[]; rows: Array<{ label: string; status: RowStatus; meals: string[] }> }
type Need = { key: string; slotId: string; mealId: string; label: string; sourceLines: string[]; item?: Item; otherAmount?: Item }

const findPlan = (state: AppStateV4, planId: string) => state.plans.find((plan) => plan.id === planId && plan.confirmed)
const keyOf = (item: { sourceLines: string[] }) => normalizedIngredientLine(item.sourceLines[0] ?? '')
/** Lists saved in one browser before items had ids still need something stable to refer to. */
const itemsOf = (plan?: Plan): Item[] => plan?.shopping?.items.map((item, index) => ({ ...item, id: item.id ?? `saved_${index}` })) ?? []
const covers = (item: Shopping['items'][number], slot: { id: string; mealId?: string }, line: string) => item.sourceSlotIds
  ? item.sourceSlotIds.some((id, index) => id === slot.id && item.sourceLines[index] === line)
  : item.sourceLines.includes(line) && Boolean(slot.mealId && item.mealIds.includes(slot.mealId))
const unavailableKeys = (items: Shopping['items']) => new Set(items.filter((item) => item.availability === 'unavailable').flatMap((item) => item.sourceLines.map(normalizedIngredientLine)))

/**
 * Every ingredient each dinner in the week needs, with the saved item that says how it stands. `mayTake` limits which
 * dinners can claim a purchase in another amount that was made for a different date.
 */
function needs(state: AppStateV4, plan: Plan, mayTake: (slotId: string, item: Item) => boolean = () => true): Need[] {
  const items = itemsOf(plan)
  // An item bought for this one need is only enough while the need is for the same amount.
  const enough = (item: Item, { label, sourceLines }: Need) => item.sourceLines.length !== sourceLines.length || item.label === label || item.availability === 'unavailable'
  const all = plan.slots.flatMap((slot) => {
    const alone = { ...state, plans: state.plans.map((other) => other.id === plan.id ? { ...plan, slots: [slot] } : other) }
    return buildGroceryList(alone, plan.id).items.map(({ label, sourceLines }): Need => {
      const need = { key: normalizedIngredientLine(sourceLines[0]), slotId: slot.id, mealId: slot.mealId!, label, sourceLines }
      return { ...need, item: items.filter((item) => sourceLines.every((line) => covers(item, slot, line)) && enough(item, need)).at(-1) }
    })
  })
  // Food follows its meal to another date. Saved items keep the dinner they were bought for, so look for ones that dinner no longer needs.
  const free = new Map(items.map((item) => [item.id, item.sourceLines.filter((line, index) => item.sourceSlotIds && !all.some((need) => need.slotId === item.sourceSlotIds![index] && need.sourceLines.includes(line)))]))
  const take = (lines: string[], wanted: string[]) => wanted.reduce<string[] | undefined>((left, line) => left?.includes(line) ? left.filter((_, index) => index !== left.indexOf(line)) : undefined, lines)
  for (const need of all) {
    if (need.item) continue
    const matches = items.filter((item) => item.mealIds.includes(need.mealId) && take(free.get(item.id)!, need.sourceLines) && enough(item, need))
    need.item = matches.filter((item) => item.availability === 'available').at(-1) ?? matches.at(-1)
    if (need.item) free.set(need.item.id, take(free.get(need.item.id)!, need.sourceLines)!)
  }
  // An older item can cover several dinners. If they now need more than it holds, the ones that grew are open again.
  for (const item of items) {
    const covered = all.filter((need) => need.item === item)
    if (item.availability !== 'available' || item.sourceLines.length < 2 || !covered.length || !exceeds(combinedLabel(covered.map((need) => need.label)), item.label)) continue
    for (const need of covered) if (need.label !== combinedLabel(need.sourceLines)) { need.item = undefined; need.otherAmount = item }
  }
  // What was bought before the amount changed is not enough to check a row, but it is still meant for the dinner.
  const bought = items.filter((item) => item.availability === 'available')
  const rest = all.filter((need) => !need.otherAmount)
  for (const need of rest) need.otherAmount = bought.filter((item) => item !== need.item && need.sourceLines.every((line) => covers(item, { id: need.slotId, mealId: need.mealId }, line))).at(-1)
  for (const need of rest) {
    if (need.otherAmount) continue
    need.otherAmount = bought.filter((item) => item !== need.item && item.mealIds.includes(need.mealId) && take(free.get(item.id)!, need.sourceLines) && mayTake(need.slotId, item)).at(-1)
    if (need.otherAmount) free.set(need.otherAmount.id, take(free.get(need.otherAmount.id)!, need.sourceLines)!)
  }
  return all
}

export function statusOf(lines: Array<{ checked: boolean; unavailable: boolean }>): RowStatus {
  const checked = lines.filter((line) => line.checked).length
  if (checked === lines.length) return 'checked'
  if (lines.some((line) => line.unavailable)) return checked ? 'rest-unavailable' : 'unavailable'
  return checked ? 'partly-checked' : 'open'
}

function rowsWithNeeds(state: AppStateV4, plan: Plan) {
  const all = needs(state, plan)
  const unavailable = unavailableKeys(plan.shopping?.items ?? [])
  return buildGroceryList(state, plan.id).items.map((grocery) => {
    const key = normalizedIngredientLine(grocery.sourceLines[0])
    const matching = all.filter((need) => need.key === key && grocery.sourceSlotIds.includes(need.slotId))
    const lines = matching.map((need) => {
      const checked = need.item?.availability === 'available'
      return { slotId: need.slotId, mealId: need.mealId, label: need.label, checked, unavailable: !checked && unavailable.has(key) }
    })
    const row: ShoppingRow = {
      id: grocery.id, label: grocery.label, status: statusOf(lines), lines, marked: unavailable.has(key), adjustByHand: grocery.manualQuantityAdjustment === true,
      perishable: matching.some((need) => need.item?.availability === 'available' && need.item.perishable),
    }
    return { row, needs: matching }
  })
}

const asTrip = (id: string, confirmedAt: string, incompleteMealIds: string[], items: Item[]): Trip => {
  const ids = (availability: Availability) => items.filter((item) => item.availability === availability).map((item) => item.id)
  return { id, confirmedAt, incompleteMealIds, checkedItemIds: ids('available'), unavailableItemIds: ids('unavailable'), uncheckedItemIds: ids('skipped') }
}

/** Confirmations so far. A list confirmed before trips existed is itself its first trip. */
function tripsOf(plan: Plan | undefined, newId: () => string = () => 'first'): Trip[] {
  const shopping = plan?.shopping
  if (!shopping) return []
  if (shopping.trips?.length || !shopping.confirmedAt) return shopping.trips ?? []
  return [asTrip(newId(), shopping.confirmedAt, shopping.skippedIncompleteMealIds, itemsOf(plan))]
}

/** Saves a changed list. Past confirmations are kept as they were. */
function withItems(state: AppStateV4, plan: Plan, items: Item[], trip?: Trip): AppStateV4 {
  const trips = [...tripsOf(plan, () => crypto.randomUUID()), ...(trip ? [trip] : [])]
  const shopping: Shopping = { ...(plan.shopping ?? { partial: false, skippedIncompleteMealIds: [] }), items, ...(trips.length && { trips }) }
  return { ...state, plans: state.plans.map((other) => other.id === plan.id ? { ...plan, shopping } : other) }
}

const newItem = (need: Need, availability: Availability): Item => ({
  id: crypto.randomUUID(), label: need.label, sourceLines: need.sourceLines, sourceSlotIds: need.sourceLines.map(() => need.slotId), mealIds: [need.mealId], perishable: false, availability,
})

export function shoppingList(state: AppStateV4, planId: string): { rows: ShoppingRow[]; incompleteSlotIds: string[]; changedSinceTrip: boolean } {
  const plan = findPlan(state, planId)
  if (!plan) return { rows: [], incompleteSlotIds: [], changedSinceTrip: false }
  const { incompleteMeals } = buildGroceryList(state, planId)
  const all = needs(state, plan)
  const last = tripsOf(plan).at(-1)
  const now = (trip: Trip) => JSON.stringify([trip.checkedItemIds, trip.unavailableItemIds, trip.uncheckedItemIds].map((ids) => [...ids].sort()))
  const current = [...new Map(all.flatMap(({ item }) => item ? [[item.id, item]] : [])).values()]
  return {
    rows: rowsWithNeeds(state, plan).map(({ row }) => row),
    incompleteSlotIds: plan.slots.filter((slot) => !slot.dinnerReadyAt && !slot.leftoverFromSlotId && !slot.leftoverLotIds?.length && incompleteMeals.some((meal) => meal.mealId === slot.mealId)).map((slot) => slot.id),
    changedSinceTrip: Boolean(last) && (all.some((need) => !need.item) || now(last!) !== now(asTrip('', '', [], current))),
  }
}

/**
 * Checks, unchecks, or marks unavailable one row of the list, or one item from `stillUnavailable`.
 * What is already checked stays checked when the rest is marked unavailable, and when that mark is undone.
 */
export function setAvailability(state: AppStateV4, planId: string, id: string, availability: Availability): AppStateV4 {
  const plan = findPlan(state, planId)
  if (!plan) return state
  const items = itemsOf(plan)
  const found = rowsWithNeeds(state, plan).find(({ row }) => row.id === id)
  const key = found?.needs[0]?.key ?? items.filter((item) => item.id === id).map(keyOf)[0]
  if (key === undefined) return state
  // A row that is checked is only unchecked. An unavailable mark on another row stays.
  const marked = availability === 'skipped' && found?.row.status === 'checked' ? [] : items.filter((item) => item.availability === 'unavailable' && item.sourceLines.some((line) => normalizedIngredientLine(line) === key)).map((item) => item.id)
  const wanted = (found?.needs ?? []).filter((need) => availability === 'available' || (need.item?.availability !== 'available') || (availability === 'skipped' && !marked.length))
  const changed = new Map<string, Availability>(availability === 'unavailable' ? [] : marked.map((itemId) => [itemId, 'skipped']))
  const added: Item[] = []
  for (const need of wanted) {
    if (need.item && (availability !== 'available' || need.item.sourceLines.length !== need.sourceLines.length || need.item.label === need.label)) changed.set(need.item.id, availability)
    else if (availability !== 'skipped') added.push(newItem(need, availability))
  }
  const next = withItems(state, plan, [...items.map((item) => changed.has(item.id) ? { ...item, availability: changed.get(item.id)! } : item), ...added])
  if (availability !== 'skipped' || found?.row.status !== 'checked') return next
  // Food bought for another date can take over from what was just unchecked. Record that this dinner's is not bought, so one press is enough.
  const saved = findPlan(next, planId)!
  const refilled = needs(next, saved).filter((need) => need.key === key && need.item?.availability === 'available' && found.needs.some((prior) => prior.slotId === need.slotId))
  return refilled.length ? withItems(next, saved, [...itemsOf(saved), ...refilled.map((need) => ({ ...newItem(need, 'skipped'), perishable: need.item!.perishable }))]) : next
}

/**
 * The same for several rows that are one thing to buy. Food bought for one date can take over from another, so each row
 * is only changed if it still stands as it did: to undo a mark never unchecks what turned out to be bought.
 */
export function setEachAvailability(state: AppStateV4, planId: string, ids: string[], availability: Availability): AppStateV4 {
  const plan = findPlan(state, planId)
  if (!plan) return state
  const standing = (from: AppStateV4) => new Map(rowsWithNeeds(from, findPlan(from, planId)!).map(({ row }) => [row.id, row.status === 'checked' ? 'checked' : row.status === 'open' || row.status === 'partly-checked' ? 'open' : 'unavailable']))
  const before = standing(state)
  const pass = (from: AppStateV4) => ids.reduce((next, id) => {
    const now = standing(next).get(id)
    return now !== undefined && (availability === 'skipped' ? now !== before.get(id) : now === 'checked') ? next : setAvailability(next, planId, id, availability)
  }, from)
  // One row can also take what another was just checked with.
  return availability === 'available' && ids.length > 1 ? pass(pass(state)) : pass(state)
}

/** Takes back what was marked for items that `changed`, unless it was bought for a dinner that is over. */
export function uncheckItems(state: AppStateV4, plan: Plan, isOver: (slot: Slot) => boolean, changed: (item: Item, slots: Slot[]) => boolean): Plan {
  const waiting = new Set(plan.slots.filter((slot) => !isOver(slot)).map((slot) => slot.id))
  if (!waiting.size || !plan.shopping) return plan
  const claims = needs(state, plan).flatMap(({ slotId, item, otherAmount }) => [item, otherAmount].flatMap((used) => used ? [{ id: used.id, waits: waiting.has(slotId) }] : []))
  const items = itemsOf(plan).map((item) => {
    const uses = claims.filter((claim) => claim.id === item.id)
    const spent = item.availability === 'available' && uses.length > 0 && uses.every((claim) => !claim.waits)
    return item.availability === 'skipped' || spent || !changed(item, plan.slots.filter((slot) => slot.mealId && item.mealIds.includes(slot.mealId))) ? item : { ...item, availability: 'skipped' as const }
  })
  return items.some((item, index) => item.availability !== plan.shopping!.items[index].availability) ? { ...plan, shopping: { ...plan.shopping, items } } : plan
}

/** Bought items that spoil are pointed out before a change to their dinner is confirmed. */
export function setPerishable(state: AppStateV4, planId: string, rowId: string, perishable: boolean): AppStateV4 {
  const plan = findPlan(state, planId)
  const found = plan && rowsWithNeeds(state, plan).find(({ row }) => row.id === rowId)
  if (!found) return state
  const ids = new Set(found.needs.flatMap(({ item }) => item?.availability === 'available' ? [item.id] : []))
  return withItems(state, plan, itemsOf(plan).map((item) => ids.has(item.id) ? { ...item, perishable } : item))
}

/** Records how the whole list stands now. The list stays open for the next trip. */
export function confirmTrip(state: AppStateV4, planId: string, confirmedAt: string): AppStateV4 {
  const plan = findPlan(state, planId)
  if (!plan) return state
  const unavailable = unavailableKeys(plan.shopping?.items ?? [])
  const added: Item[] = []
  const listed = new Map(needs(state, plan).map((need) => {
    const item = need.item ?? newItem(need, unavailable.has(need.key) ? 'unavailable' : 'skipped')
    if (!need.item) added.push(item)
    return [item.id, item]
  }))
  const incomplete = buildGroceryList(state, planId).incompleteMeals.map((meal) => meal.mealId)
  return withItems(state, plan, [...itemsOf(plan), ...added], asTrip(crypto.randomUUID(), confirmedAt, incomplete, [...listed.values()]))
}

export function shoppingHistory(state: AppStateV4, planId: string): TripRecord[] {
  const plan = findPlan(state, planId)
  const items = new Map(itemsOf(plan).map((item) => [item.id, item]))
  const mealName = (id: string) => state.meals.find((meal) => meal.id === id)?.name ?? 'Meal'
  return tripsOf(plan).map((trip) => {
    const groups = new Map<string, Array<{ item: Item; checked: boolean; unavailable: boolean }>>()
    // In list order, whatever each item's state was then.
    const checked = new Set(trip.checkedItemIds), unavailable = new Set(trip.unavailableItemIds), listed = new Set([...checked, ...unavailable, ...trip.uncheckedItemIds])
    for (const [id, item] of items) if (listed.has(id)) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), { item, checked: checked.has(id), unavailable: unavailable.has(id) }])
    return {
      id: trip.id, confirmedAt: trip.confirmedAt, incompleteMeals: trip.incompleteMealIds.map(mealName),
      rows: [...groups.values()].map((group) => ({ label: combinedLabel(group.map(({ item }) => item.label)), status: statusOf(group), meals: [...new Set(group.flatMap(({ item }) => item.mealIds.map(mealName)))] })),
    }
  })
}

/** Whether this dinner needs something marked unavailable that has not already been bought for it. */
export function waitsOnIngredient(state: AppStateV4, plan: Plan, slot: Slot, recipe?: { ingredients?: string[] }): boolean {
  const items = plan.shopping?.items ?? []
  const unavailable = unavailableKeys(items)
  if (!unavailable.size) return false
  const listed = needs(state, plan).filter((need) => need.slotId === slot.id)
  return recipe?.ingredients?.some((line) => {
    if (!unavailable.has(normalizedIngredientLine(line))) return false
    const need = listed.find((candidate) => candidate.sourceLines.includes(line))
    return need ? need.item?.availability !== 'available' : !items.some((item) => item.availability === 'available' && covers(item, slot, line))
  }) ?? false
}

/** Fresh food already bought, and the dinner it is for now. */
export function freshFoodFor(state: AppStateV4, plan: Plan): Array<{ slotId: string; item: Item; sourceLines: string[] }> {
  return needs(state, plan).flatMap(({ slotId, item, sourceLines }) => item?.perishable && item.availability === 'available' ? [{ slotId, item, sourceLines }] : [])
}

/**
 * Whether a change to the plan leaves fresh food, or part of it, without a dinner. `reported` is what the changed
 * dinners had been bought, which also finds food for a dinner that lists no ingredients of its own, such as leftovers.
 */
export function wastesFreshFood(before: AppStateV4, after: AppStateV4, reported: Array<{ itemId?: string; sourceSlotId?: string; sourceLine: string }>): boolean {
  const uses = (state: AppStateV4, mayTake?: (planId: string, slotId: string, item: Item) => boolean) => {
    const counts = new Map<string, number>()
    const dinners = new Set<string>()
    for (const plan of state.plans.filter((item) => item.confirmed)) for (const { slotId, item, otherAmount, sourceLines } of needs(state, plan, mayTake && ((id, food) => mayTake(plan.id, id, food)))) for (const used of [item, otherAmount]) {
      if (used?.availability !== 'available' || !used.perishable) continue
      dinners.add(`${plan.id}:${slotId}:${used.id}`)
      for (const line of sourceLines) {
        const food = `${plan.id}:${used.id}:${line}`
        counts.set(food, (counts.get(food) ?? 0) + 1)
      }
    }
    return { counts, dinners }
  }
  const mealOf = (state: AppStateV4, planId: string, slotId: string) => state.plans.find((plan) => plan.id === planId)?.slots.find((slot) => slot.id === slotId)?.mealId
  const { counts: prior, dinners } = uses(before)
  // Only a dinner this change moved can take over food. One that stays put and was not using it leaves it to waste.
  const { counts: next } = uses(after, (planId, slotId, item) => dinners.has(`${planId}:${slotId}:${item.id}`) || mealOf(before, planId, slotId) !== mealOf(after, planId, slotId))
  if ([...prior].some(([food, count]) => (next.get(food) ?? 0) < count)) return true
  return reported.some(({ itemId, sourceSlotId, sourceLine }) => {
    const plan = before.plans.find((candidate) => itemId && candidate.shopping?.items.some((item) => item.id === itemId))
    if (!plan) return true
    const food = `${plan.id}:${itemId}:${sourceLine}`
    if (prior.has(food) || next.has(food)) return false
    // Food whose dinner has already moved on was given up earlier.
    const { mealIds } = plan.shopping!.items.find((item) => item.id === itemId)!
    return plan.slots.some((slot) => (!sourceSlotId || slot.id === sourceSlotId) && slot.mealId && mealIds.includes(slot.mealId))
  })
}

export function dinnersMissingIngredients(state: AppStateV4, planId: string): Array<{ slotId: string; ingredients: string[] }> {
  const plan = findPlan(state, planId)
  if (!plan) return []
  const lines = rowsWithNeeds(state, plan).flatMap(({ row }) => row.lines.filter((line) => line.unavailable))
  return plan.slots.filter((slot) => !slot.dinnerReadyAt).flatMap((slot) => {
    const ingredients = [...new Set(lines.filter((line) => line.slotId === slot.id).map((line) => line.label))]
    return ingredients.length ? [{ slotId: slot.id, ingredients }] : []
  })
}

/** Unavailable marks that no dinner is waiting on any more. They still keep meals from being offered this week. */
export function stillUnavailable(state: AppStateV4, planId: string): Array<{ id: string; label: string }> {
  const plan = findPlan(state, planId)
  if (!plan) return []
  const waiting = new Set(rowsWithNeeds(state, plan).filter(({ row }) => row.lines.some((line) => line.unavailable)).flatMap(({ needs: [need] }) => need.key))
  const marks = itemsOf(plan).filter((item) => item.availability === 'unavailable' && !item.sourceLines.some((line) => waiting.has(normalizedIngredientLine(line))))
  return [...new Map(marks.map((item) => [keyOf(item), { id: item.id, label: item.label }])).values()]
}
