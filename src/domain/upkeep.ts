import type { AppStateV4 } from '../state/schema'
import { batchMultiplier, batchReason } from './grocery'
import { mealEligibility } from './mealEligibility'

export type Meal = AppStateV4['meals'][number]
export type Recipe = AppStateV4['recipes'][number]
type Household = AppStateV4['household']
type Plan = AppStateV4['plans'][number]
type SafetyReview = NonNullable<Meal['safetyReview']>

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const withHousehold = (state: AppStateV4, change: Partial<Household>): AppStateV4 => ({ ...state, household: { ...state.household, ...change } })
/** What was confirmed no longer describes the meal. A refusal still stands. */
export const recheck = (meal: Meal): Meal => ({ ...meal, safetyReview: meal.safetyReview === 'rejected' ? 'rejected' : 'unknown' })
const recheckAll = (meals: Meal[]) => meals.map(recheck)

/** A meal's recipes, with its usual one first. */
export function mealRecipes(state: AppStateV4, meal: Meal): Recipe[] {
  const listed = (meal.recipeIds ?? []).flatMap((id) => state.recipes.filter((recipe) => recipe.id === id))
  return [...listed, ...state.recipes.filter((recipe) => recipe.mealId === meal.id && !listed.includes(recipe))]
}

export const recipeMeal = (state: AppStateV4, recipe: Recipe) => state.meals.find((meal) => meal.id === recipe.mealId || meal.recipeIds?.includes(recipe.id))

/** Confirmed dinners of a meal that have not been eaten yet, including its leftovers. */
export function plannedDinners(state: AppStateV4, mealId: string): { plan: Plan; slot: Plan['slots'][number] }[] {
  return state.plans.filter((plan) => plan.confirmed).flatMap((plan) => plan.slots.filter((slot) => slot.mealId === mealId && !slot.dinnerReadyAt).map((slot) => ({ plan, slot })))
}

export const mealCompatible = (state: AppStateV4, meal: Meal) => mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal.safetyReview }).eligible

/* Diners */

export function dinerNameProblem(state: AppStateV4, name: string, dinerId?: string): string | undefined {
  if (!name.trim()) return 'Enter a name or label.'
  const other = state.household.diners.find((diner) => diner.id !== dinerId && sameText(diner.name, name))
  return other && (other.active ? 'Another diner already has that name.' : `${other.name} was removed earlier. Add them back from Removed diners instead.`)
}

export const addDiner = (state: AppStateV4, id: string, name: string) => withHousehold(state, { diners: [...state.household.diners, { id, name: name.trim(), active: true }] })
export const renameDiner = (state: AppStateV4, id: string, name: string) => withHousehold(state, { diners: state.household.diners.map((diner) => diner.id === id ? { ...diner, name: name.trim() } : diner) })

/** Dinners and adaptations name the people they were for, so those people have to stay on record. */
function dinerOnRecord(state: AppStateV4, id: string): boolean {
  return state.plans.some((plan) => plan.slots.some((slot) => slot.expectedDinerIds?.includes(id)))
    || state.outcomes.some((outcome) => outcome.personFeedback?.some((feedback) => feedback.dinerId === id))
    || state.meals.some((meal) => meal.adaptations?.some((adaptation) => adaptation.dinerId === id))
}

/** Later dinners stop expecting this person. What they could not eat then applies to everyone, so nothing is relaxed. */
export function removeDiner(state: AppStateV4, id: string): AppStateV4 {
  const { diners, hardRestrictions } = state.household
  return withHousehold(state, {
    diners: dinerOnRecord(state, id) ? diners.map((diner) => diner.id === id ? { ...diner, active: false } : diner) : diners.filter((diner) => diner.id !== id),
    hardRestrictions: hardRestrictions.map((restriction) => restriction.dinerId === id ? { id: restriction.id, label: restriction.label } : restriction),
  })
}

export const restoreDiner = (state: AppStateV4, id: string): AppStateV4 => ({ ...withHousehold(state, { diners: state.household.diners.map((diner) => diner.id === id ? { ...diner, active: true } : diner) }), meals: recheckAll(state.meals) })

