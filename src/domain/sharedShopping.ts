import { startsShoppingList, toRecords, changedRecords, sameValue, validSharedState } from '../state/records'
import type { AppStateV4 } from '../state/schema'
import { normalizedIngredientLine } from './grocery'

type Plan = AppStateV4['plans'][number]
type Item = NonNullable<Plan['shopping']>['items'][number]
type Mark = Pick<Item, 'availability' | 'perishable'>
type Edit = { item: Item; before: Mark; isNew: boolean }

/** An item nobody has recorded yet is simply not checked. Recording a trip writes that down for every open item. */
const unmarked: Mark = { availability: 'skipped', perishable: false }
const markOf = ({ availability, perishable }: Mark): Mark => ({ availability, perishable })
const itemsOf = (plan?: Plan) => plan?.shopping?.items ?? []
const linesOf = (item: Item) => item.sourceLines.map((line, index) => JSON.stringify([item.sourceSlotIds?.[index] ?? item.mealIds, line]))
const ingredients = (item: Item) => item.sourceLines.map(normalizedIngredientLine)

function editsOf(before: Plan | undefined, after: Plan | undefined): Edit[] {
  const prior = new Map(itemsOf(before).map((item) => [item.id, item]))
  return itemsOf(after).filter((item) => !sameValue(prior.get(item.id), item)).map((item) => ({ item, before: markOf(prior.get(item.id) ?? unmarked), isNew: !prior.has(item.id) }))
}
const changesMark = ({ item, before }: Edit) => !sameValue(before, markOf(item))

/** Two marks that say different things about one ingredient. One line of the list can hold it for several dinners. */
const disagree = ({ item: mine }: Edit, { item: theirs }: Edit) => mine.availability !== theirs.availability && ingredients(mine).some((name) => ingredients(theirs).includes(name))

/**
 * Whether what this item was marked for still reads as it did: the same dinners, made from the same recipes.
 * Food follows its meal to another date, so every dinner of its meals counts.
 */
function sameNeed(base: AppStateV4, current: AppStateV4, planId: string, item: Item): boolean {
  const needed = (state: AppStateV4) => state.plans.find((plan) => plan.id === planId)?.slots
    .filter((slot) => item.sourceSlotIds?.includes(slot.id) || (slot.mealId && item.mealIds.includes(slot.mealId)))
    .map(({ id, mealId, recipeId, leftoverFromSlotId, leftoverLotIds }) => [id, mealId, recipeId, leftoverFromSlotId, leftoverLotIds, state.recipes.filter((recipe) => recipe.id === recipeId || (mealId && recipe.mealId === mealId))])
  return sameValue(needed(base), needed(current))
}

/** Who eats and which nights are busy say nothing about what to buy. Anything else about the household might. */
const buyingRules = (state: AppStateV4) => ({ ...state.household, diners: undefined, scheduleExceptions: undefined })

/** Whether `draft` only marks items on shopping lists. A recorded trip is about the whole list, so it does not count. */
export function onlyMarksShopping(base: AppStateV4, draft: AppStateV4): boolean {
  const before = toRecords(base)
  return changedRecords(before, toRecords(draft)).every((row) => startsShoppingList(before, row))
}

/** Whether two versions of the household are the same apart from their shopping lists and trips. */
export function onlyShoppingDiffers(a: AppStateV4, b: AppStateV4): boolean {
  const rest = (state: AppStateV4) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, shopping: undefined })) })
  return sameValue(rest(a), rest(b))
}

/**
 * Puts the shopping marks made in `draft` since `base` onto `current`, for two people shopping from one list.
 * Undefined when a person has to decide: both marked one ingredient differently, what an item is for has changed,
 * or the draft holds anything besides marks.
 */
export function mergeShoppingMarks(base: AppStateV4, draft: AppStateV4, current: AppStateV4): AppStateV4 | undefined {
  if (!onlyMarksShopping(base, draft) || !sameValue(buyingRules(base), buyingRules(current))) return undefined
  const plans: Plan[] = []
  for (const theirs of current.plans) {
    const [before, mine] = [base, draft].map((state) => state.plans.find((plan) => plan.id === theirs.id))
    const edits = editsOf(before, mine)
    if (!edits.length && (theirs.shopping || !mine?.shopping)) { plans.push(theirs); continue }
    const others = editsOf(before, theirs)
    const decided = others.filter(changesMark)
    if (edits.some((edit) => !sameNeed(base, current, theirs.id, edit.item) || (changesMark(edit) && decided.some((other) => disagree(edit, other))))) return undefined
    const items = [...itemsOf(theirs)]
    for (const edit of edits) {
      // Two people who mark the same line each make a record for it. Keep the one that is saved.
      const twin = edit.isNew ? others.find((other) => other.isNew && sameValue(linesOf(other.item), linesOf(edit.item)))?.item.id : edit.item.id
      const index = twin === undefined ? -1 : items.findIndex((item) => item.id === twin)
      if (index < 0) items.push(edit.item)
      else {
        const { item, before: { availability, perishable } } = edit
        items[index] = { ...items[index], ...(item.availability !== availability && { availability: item.availability }), ...(item.perishable !== perishable && { perishable: item.perishable }) }
      }
    }
    plans.push({ ...theirs, shopping: { ...(theirs.shopping ?? mine!.shopping!), items } })
  }
  const next = { ...current, plans }
  return validSharedState(next) ? next : undefined
}
