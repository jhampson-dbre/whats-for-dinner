import type { AppStateV4 } from '../state/schema'
import { readFoods, wordsOf } from './foods'
import { normalizedIngredientLine } from './grocery'
import { mealRecipes, recheck, recipeMeal, type Recipe } from './upkeep'

/** Something the household always uses in place of what a recipe says. Recipes keep their own words. */
export type Swap = NonNullable<AppStateV4['household']['swaps']>[number]
/** One line of one recipe that the household makes its own way. `use` is then the recipe's line; without it the line is left out. */
export type RecipeSwap = NonNullable<Recipe['swaps']>[number]

const swapsOf = (state: AppStateV4): Swap[] => state.household.swaps ?? []
/** The names a swap replaces, as words. */
const namesOf = (swap: { from: string }) => swap.from.split(',').map(wordsOf).filter((words) => words.length)

/** Each word of a line, with where it is written. */
function located(line: string) {
  return [...line.matchAll(/[\p{L}\p{M}\p{N}'’]+|\//gu)].flatMap((match) => wordsOf(match[0]).map((word) => ({ word, start: match.index, end: match.index + match[0].length })))
}

/** Where a name is in some words. A name inside a longer food, such as cream in cream cheese, is another food. */
function placeOf(words: string[], name: string[]): number {
  const foods = readFoods(words).flatMap((part) => 'food' in part ? [{ from: part.at, to: part.at + part.words }] : [])
  return words.findIndex((_, at) => name.every((word, offset) => words[at + offset] === word)
    && !foods.some((food) => food.from < at + name.length && food.to > at && (food.from < at || food.to > at + name.length)))
}

/** Stands in a line for what a swap has settled, so that no other swap changes it again. */
const settled = '\uE000'

/** A line with the household's always swaps made. `rest` is what the line says besides them. */
export function swapLine(swaps: readonly Swap[], line: string): { text: string; rest: string; used: Swap[] } {
  let rest = line.replaceAll(settled, ' ')
  const pieces: string[] = []
  const used: Swap[] = []
  for (const swap of swaps) {
    const use = wordsOf(swap.use)
    const avoid = new Set(wordsOf(swap.avoid ?? ''))
    const names = [...(use.length ? [use] : []), ...namesOf(swap).sort((a, b) => b.length - a.length)]
    for (;;) {
      const words = located(rest)
      const plain = words.map(({ word }) => word)
      const name = names.find((candidate) => placeOf(plain, candidate) >= 0)
      if (!name) break
      let at = placeOf(plain, name)
      const { end } = words[at + name.length - 1]
      if (name !== use) {
        // "oat heavy cream" is already half of "oat cream", and a brand to avoid does not stay in front of the one to buy.
        const lead = Array.from({ length: Math.min(use.length - 1, at) }, (_, index) => index + 1).reverse().find((length) => use.slice(0, length).every((word, offset) => plain[at - length + offset] === word))
        if (lead) at -= lead
        else while (at > 0 && avoid.has(plain[at - 1])) at--
      }
      const { start } = words[at]
      const text = name === use ? rest.slice(start, end) : swap.use
      const before = rest.slice(0, start).split(settled).length - 1
      pieces.splice(before, 0, text)
      rest = rest.slice(0, start) + settled + rest.slice(end)
      if (!used.includes(swap)) used.push(swap)
    }
  }
  let next = 0
  return { text: used.length ? rest.replaceAll(settled, () => pieces[next++]) : line, rest: rest.replaceAll(settled, ' '), used }
}

export const swappedText = (state: AppStateV4, line: string) => swapLine(swapsOf(state), line).text
/** What a recipe really uses, line by line. */
export const usedLines = (state: AppStateV4, recipe: Recipe) => (recipe.ingredients ?? []).map((line) => swappedText(state, line))

/** Swaps in a recipe that still describe it. Someone may have edited its ingredients since. */
export const recipeSwaps = (recipe: Recipe): RecipeSwap[] => (recipe.swaps ?? []).filter(({ was, use }) => use === undefined ? !recipe.ingredients?.includes(was) : recipe.ingredients?.includes(use))

/** The restrictions that apply to someone at the table. */
export const restrictionLabels = ({ household }: AppStateV4): string[] => [...new Set(household.hardRestrictions.filter((item) => !item.dinerId || household.diners.some((diner) => diner.id === item.dinerId && diner.active)).map((item) => item.label))]
/** Whether a person checked this product against every restriction there is now. */
export const swapChecked = (state: AppStateV4, swap: { checkedFor?: string[] }) => restrictionLabels(state).every((label) => swap.checkedFor?.includes(label))

/** Recipes that an always swap changes, or that already name what it uses. */
export const recipesUsing = (state: AppStateV4, swap: Pick<Swap, 'from' | 'use'>): Recipe[] => {
  const only = [{ id: '', ...swap }]
  return namesOf(swap).length ? state.recipes.filter((recipe) => recipe.ingredients?.some((line) => swapLine(only, line).used.length)) : []
}

export function swapProblem(state: AppStateV4, swap: Swap): string | undefined {
  if (!namesOf(swap).length) return 'Enter what recipes call it.'
  if (!wordsOf(swap.use).length) return 'Enter what you use instead.'
  if (swap.from.trim().length > 160 || swap.use.trim().length > 160 || (swap.avoid?.length ?? 0) > 160) return 'Use up to 160 characters for each.'
  const names = new Set(namesOf(swap).map((words) => words.join(' ')))
  const other = swapsOf(state).find((item) => item.id !== swap.id && namesOf(item).some((words) => names.has(words.join(' '))))
  if (other) return `You already use ${other.use} for ${other.from}. Change that one instead.`
  return swapsOf(state).length >= 100 && !swapsOf(state).some((item) => item.id === swap.id) ? 'You already have the most swaps there can be.' : undefined
}

/** Saves the household's swaps. A meal that is now made with something else has to be checked again. */
function withSwaps(state: AppStateV4, swaps: Swap[]): AppStateV4 {
  const household = { ...state.household, swaps }
  if (!swaps.length) delete (household as { swaps?: Swap[] }).swaps
  const next = { ...state, household }
  // Someone who takes back that they checked a product takes back what rested on it.
  const doubted = swapsOf(next).filter((swap) => { const before = swapsOf(state).find((item) => item.id === swap.id); return before && swapChecked(state, before) && !swapChecked(next, swap) })
  const made = (from: AppStateV4, recipes: Recipe[]) => JSON.stringify(recipes.map((recipe) => usedLines(from, recipe)))
  return { ...next, meals: state.meals.map((meal) => {
    const recipes = mealRecipes(state, meal)
    return made(state, recipes) !== made(next, recipes) || recipes.some((recipe) => recipe.ingredients?.some((line) => swapLine(doubted, line).used.length)) ? recheck(meal) : meal
  }) }
}

export function saveSwap(state: AppStateV4, swap: Swap): AppStateV4 {
  const saved: Swap = { id: swap.id, from: swap.from.trim(), use: swap.use.trim(), ...(swap.avoid?.trim() && { avoid: swap.avoid.trim() }), ...(swap.checkedFor?.length && { checkedFor: swap.checkedFor }) }
  const swaps = swapsOf(state)
  return withSwaps(state, swaps.some((item) => item.id === saved.id) ? swaps.map((item) => item.id === saved.id ? saved : item) : [...swaps, saved])
}
export const removeSwap = (state: AppStateV4, id: string) => withSwaps(state, swapsOf(state).filter((swap) => swap.id !== id))

function withRecipe(state: AppStateV4, recipe: Recipe, ingredients: string[], swaps: RecipeSwap[]): AppStateV4 {
  const next: Recipe = { ...recipe, ingredients, swaps }
  if (!swaps.length) delete next.swaps
  const owner = recipeMeal(state, recipe)
  return { ...state, recipes: state.recipes.map((item) => item.id === recipe.id ? next : item), meals: state.meals.map((meal) => meal.id === owner?.id ? recheck(meal) : meal) }
}

export type LineSwap = { use?: string; avoid?: string; checkedFor?: string[] }
/** Changes one line of one recipe, and remembers what it said. Gives what stopped it, as text. */
export function swapInRecipe(state: AppStateV4, recipeId: string, line: string, { use, avoid, checkedFor }: LineSwap): AppStateV4 | string {
  const recipe = state.recipes.find((item) => item.id === recipeId)
  const at = recipe?.ingredients?.indexOf(line) ?? -1
  if (!recipe?.ingredients || at < 0) return 'That ingredient was changed in the meantime. Choose it again.'
  const next = use?.replace(/\s+/g, ' ').trim()
  if (use !== undefined && !next) return 'Enter what you use instead.'
  if ((next?.length ?? 0) > 2048 || (avoid?.trim().length ?? 0) > 160) return 'That text is too long.'
  if (next === line) return 'That is what the recipe already says.'
  if (!next && recipe.ingredients.length < 2) return 'Keep at least one ingredient. Shopping depends on this list.'
  const swaps = recipeSwaps(recipe)
  const prior = swaps.find((swap) => swap.use === line)
  if (swaps.length >= 100 && !prior) return 'This recipe already has the most swaps there can be.'
  const swap: RecipeSwap = { was: prior?.was ?? line, ...(next && { use: next, ...(avoid?.trim() && { avoid: avoid.trim() }), ...(checkedFor?.length && { checkedFor }) }) }
  const ingredients = next ? recipe.ingredients.map((item, index) => index === at ? next : item) : recipe.ingredients.filter((_, index) => index !== at)
  const others = swaps.filter((item) => item !== prior)
  return withRecipe(state, recipe, ingredients, next === swap.was ? others : [...others, swap])
}

/** Goes back to what the recipe said. */
export function undoRecipeSwap(state: AppStateV4, recipeId: string, swap: RecipeSwap): AppStateV4 {
  const recipe = state.recipes.find((item) => item.id === recipeId)
  const saved = recipe && recipeSwaps(recipe).find((item) => item.was === swap.was && item.use === swap.use)
  if (!saved) return state
  const at = saved.use === undefined ? -1 : recipe.ingredients!.indexOf(saved.use)
  return withRecipe(state, recipe, at < 0 ? [...recipe.ingredients ?? [], saved.was] : recipe.ingredients!.map((line, index) => index === at ? saved.was : line), recipeSwaps(recipe).filter((item) => item !== saved))
}

export type ShownLine = { text: string; /** What the recipe says, where the household uses something else. */ was?: string; avoid: string[]; own?: RecipeSwap }
/** A line as the household makes it. */
export function shownLine(state: AppStateV4, line: string, own?: RecipeSwap): ShownLine {
  const { text, used } = swapLine(swapsOf(state), line)
  return { text, ...((own || text !== line) && { was: own?.was ?? line }), avoid: [...new Set([own, ...used].flatMap((swap) => swap?.avoid ?? []))], ...(own && { own }) }
}

/** A line of the shopping list. It may stand for the same line in several recipes. */
export function shownGrocery(state: AppStateV4, slots: { mealId?: string; recipeId?: string }[], label: string): ShownLine {
  const key = normalizedIngredientLine(label)
  const recipes = slots.flatMap((slot) => state.recipes.find((recipe) => recipe.id === slot.recipeId) ?? state.recipes.find((recipe) => recipe.mealId === slot.mealId) ?? [])
  const own = recipes.flatMap(recipeSwaps).filter((swap) => swap.use !== undefined && normalizedIngredientLine(swap.use) === key)
  const shown = shownLine(state, label)
  return { ...shown, avoid: [...new Set([...own.flatMap((swap) => swap.avoid ?? []), ...shown.avoid])] }
}

/** Names that recipes use for one thing. */
const sameThing = [['scallion', 'green onion'], ['chickpea', 'garbanzo bean'], ['cilantro', 'coriander'], ['mayonnaise', 'mayo'], ['ketchup', 'catsup']]
/** What recipes are likely to call this, to start a swap from. */
export function nameToSwap(text: string): string {
  const foods = readFoods(wordsOf(text)).flatMap((part) => 'food' in part && !part.food.vague ? [part.food.phrase] : [])
  const name = foods[0] ?? text.replace(/\([^)]*\)|,.*$/g, ' ').replace(/^[\s\d/.½¼¾⅓⅔⅛-]+(?:(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|g|kg|ml|cans?|packages?|packets?|jars?|bags?|box|boxes)\b\.?)?/i, '').replace(/\s+/g, ' ').trim().slice(0, 160)
  return sameThing.find((names) => names.includes(name))?.join(', ') ?? name
}
