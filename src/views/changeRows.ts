import { leftoverConsumer } from '../domain/dinnerIssues'
import { nameSentence } from '../domain/groceryGroups'
import { correctedOutcomes } from '../domain/outcomes'
import { mealRecipes } from '../domain/upkeep'
import type { AppStateV4 } from '../state/schema'
import { fullDate, weekday } from '../ui/dates'
import { dinnerTitle, feedbackText, planDates } from './dinners'

type Fact = { title: string; field: string; value: string }
/** `mine` is missing where only someone else made a change. */
export type ChangeRow = Fact & { key: string; before: string; household: string; mine?: string }

const nothing = 'Not there'
const capacities = { normal: 'Hands-on', constrained: 'Quick, 30 min', 'hands-off': 'Hands-off' }
const reviews = { approved: 'Compatible', rejected: 'Not compatible' }
const marks = { available: 'Checked', unavailable: 'Unavailable', skipped: 'Unchecked' }
const minutes = (value?: number) => value === undefined ? 'Unknown' : `${value} min`
const lines = (values?: string[]) => values?.join('\n') || 'None'

/** Everything a person can change, in words, by a key that stays the same between versions. */
function facts(state: AppStateV4, base: AppStateV4, isNew: (kind: 'meals' | 'recipes' | 'plans', id: string) => boolean): Map<string, Fact> {
  const found = new Map<string, Fact>()
  const add = (key: string, title: string, field: string, value: string) => found.set(key, { title, field, value })
  const mealName = (id: string) => state.meals.find((meal) => meal.id === id)?.name ?? 'Meal'

  for (const diner of state.household.diners) add(`diner:${diner.id}`, 'Household', 'Diner', `${diner.name}${diner.active ? '' : ' (removed)'}`)
  for (const item of state.household.hardRestrictions) add(`restriction:${item.id}`, 'Household', 'Hard restriction', `${item.label}, for ${[...base.household.diners, ...state.household.diners].find((diner) => diner.id === item.dinerId)?.name ?? 'everyone'}`)
  for (const item of state.household.swaps ?? []) add(`swap:${item.id}`, 'Household', 'Always swap', `${item.use}, for ${item.from}${item.avoid ? `. Not ${item.avoid}` : ''}`)
  for (const item of state.household.groceryNames ?? []) add(`grocery-name:${item.id}`, 'Household', 'Shopping list name', `${nameSentence(item)}${item.checkedFor?.length ? `. Checked for ${item.checkedFor.join(', ')}` : ''}`)
  for (const item of state.household.scheduleExceptions) add(`night:${item.date}`, fullDate(item.date), 'Cooking availability', capacities[item.handsOff ? 'hands-off' : item.constrained ? 'constrained' : 'normal'])

  for (const meal of state.meals) {
    if (isNew('meals', meal.id)) { add(`meal:${meal.id}`, meal.name, 'New meal', meal.name); continue }
    const field = (name: string, value: string) => add(`meal:${meal.id}:${name}`, meal.name, name, value)
    field('Meal name', meal.name)
    field('In your meals', meal.active ? 'Yes' : 'Removed')
    if (meal.safetyReview === 'approved' || meal.safetyReview === 'rejected') field('Compatibility', reviews[meal.safetyReview])
    field('Extra dinner for leftovers', meal.plannedLeftoverDinner ? 'Yes' : 'No')
    field('Recipes', lines(mealRecipes(state, meal).map((recipe) => recipe.title)))
    field('Backup meals', lines(meal.recoveryMealIds?.map(mealName)))
    field('Adaptations', lines(meal.adaptations?.map((item) => item.name)))
  }
  for (const recipe of state.recipes) {
    if (isNew('recipes', recipe.id)) { add(`recipe:${recipe.id}`, recipe.title, 'New recipe', recipe.title); continue }
    const field = (name: string, value: string) => add(`recipe:${recipe.id}:${name}`, recipe.title, name, value)
    field('Recipe title', recipe.title)
    field('Hands-on time', minutes(recipe.prepMinutes))
    field('Cooking time', minutes(recipe.cookMinutes))
    field('Makes', recipe.yield ?? 'Unknown')
    field('Ingredients', lines(recipe.ingredients))
    field('Method', lines(recipe.instructions))
    field('Slow cooker', recipe.handsOffSlowCooker ? 'Yes' : 'No')
    field('Batch size', `${recipe.leftoverQuantityMultiplier ?? 1}x`)
  }
  // A renamed meal is one change, not one for each dinner it is planned for.
  const named = { ...state, meals: state.meals.map((meal) => ({ ...meal, name: base.meals.find((item) => item.id === meal.id)?.name ?? meal.name })) }
  // The recipe and the source of leftovers can change under the same meal.
  const dinner = (slot: AppStateV4['plans'][number]['slots'][number]) => {
    const title = dinnerTitle(named, slot)
    const recipe = leftoverConsumer(slot) ? undefined : [...base.recipes, ...state.recipes].find((item) => item.id === slot.recipeId)?.title
    const source = state.plans.flatMap((plan) => plan.slots).find((item) => item.id === (slot.leftoverFromSlotId ?? state.leftoverLots.find((lot) => lot.id === slot.leftoverLotIds?.[0])?.sourceSlotId))
    return `${title}${recipe && recipe !== title ? ` (${recipe})` : ''}${source ? ` from ${weekday(source.date)}` : ''}`
  }
  for (const plan of state.plans) {
    if (isNew('plans', plan.id)) { if (plan.slots.length) add(`plan:${plan.id}`, `Week of ${planDates(plan)}`, 'New week', plan.slots.map((slot) => `${weekday(slot.date)}: ${dinnerTitle(state, slot)}`).join('\n')); continue }
    for (const slot of plan.slots) {
      add(`slot:${slot.id}:dinner`, fullDate(slot.date), 'Dinner', dinner(slot))
      add(`slot:${slot.id}:progress`, fullDate(slot.date), 'Progress', slot.dinnerReadyAt ? 'Dinner recorded' : slot.cookingStartedAt ? 'Cooking started' : 'Not started')
      const outcome = correctedOutcomes(state.outcomes.filter((item) => item.planSlotId === slot.id)).at(-1)
      if (outcome) add(`slot:${slot.id}:feedback`, fullDate(slot.date), 'Feedback', feedbackText(state, outcome))
    }
    const week = plan.slots.length ? `Shopping for ${planDates(plan)}` : 'Shopping'
    for (const item of plan.shopping?.items ?? []) add(`item:${plan.id}:${JSON.stringify([item.sourceSlotIds, item.sourceLines])}`, week, item.label, `${marks[item.availability]}${item.perishable ? ', spoils soon' : ''}`)
    if (plan.shopping?.trips?.length) add(`trips:${plan.id}`, week, 'Trips recorded', String(plan.shopping.trips.length))
  }
  return found
}

function missing(key: string): string {
  if (key.startsWith('night:')) return capacities.normal
  if (key.startsWith('item:')) return marks.skipped
  if (key.endsWith(':Compatibility')) return 'Not confirmed'
  if (key.startsWith('trips:')) return '0'
  return key.endsWith(':feedback') ? 'None yet' : nothing
}

/** What this person's unsaved change and the household's version each did since `base`. */
export function changeRows(base: AppStateV4, draft: AppStateV4, current: AppStateV4): ChangeRow[] {
  const isNew = (kind: 'meals' | 'recipes' | 'plans', id: string) => !base[kind].some((item) => item.id === id)
  const [was, mine, theirs] = [base, draft, current].map((state) => facts(state, base, isNew))
  return [...new Set([...was.keys(), ...mine.keys(), ...theirs.keys()])].flatMap((key): ChangeRow[] => {
    const value = (version: Map<string, Fact>) => version.get(key)?.value ?? missing(key)
    const [before, own, household] = [value(was), value(mine), value(theirs)]
    if (own === before && household === before) return []
    const named = (theirs.get(key) ?? was.get(key) ?? mine.get(key))!
    return [{ ...named, key, before, household, ...(own !== before && { mine: own }) }]
  })
}