/* Hard restrictions */

/** Adds or changes one restriction. Every meal then has to be checked again. */
export function saveRestriction(state: AppStateV4, { id, label, dinerId }: { id: string; label: string; dinerId?: string }): AppStateV4 {
  const { hardRestrictions } = state.household
  const next = { id, label: label.trim(), ...(dinerId && { dinerId }) }
  const current = hardRestrictions.find((restriction) => restriction.id === id)
  if (current && current.label === next.label && current.dinerId === next.dinerId) return state
  return { ...withHousehold(state, { hardRestrictions: current ? hardRestrictions.map((restriction) => restriction.id === id ? next : restriction) : [...hardRestrictions, next] }), meals: recheckAll(state.meals) }
}

/** Confirms nothing: a meal still waiting for a check keeps waiting. */
export const removeRestriction = (state: AppStateV4, id: string) => withHousehold(state, { hardRestrictions: state.household.hardRestrictions.filter((restriction) => restriction.id !== id) })

/* Meals and recipes */

export function mealNameProblem(state: AppStateV4, name: string, mealId?: string): string | undefined {
  if (!name.trim()) return 'Enter a meal name.'
  if (name.trim().length > 160) return 'Use a shorter name, up to 160 characters.'
  const other = state.meals.find((meal) => meal.id !== mealId && sameText(meal.name, name))
  return other && (other.active ? 'Another meal already has that name.' : 'A removed meal already has that name. Find it under Removed meals to put it back.')
}

const withMeal = (state: AppStateV4, id: string, change: (meal: Meal) => Meal): AppStateV4 => ({ ...state, meals: state.meals.map((meal) => meal.id === id ? change(meal) : meal) })

export const addMeal = (state: AppStateV4, id: string, name: string): AppStateV4 => ({ ...state, meals: [...state.meals, { id, name: name.trim(), active: true, safetyReview: 'unknown' }] })
/** A removed meal keeps its recipes and history, and can come back. */
export const setMealActive = (state: AppStateV4, id: string, active: boolean) => withMeal(state, id, (meal) => ({ ...meal, active }))
export const reviewMeal = (state: AppStateV4, id: string, safetyReview: SafetyReview) => withMeal(state, id, (meal) => ({ ...meal, safetyReview }))

/** Where new record ids and the time come from. */
export type Fresh = { newId: () => string; now: string }

/** Goes back to one batch of these recipes. Dinners already cooked keep the size they were cooked at. */
function singleBatch(state: AppStateV4, recipes: Recipe[], { newId, now }: Fresh): AppStateV4 {
  return recipes.filter((recipe) => recipe.leftoverQuantityMultiplier).reduce<AppStateV4>((current, recipe) => {
    const cooked = current.plans.find((plan) => plan.slots.some((slot) => (slot.cookingStartedAt || slot.dinnerReadyAt)
      && (slot.recipeId ? slot.recipeId === recipe.id : slot.mealId === recipe.mealId) && batchMultiplier(current.plans, recipe, slot) !== 1))
    return {
      ...current,
      recipes: current.recipes.map((item) => { if (item.id !== recipe.id) return item; const next = { ...item }; delete next.leftoverQuantityMultiplier; return next }),
      plans: current.plans.map((plan) => plan === cooked ? { ...plan, repairRevisions: [...(plan.repairRevisions ?? []), { id: newId(), createdAt: now, reason: batchReason(recipe.id, 1) }] } : plan),
    }
  }, state)
}

