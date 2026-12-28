import type { AppStateV4 } from '../state/schema'
import { filler, readFoods, wordsOf } from './foods'
import { normalizedIngredientLine } from './grocery'
import { uncheckItems } from './shoppingList'
import { mealRecipes, recheck, recipeMeal, type Recipe } from './upkeep'

/** Something the household always uses in place of what a recipe says. Recipes keep their own words. */
export type Swap = NonNullable<AppStateV4['household']['swaps']>[number]
/** One line of one recipe that the household makes its own way. `use` is then the recipe's line; without it the line is left out. */
export type RecipeSwap = NonNullable<Recipe['swaps']>[number]

const swapsOf = (state: AppStateV4): Swap[] => state.household.swaps ?? []
/** The names a swap replaces, as words. */
const namesOf = (swap: { from: string }) => swap.from.split(',').map(wordsOf).filter((words) => words.length)

type Word = { word: string; start: number; end: number }
/** Each word of a line, with where it is written. An amount written against its word is not part of it. */
const located = (line: string): Word[] => [...line.matchAll(/[\p{L}\p{M}'’][\p{L}\p{M}\p{N}'’]*(?:-less(?![\p{L}\p{N}]))?|\//giu)].flatMap((match) => wordsOf(match[0]).map((word) => ({ word, start: match.index, end: match.index + match[0].length })))

const joins = new Set(['or', 'and', '/', 'with', 'plus'])
/** What comes after these is about the amount, or how it is used. */
const ends = new Set([...joins, 'for', 'from', 'to', 'in', 'into', 'at', 'on', 'over', 'until', 'if', 'as', 'about', 'per'])
/** Ways to prepare something, which the list of foods does not need to know. */
const ways = new Set(['browned', 'scrambled', 'whipped', 'mixed', 'warmed', 'crisped', 'sauteed', 'homemade', 'heaped', 'packed', 'cubed'])
/** These usually turn the name before them into another food, as in cream of tartar and butter powder. */
const makesAnother = new Set(['of', 'powder', 'powdered', 'juice', 'crumble', 'cracked'])
/** Whether nothing but space is between two words. */
const touching = (line: string, before: Word, after: Word) => /^[\s-]*$/.test(line.slice(before.end, after.start))

/**
 * Where a name is in a line. A name inside a longer food, such as cream in cream cheese, is another food, and
 * so is one that leads up to a word that names something, such as butter in butter crackers and butter roasted corn.
 */
function placeOf(line: string, words: Word[], name: string[]): number {
  const foods = readFoods(words.map(({ word }) => word)).flatMap((part) => 'food' in part ? [{ from: part.at, to: part.at + part.words }] : [])
  return words.findIndex((_, at) => {
    const end = at + name.length
    return name.every((word, offset) => words[at + offset]?.word === word)
      && !foods.some((food) => food.from < end && food.to > at && (food.from < at || food.to > end))
      && !leadsOn(line, words, end)
  })
}
function leadsOn(line: string, words: Word[], at: number): boolean {
  for (; at < words.length && touching(line, words[at - 1], words[at]); at++) {
    const { word } = words[at]
    if (ends.has(word)) return false
    if (makesAnother.has(word) || !filler.has(word) && !ways.has(word)) return true
  }
  return false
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
    // "oat heavy cream" is already half of "oat cream", and a brand to avoid does not stay in front of the one to buy.
    const lead = new Set([...use, ...wordsOf(swap.avoid ?? '')].filter((word) => !joins.has(word)))
    const names = [...(use.length ? [use] : []), ...namesOf(swap).sort((a, b) => b.length - a.length)]
    for (;;) {
      const words = located(rest)
      const name = names.find((candidate) => placeOf(rest, words, candidate) >= 0)
      if (!name) break
      let at = placeOf(rest, words, name)
      const { end } = words[at + name.length - 1]
      if (name !== use) while (at > 0 && lead.has(words[at - 1].word) && touching(rest, words[at - 1], words[at])) at--
      const { start } = words[at]
      const text = name === use ? rest.slice(start, end) : /\d$/.test(rest.slice(0, start)) ? ` ${swap.use}` : swap.use
      const before = rest.slice(0, start).split(settled).length - 1
      pieces.splice(before, 0, text)
      rest = rest.slice(0, start) + settled + rest.slice(end)
      if (!used.includes(swap)) used.push(swap)
    }
  }
  let next = 0
  return { text: used.length ? rest.replaceAll(settled, () => pieces[next++]) : line, rest: rest.replaceAll(settled, ' '), used }
}

/** Swaps in a recipe that still describe it. Someone may have edited its ingredients since. */
export const recipeSwaps = (recipe: Recipe): RecipeSwap[] => (recipe.swaps ?? []).filter(({ was, use }) => use === undefined ? !recipe.ingredients?.includes(was) : recipe.ingredients?.includes(use))

/** What a recipe really uses, line by line. A line it has its own version of stays as that says. */
export const usedLines = (state: AppStateV4, recipe: Recipe): string[] => {
  const own = new Set(recipeSwaps(recipe).map((swap) => swap.use))
  return (recipe.ingredients ?? []).map((line) => own.has(line) ? line : swapLine(swapsOf(state), line).text)
}

/** The restrictions that apply to someone at the table. */
export const restrictionLabels = ({ household }: AppStateV4): string[] => [...new Set(household.hardRestrictions.filter((item) => !item.dinerId || household.diners.some((diner) => diner.id === item.dinerId && diner.active)).map((item) => item.label))]
/** Whether a person checked this product against every restriction there is now. */
export const swapChecked = (state: AppStateV4, swap: { checkedFor?: string[] }) => restrictionLabels(state).every((label) => swap.checkedFor?.includes(label))

/** Recipes that an always swap changes, or that already name what it uses. */
export const recipesUsing = (state: AppStateV4, swap: Pick<Swap, 'from' | 'use'>): Recipe[] => {
  return namesOf(swap).length ? state.recipes.filter((recipe) => uses(recipe, [{ id: '', ...swap }])) : []
}

/** Whether a recipe has a line that one of these always swaps is about. */
function uses(recipe: Recipe, swaps: Swap[]): boolean {
  const own = new Set(recipeSwaps(recipe).map((swap) => swap.use))
  return Boolean(swaps.length) && Boolean(recipe.ingredients?.some((line) => !own.has(line) && swapLine(swaps, line).used.length))
}

/** Whether something these recipes use was checked in `before` and is not in `after`. */
export function lostCheck(before: AppStateV4, after: AppStateV4, recipes: Recipe[]): boolean {
  const lost = <T extends { checkedFor?: string[] }>(was: T | undefined, now: T) => Boolean(was) && swapChecked(before, was!) && !swapChecked(after, now)
  const doubted = swapsOf(after).filter((swap) => lost(swapsOf(before).find((item) => item.id === swap.id), swap))
  return recipes.some((recipe) => uses(recipe, doubted) || recipeSwaps(recipe).some((swap) => swap.use !== undefined
    && lost(before.recipes.find((item) => item.id === recipe.id)?.swaps?.find((item) => item.use === swap.use), swap)))
}

/** Two swaps that share a name, if there are any. */
export function sharedName(swaps: Swap[]): [Swap, Swap] | undefined {
  const seen = new Map<string, Swap>()
  for (const swap of swaps) for (const name of new Set(namesOf(swap).map((words) => words.join(' ')))) {
    const other = seen.get(name)
    if (other) return [other, swap]
    seen.set(name, swap)
  }
}

export function swapProblem(state: AppStateV4, swap: Swap): string | undefined {
  if (!namesOf(swap).length) return 'Enter what recipes call it.'
  if (!wordsOf(swap.use).length) return 'Enter what you use instead.'
  if (swap.from.trim().length > 160 || swap.use.trim().length > 160 || (swap.avoid?.length ?? 0) > 160) return 'Use up to 160 characters for each.'
  const others = swapsOf(state).filter((item) => item.id !== swap.id)
  const other = others.find((item) => sharedName([item, swap]))
  if (other) return `You already use ${other.use} for ${other.from}. Change that one instead.`
  return others.length >= 100 ? 'You already have the most swaps there can be.' : undefined
}

/**
 * Unchecks what the list now names another product for. What was bought, or could not be found, was the one before.
 * Dinners that are over, and food that went into them, keep how they stood. With several earlier versions, a mark
 * stays if one that holds it already names the same product.
 */
export function reopenShopping(before: AppStateV4[], after: AppStateV4, today: string): AppStateV4 {
  const isOver = (slot: AppStateV4['plans'][number]['slots'][number]) => Boolean(slot.dinnerReadyAt || slot.cookingStartedAt) || slot.date < today
  return { ...after, plans: after.plans.map((plan) => plan.confirmed && plan.shopping ? uncheckItems(after, plan, isOver, ({ id, label, availability }, slots) => {
    const now = shownGrocery(after, slots, label).text
    const renamed = (state: AppStateV4) => shownGrocery(state, slots, label).text !== now
    const holders = before.filter((state) => state.plans.find((item) => item.id === plan.id)?.shopping?.items.some((item) => item.id === id && item.availability === availability))
    return holders.length ? holders.every(renamed) : before.some(renamed)
  }) : plan) }
}

/** Saves the household's swaps. A meal that is now made with something else has to be checked again. */
function withSwaps(state: AppStateV4, swaps: Swap[], today: string): AppStateV4 {
  const household = { ...state.household, swaps }
  if (!swaps.length) delete (household as { swaps?: Swap[] }).swaps
  const next = { ...state, household }
  const made = (from: AppStateV4, recipes: Recipe[]) => JSON.stringify(recipes.map((recipe) => usedLines(from, recipe)))
  return reopenShopping([state], { ...next, meals: state.meals.map((meal) => {
    const recipes = mealRecipes(state, meal)
    return made(state, recipes) !== made(next, recipes) || lostCheck(state, next, recipes) ? recheck(meal) : meal
  }) }, today)
}

export function saveSwap(state: AppStateV4, swap: Swap, today: string): AppStateV4 {
  const saved: Swap = { id: swap.id, from: swap.from.trim(), use: swap.use.trim(), ...(swap.avoid?.trim() && { avoid: swap.avoid.trim() }), ...(swap.checkedFor?.length && { checkedFor: swap.checkedFor }) }
  const swaps = swapsOf(state)
  return withSwaps(state, swaps.some((item) => item.id === saved.id) ? swaps.map((item) => item.id === saved.id ? saved : item) : [...swaps, saved], today)
}
export const removeSwap = (state: AppStateV4, id: string, today: string) => withSwaps(state, swapsOf(state).filter((swap) => swap.id !== id), today)

function withRecipe(state: AppStateV4, recipe: Recipe, ingredients: string[], swaps: RecipeSwap[]): AppStateV4 {
  const next: Recipe = { ...recipe, ingredients, swaps }
  if (!swaps.length) delete next.swaps
  const owner = recipeMeal(state, recipe)
  const saved = { ...state, recipes: state.recipes.map((item) => item.id === recipe.id ? next : item) }
  const sameFood = JSON.stringify(usedLines(state, recipe)) === JSON.stringify(usedLines(saved, next)) && !lostCheck(state, saved, [next])
  return sameFood ? saved : { ...saved, meals: state.meals.map((meal) => meal.id === owner?.id ? recheck(meal) : meal) }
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
  if (!next && recipe.ingredients.length < 2) return 'Keep at least one ingredient. Shopping depends on this list.'
  const swaps = recipeSwaps(recipe)
  const prior = swaps.find((swap) => swap.use === line)
  if (swaps.length >= 100 && !prior) return 'This recipe already has the most swaps there can be.'
  if (next === line && !prior) return 'That is what the recipe already says.'
  // A swap is found again by its line, so that line has to be the only one of its kind.
  if (recipe.ingredients.filter((item) => item === line).length > 1) return 'This recipe lists that line more than once. Edit the recipe to change one of them.'
  if (next && next !== line && recipe.ingredients.includes(next)) return 'This recipe already has that line. Edit the recipe to put the two together.'
  const swap: RecipeSwap = { was: prior?.was ?? line, ...(next && { use: next, ...(avoid?.trim() && { avoid: avoid.trim() }), ...(checkedFor?.length && { checkedFor }) }) }
  const ingredients = next ? recipe.ingredients.map((item, index) => index === at ? next : item) : recipe.ingredients.filter((_, index) => index !== at)
  const others = swaps.filter((item) => item !== prior)
  return withRecipe(state, recipe, ingredients, next === swap.was && next !== line ? others : [...others, swap])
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
  // Our version of a line already says what is used, so no always swap changes it.
  const { text, used } = swapLine(own ? [] : swapsOf(state), line)
  return { text, ...((own || text !== line) && { was: own?.was ?? line }), avoid: [...new Set([own, ...used].flatMap((swap) => swap?.avoid ?? []))], ...(own && { own }) }
}

/** `own` is set when any recipe that needs it has the line as its own version. `used` are the always swaps that it follows, and `rest` is what it says besides them. */
export type GroceryLine = ShownLine & { used: Swap[]; rest: string; /** As a recipe writes it. The list has some lines in small letters. */ said: string }
/** A line of the shopping list. It may stand for the same line in several recipes. Without dinners, any recipe counts. */
export function shownGrocery(state: AppStateV4, slots: { mealId?: string; recipeId?: string }[] | undefined, label: string): GroceryLine {
  const key = normalizedIngredientLine(label)
  const isLine = (line?: string) => line !== undefined && normalizedIngredientLine(line) === key
  const recipes = (slots ? slots.flatMap((slot) => state.recipes.find((recipe) => recipe.id === slot.recipeId) ?? state.recipes.find((recipe) => recipe.mealId === slot.mealId) ?? []) : state.recipes).filter((recipe) => recipe.ingredients?.some(isLine))
  const owns = recipes.map((recipe) => recipeSwaps(recipe).filter((swap) => isLine(swap.use)))
  // Where another recipe needs the same line, the always swap still has to be followed.
  const own = owns.length > 0 && owns.every((swaps) => swaps.length > 0)
  const { text, used, rest } = swapLine(own ? [] : swapsOf(state), label)
  return { text, ...(text !== label && { was: label }), ...(owns.flat()[0] && { own: owns.flat()[0] }), avoid: [...new Set([...owns.flat(), ...used].flatMap((swap) => swap.avoid ?? []))], used, rest, said: recipes.flatMap((recipe) => recipe.ingredients!).find(isLine) ?? label }
}
/** The same in one text, for a sentence. */
export const groceryText = (state: AppStateV4, label: string) => { const { text, avoid } = shownGrocery(state, undefined, label); return avoid.length ? `${text} (not ${avoid.join(' or ')})` : text }

/** Names that recipes use for one thing. */
const sameThing = [['scallion', 'green onion'], ['chickpea', 'garbanzo bean'], ['cilantro', 'coriander'], ['mayonnaise', 'mayo'], ['ketchup', 'catsup']]
/** What recipes are likely to call this, to start a swap from. */
export function nameToSwap(text: string): string {
  const foods = readFoods(wordsOf(text)).flatMap((part) => 'food' in part && !part.food.vague ? [part.food.phrase] : [])
  const name = foods[0] ?? text.replace(/\([^)]*\)|,.*$/g, ' ').replace(/^[\s\d/.½¼¾⅓⅔⅛-]+(?:(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|g|kg|ml|cans?|packages?|packets?|jars?|bags?|box|boxes)\b\.?)?/i, '').replace(/\s+/g, ' ').trim().slice(0, 160)
  return sameThing.find((names) => names.includes(name))?.join(', ') ?? name
}
