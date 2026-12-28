import type { RecipeKeeperCandidate } from '../import/recipeKeeper'
import { recordFits } from '../state/records'
import type { AppStateV4 } from '../state/schema'
import { linkRecipe, type Meal, type Recipe } from './upkeep'

const maxMealName = 160
const maxMealRecipes = 50
const dinnerCourse = /^(?:dinners?|suppers?|mains?|main (?:dish(?:es)?|courses?|meals?)|entr[eé]es?)$/i
/** As long as a real id, for measuring what a record will take. */
const anId = '0'.repeat(36)
const key = (name: string) => name.trim().toLowerCase()

/** Whether the household filed the recipe under dinner or main dish. The name and categories are never guessed from. */
export const isDinner = ({ courses }: RecipeKeeperCandidate) => courses.some((course) => dinnerCourse.test(course))

/** The recipe keeps its whole title. Only the meal's name has to be shorter. */
export const importedMealName = (title: string) => title.length <= maxMealName ? title : `${title.slice(0, maxMealName - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`

export function importedRecipe(candidate: RecipeKeeperCandidate, id: string): Recipe {
  const { externalId, title, source, category, prepMinutes, cookMinutes, yield: makes, ingredients, instructions } = candidate
  return { id, externalId, title, category, prepMinutes, cookMinutes, yield: makes, ingredients, instructions, source: { provider: 'Recipe Keeper', ...(source && { reference: source }) } }
}

/**
 * Why a recipe is not ticked to begin with. `same-meal` joins a meal the household has, and `repeat` another
 * recipe in the file, so both can still be ticked. The others cannot be added this way.
 */
export type ImportNote = { kind: 'same-meal' | 'repeat' | 'removed-meal' | 'full-meal' | 'too-long'; name: string }
export type ImportRow = { candidate: RecipeKeeperCandidate; group: 'dinner' | 'unmarked' | 'other'; note?: ImportNote; canAdd: boolean }

/** Every recipe in the file that is not saved yet. Dinners come first, so another recipe of the same name counts as the repeat. */
export function importRows(state: AppStateV4, candidates: RecipeKeeperCandidate[]): ImportRow[] {
  const saved = new Set(state.recipes.map((recipe) => recipe.externalId))
  const meals = new Map(state.meals.map((meal) => [key(meal.name), meal]))
  const seen = new Set<string>()
  const waiting = candidates.filter((candidate) => !saved.has(candidate.externalId))
    .map((candidate) => ({ candidate, group: isDinner(candidate) ? 'dinner' as const : candidate.courses.length ? 'other' as const : 'unmarked' as const }))
  return [...waiting.filter((row) => row.group === 'dinner'), ...waiting.filter((row) => row.group !== 'dinner')].map((row) => {
    const name = importedMealName(row.candidate.title)
    const meal = meals.get(key(name))
    const repeat = seen.has(key(name))
    seen.add(key(name))
    const kind = !recordFits({ ...importedRecipe(row.candidate, anId), mealId: anId }) ? 'too-long' as const
      : meal ? !meal.active ? 'removed-meal' as const : (meal.recipeIds?.length ?? 0) >= maxMealRecipes ? 'full-meal' as const : 'same-meal' as const
        : repeat ? 'repeat' as const : undefined
    return { ...row, ...(kind && { note: { kind, name: meal?.name ?? name } }), canAdd: !kind || kind === 'same-meal' || kind === 'repeat' }
  })
}

/**
 * Adds each recipe as a meal, or to the meal that already has its name. `checked` is the household's own word
 * that these recipes suit its hard restrictions. It covers only new meals: an existing meal may have other recipes.
 */
export function addImported(before: AppStateV4, candidates: RecipeKeeperCandidate[], { checked, newId }: { checked: boolean; newId: () => string }): { state: AppStateV4; recipeIds: string[]; mealIds: string[] } {
  const existing = new Map(before.meals.map((meal) => [key(meal.name), meal.id]))
  const added = new Map<string, Meal>()
  const recipes: Recipe[] = []
  const joining: { recipeId: string; mealId: string }[] = []
  for (const candidate of candidates) {
    const recipe = importedRecipe(candidate, newId())
    const name = importedMealName(candidate.title)
    const mealId = existing.get(key(name))
    if (mealId) { recipes.push(recipe); joining.push({ recipeId: recipe.id, mealId }); continue }
    const meal = added.get(key(name)) ?? { id: newId(), name, active: true, safetyReview: checked ? 'approved' : 'unknown', recipeIds: [] }
    added.set(key(name), { ...meal, recipeIds: [...meal.recipeIds ?? [], recipe.id] })
    recipes.push({ ...recipe, mealId: meal.id })
  }
  const withNew: AppStateV4 = { ...before, meals: [...before.meals, ...added.values()], recipes: [...before.recipes, ...recipes] }
  const fresh = { newId, now: new Date().toISOString() }
  return {
    state: joining.reduce((state, { recipeId, mealId }) => linkRecipe(state, recipeId, mealId, fresh), withNew),
    recipeIds: recipes.map((recipe) => recipe.id),
    mealIds: [...new Set([...[...added.values()].map((meal) => meal.id), ...joining.map((item) => item.mealId)])],
  }
}