/** Moves a recipe to one meal, or to none. Every meal that gains or loses it has to be checked again. */
export function linkRecipe(before: AppStateV4, recipeId: string, mealId: string | undefined, fresh: Fresh): AppStateV4 {
  const state = before.meals.find((meal) => meal.id === mealId)?.plannedLeftoverDinner ? before : singleBatch(before, before.recipes.filter((recipe) => recipe.id === recipeId), fresh)
  return {
    ...state,
    recipes: state.recipes.map((recipe) => {
      if (recipe.id !== recipeId) return recipe
      const next = { ...recipe }
      if (mealId) next.mealId = mealId
      else delete next.mealId
      return next
    }),
    meals: state.meals.map((meal) => {
      const had = meal.recipeIds?.includes(recipeId) || state.recipes.some((recipe) => recipe.id === recipeId && recipe.mealId === meal.id)
      if (!had && meal.id !== mealId) return meal
      const recipeIds = [...(meal.recipeIds ?? []).filter((id) => id !== recipeId), ...(meal.id === mealId ? [recipeId] : [])]
      const next = recheck(meal)
      if (recipeIds.length) next.recipeIds = recipeIds
      else delete next.recipeIds
      return next
    }),
  }
}

/** One meal and one of its recipes, as the edit form shows them. A list has one item on each line. */
export type RecipeFields = { name: string; title: string; prep: string; cook: string; makes: string; ingredients: string; method: string; slowCooker: boolean; leftovers: boolean; howOften: 'weekly' | 'treat' | '' }
export type FieldProblems = Partial<Record<keyof RecipeFields, string>>

const joined = (items?: string[]) => (items ?? []).map((item) => item.replace(/\s+/g, ' ').trim()).join('\n')
const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

export function recipeFields(meal?: Meal, recipe?: Recipe): RecipeFields {
  return {
    name: meal?.name ?? '', title: recipe?.title ?? '', prep: String(recipe?.prepMinutes ?? ''), cook: String(recipe?.cookMinutes ?? ''),
    makes: recipe?.yield ?? (recipe?.servings ? `${recipe.servings} servings` : ''), ingredients: joined(recipe?.ingredients), method: joined(recipe?.instructions),
    slowCooker: recipe?.handsOffSlowCooker === true, leftovers: meal?.plannedLeftoverDinner === true, howOften: meal?.howOften ?? '',
  }
}

type Edited = { kind: 'saved'; state: AppStateV4; start: FormStart } | { kind: 'problems'; problems: FieldProblems } | { kind: 'changed-meanwhile'; fields: (keyof RecipeFields)[] }

/** What a form started with, and the fields its last save changed, in case that save lands after all. */
export type FormStart = { base: RecipeFields; sent?: Partial<RecipeFields> }

/** What a form edits. It adds at most one recipe, `newRecipeId`, however often it is saved. */
export type EditTarget = { mealId?: string; recipeId?: string; newRecipeId: string }

/**
 * Saves only the fields that differ from what the form started with. Refuses when someone else
 * has changed one of those same fields since. A meal without a recipe gets one as soon as it has recipe details.
 */
export function editRecipe(state: AppStateV4, target: EditTarget, { base: first, sent }: FormStart, fields: RecipeFields, fresh: Fresh): Edited {
  const meal = state.meals.find((item) => item.id === target.mealId)
  const recipe = state.recipes.find((item) => item.id === (target.recipeId ?? target.newRecipeId))
  const now = recipeFields(meal, recipe)
  // A field that holds what this form sent was changed by this form, not by someone else.
  const landed = (key: keyof RecipeFields) => now[key] === sent?.[key]
  const base = { ...first, ...Object.fromEntries((Object.keys(first) as (keyof RecipeFields)[]).filter(landed).map((key) => [key, now[key]])) }
  const keys = (Object.keys(fields) as (keyof RecipeFields)[]).filter((key) => fields[key] !== base[key])
  const clashes = keys.filter((key) => now[key] !== base[key] && now[key] !== fields[key])
  if (clashes.length) return { kind: 'changed-meanwhile', fields: clashes }

  const changed = new Set(keys.filter((key) => fields[key] !== now[key]))
  const problems: FieldProblems = {}
  const nameProblem = changed.has('name') && mealNameProblem(state, fields.name, meal?.id)
  if (nameProblem) problems.name = nameProblem
  if (changed.has('title') && recipe && !fields.title.trim()) problems.title = 'Enter a recipe title.'
  const minutes = (key: 'prep' | 'cook') => {
    const text = fields[key].trim()
    if (changed.has(key) && text && (!/^\d+$/.test(text) || Number(text) > 10_080)) problems[key] = 'Use a whole number up to 10080, or leave it blank.'
    return text ? Number(text) : undefined
  }
  const list = (key: 'ingredients' | 'method') => {
    const items = lines(fields[key])
    if (changed.has(key) && (items.length > 500 || items.some((item) => item.length > 2048))) problems[key] = 'Use up to 500 lines of up to 2048 characters each.'
    return items
  }
  const [prep, cook, ingredients, method] = [minutes('prep'), minutes('cook'), list('ingredients'), list('method')]
  if (changed.has('ingredients') && !ingredients.length && recipe?.ingredients?.length) problems.ingredients = 'Keep at least one ingredient. Shopping depends on this list.'
  else if (changed.has('slowCooker') && fields.slowCooker && !ingredients.length) problems.ingredients = 'Add the ingredients before marking this as a slow-cooker recipe.'
  if (Object.keys(problems).length) return { kind: 'problems', problems }

  const details = (['title', 'prep', 'cook', 'makes', 'ingredients', 'method', 'slowCooker'] as const).some((key) => changed.has(key))
  const edit = (before: Recipe): Recipe => {
    const next = { ...before }
    const put = <K extends keyof Recipe>(key: K, value: Recipe[K] | undefined) => { if (value === undefined) delete next[key]; else next[key] = value }
    if (changed.has('title') && fields.title.trim()) next.title = fields.title.trim()
    if (changed.has('prep')) put('prepMinutes', prep)
    if (changed.has('cook')) put('cookMinutes', cook)
    if (changed.has('makes')) { put('yield', fields.makes.trim() || undefined); delete next.servings }
    if (changed.has('ingredients')) {
      put('ingredients', ingredients.length ? ingredients : undefined)
      // A swap is about a line. It goes when that line does, or when what was left out is back.
      const swaps = before.swaps?.filter(({ was, use }) => use === undefined ? !ingredients.includes(was) : ingredients.includes(use))
      put('swaps', swaps?.length ? swaps : undefined)
    }
    if (changed.has('method')) put('instructions', method.length ? method : undefined)
    if (changed.has('slowCooker')) put('handsOffSlowCooker', fields.slowCooker || undefined)
    return next
  }
  const created = !recipe && meal && details ? edit({ id: target.newRecipeId, title: fields.name.trim() || meal.name, mealId: meal.id }) : undefined
  const edited = { ...state, recipes: created ? [...state.recipes, created] : state.recipes.map((item) => item.id === recipe?.id ? edit(item) : item) }
  // The recipe may have moved to another meal since the form was opened. Whichever meal has it now is checked again.
  const owner = recipe && recipeMeal(state, recipe)
  const checked = changed.has('ingredients') && owner ? withMeal(edited, owner.id, recheck) : edited
  // Leftovers belong to the whole meal, so every version goes back to one batch.
  const next = meal && changed.has('leftovers') && !fields.leftovers ? singleBatch(checked, mealRecipes(checked, meal), fresh) : checked
  const done = (result: AppStateV4): Edited => {
    const after = recipeFields(result.meals.find((item) => item.id === meal?.id), result.recipes.find((item) => item.id === (recipe ?? created)?.id))
    // Only this form's own fields. The others may hold someone else's change, which it must not take for its own.
    return { kind: 'saved', state: result, start: { base, sent: Object.fromEntries(keys.map((key) => [key, after[key]])) } }
  }
  if (!meal) return done(next)
  return done(withMeal(next, meal.id, (before) => {
    const after = created ? recheck(before) : { ...before }
    if (changed.has('name')) after.name = fields.name.trim()
    if (created) after.recipeIds = [...(before.recipeIds ?? []), created.id]
    if (changed.has('leftovers')) { if (fields.leftovers) after.plannedLeftoverDinner = true; else delete after.plannedLeftoverDinner }
    if (changed.has('howOften')) { if (fields.howOften) after.howOften = fields.howOften; else delete after.howOften }
    return after
  }))
}
