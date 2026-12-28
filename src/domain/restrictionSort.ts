import type { AppStateV4 } from '../state/schema'
import { readFoods, wordsOf, type Food } from './foods'
import { idle, plainName } from './ingredientName'
import { recipeSwaps, restrictionLabels, swapChecked, swapLine } from './swaps'
import { mealRecipes, type Meal, type Recipe } from './upkeep'

/**
 * Sorts meals for a person to check. It never answers for the household: nothing here changes a meal, and
 * whatever is not recognized is "not sure". A packaged food that seldom contains what is avoided is only mentioned.
 */
export type Reason = {
  kind: 'contains' | 'choice' | 'label' | 'packaged' | 'unknown' | 'name' | 'heading' | 'method' | 'no-ingredients' | 'restriction' | 'swap' | 'swap-check'; text: string
  /** One product by name, so one answer settles it in every meal. */
  product?: true
}
export type Sorted = { meal: Meal; group: 'likely' | 'unsure' | 'unlikely'; reasons: Reason[] }
/** What the household said about one product while sorting. */
export type Answers = ReadonlyMap<string, 'fine' | 'avoid'>

/** `settled` is a product the household said it uses instead, and checked. */
const swapReason = (text: string, settled: boolean): Reason => ({ kind: settled ? 'swap' : 'swap-check', text })

type Avoid = { tags: Set<string>; near: Set<string>; words: string[][]; unclear: string[] }

const animals = ['pork', 'beef', 'poultry', 'lamb', 'meat', 'fish', 'shellfish']
const groups: Record<string, string[]> = {
  milk: ['milk'], dairy: ['milk'], lactose: ['milk'], casein: ['milk'], egg: ['egg'], wheat: ['wheat'], gluten: ['wheat', 'gluten'], celiac: ['wheat', 'gluten'], coeliac: ['wheat', 'gluten'],
  soy: ['soy'], soya: ['soy'], soybean: ['soy'], sesame: ['sesame'], 'sesame seed': ['sesame'], peanut: ['peanut'], 'tree nut': ['nut'], nut: ['nut', 'peanut'], fish: ['fish'], shellfish: ['shellfish'], 'shell fish': ['shellfish'], crustacean: ['shellfish'], seafood: ['fish', 'shellfish'],
  pork: ['pork'], beef: ['beef'], 'red meat': ['beef', 'pork', 'lamb'], meat: animals.filter((tag) => !/fish/.test(tag)), poultry: ['poultry'], lamb: ['lamb'], alcohol: ['alcohol'], corn: ['corn'], honey: ['honey'], coconut: ['coconut'],
  vegetarian: animals, vegan: [...animals, 'milk', 'egg', 'honey'],
}
/** Close enough that a person should look, though it is not what was named. */
const near: Record<string, string[]> = { nut: ['coconut', 'peanut'], peanut: ['nut'], wheat: ['gluten', 'oat'], gluten: ['oat'], shellfish: ['fish'], pork: ['meat'], beef: ['meat'], poultry: ['meat'], lamb: ['meat'] }
const asides = new Set('a allergen allergic allergy any anything avoid containing disease diet food free from has have in intolerance intolerant no of product severe strict strictly the to with'.split(' '))
/** Each is about more foods than have its name in them. */
const broad = new Set(['pepper', 'nightshade', 'citrus', 'bean', 'legume', 'squash', 'melon', 'sugar', 'salt'])
const claims = ['dairy free', 'non dairy', 'nondairy', 'dairyless', 'glutenless', 'lactose free', 'gluten free', 'gf', 'wheat free', 'egg free', 'eggless', 'soy free', 'nut free', 'peanut free', 'sesame free', 'keto', 'paleo', 'low carb', 'vegan', 'plant based', 'vegetarian', 'meatless', 'imitation', 'substitute', 'alternative', 'replacement'].map((claim) => claim.split(' '))

/** What the restrictions, in the household's own words, ask to avoid. */
function avoidOf(labels: string[]): Avoid {
  const avoid: Avoid = { tags: new Set(), near: new Set(), words: [], unclear: [] }
  for (const label of labels) {
    // Each part must be exactly one thing that is understood. Anything more may be an exception or a condition.
    const clear = label.split(/[,;&+()/]|\b(?:and|or)\b/i).map((part) => wordsOf(part).filter((word) => !asides.has(word))).filter((words) => words.length).map((words) => {
      const name = words.join(' ')
      if (Object.hasOwn(groups, name)) { groups[name].forEach((tag) => avoid.tags.add(tag)); return true }
      words.forEach((word, at) => [word, words.slice(at, at + 2).join(' ')].forEach((key) => Object.hasOwn(groups, key) && groups[key].forEach((tag) => avoid.tags.add(tag))))
      const foods = readFoods(words)
      foods.forEach((part) => { if ('food' in part && !part.food.vague) { avoid.words.push(wordsOf(part.food.phrase)); part.food.tags.forEach((tag) => tag[0] !== '~' && avoid.near.add(tag)) } })
      const [only] = foods
      return foods.length === 1 && 'food' in only && only.words === words.length && !only.food.vague && !broad.has(name)
    })
    if (!clear.length || clear.includes(false)) avoid.unclear.push(label)
  }
  avoid.tags.forEach((tag) => near[tag]?.forEach((other) => avoid.near.add(other)))
  return avoid
}

const includes = (words: string[], phrase: string[]) => words.some((_, at) => phrase.every((word, offset) => words[at + offset] === word))
const optional = new Set(['optional', 'omit', 'optionally'])

/** What a line says a food is without, or made to replace, and its other words. */
function claimsIn(line: string): { claimed: string[]; words: string[] } {
  let words = wordsOf(line.replace(/\b(?:sugar|fat|salt|cage)[ -]free\b|\bfree[ -]range\b/gi, ' '))
  const claimed: string[] = []
  for (const claim of claims) for (let at = words.length - claim.length; at >= 0; at--) if (claim.every((word, offset) => words[at + offset] === word)) { words = [...words.slice(0, at), ...words.slice(at + claim.length)]; claimed.push(claim.join(' ')) }
  return { claimed, words }
}

/**
 * Gives, for some text, all in it that could matter to the restrictions. Two foods are only the same to the household
 * where this is the same. It says nothing about whether either one is fine.
 */
export function restrictionMarks(labels: string[]): (text: string) => string {
  if (!labels.length) return () => ''
  const avoid = avoidOf(labels)
  const every = avoid.unclear.length > 0 || avoid.words.length > 0
  const matters = (tag: string) => { const name = tag.replace('~', ''); return every || tag === '~all' || avoid.tags.has(name) || avoid.near.has(name) }
  return (text) => {
    const { claimed, words } = claimsIn(text)
    const foods = readFoods(words).flatMap((part) => 'food' in part ? [part.food] : [])
    return JSON.stringify([claimed, foods.flatMap(({ tags }) => [...tags].filter(matters)), foods.flatMap(({ phrase }) => avoid.words.some((name) => includes(wordsOf(phrase), name)) ? [phrase] : []), avoid.words.length > 0 && foods.some((food) => food.made)]
      .map((marks) => Array.isArray(marks) ? [...new Set(marks)].sort() : marks))
  }
}

/**
 * Whether two foods could differ in something that matters to the restrictions without this being able to tell: one is
 * called something that this does not know, or passes over elsewhere, and the other is not. Where it does not know what
 * a restriction is about, any other word counts. Two names for one thing never do.
 */
export function restrictionDoubts(labels: string[]): (one: string, other: string) => boolean {
  if (!labels.length) return () => false
  const every = avoidOf(labels).unclear.length > 0
  const said = (name: string) => {
    const words = every ? wordsOf(plainName(name)) : claimsIn(plainName(name)).words
    const known = every ? [] : readFoods(words).flatMap((part) => 'food' in part && !part.food.vague ? words.slice(part.at, part.at + part.words).map((_, offset) => part.at + offset) : [])
    return [...new Set(words.filter((word, at) => !known.includes(at) && (every || !idle.has(word))))].sort().join()
  }
  return (one, other) => said(one) !== said(other)
}

function readLine(said: string, avoid: Avoid, state: AppStateV4) {
  const { rest: line, used } = swapLine(state.household.swaps ?? [], said)
  const { claimed, words } = claimsIn(line)
  const choiceOf = (at: number) => words.slice(0, at).filter((word) => word === 'or' || word === '/').length
  const parts = readFoods(words)
  const isAvoided = ({ tags, phrase }: Food) => avoid.words.some((name) => includes(wordsOf(phrase), name)) || [...tags].some((tag) => avoid.tags.has(tag))
  const without = new Set(parts.flatMap((part) => 'food' in part ? [choiceOf(part.at)] : []))
  parts.forEach((part) => 'food' in part && isAvoided(part.food) && without.delete(choiceOf(part.at)))
  const avoidable = without.size > 0 && words.some((word) => word === 'or' || word === '/') || words.some((word) => optional.has(word))
  const whole = said.trim()
  const reasons = parts.flatMap((part): Reason[] => {
    if (!('food' in part)) return [{ kind: 'unknown', text: whole }]
    const { food } = part
    // A substitute is named for what it is not, so nothing says what it is made of.
    if (claimed.length) return [{ kind: 'label', text: `${claimed[0]} ${food.phrase}`, ...(!food.vague && { product: true }) }]
    if (isAvoided(food)) return [{ kind: avoidable ? 'choice' : 'contains', text: food.phrase }]
    if (food.vague) return [{ kind: 'unknown', text: whole }]
    const doubtful = [...food.tags].some((tag) => { const name = tag.replace('~', ''); return name === 'all' || avoid.near.has(name) || avoid.tags.has(name) })
    // A single plain food, such as tomato, can be in anything that is made.
    if (doubtful || food.made && avoid.words.length) return [{ kind: 'label', text: food.phrase, product: true }]
    return food.made ? [{ kind: 'packaged', text: food.phrase }] : []
  })
  if (!parts.length && !used.length && whole) reasons.push({ kind: 'unknown', text: whole })
  used.forEach((swap) => reasons.push(swapReason(`uses ${swap.use}`, swapChecked(state, swap))))
  // What was swapped still explains a shorter name for it in the method.
  return { reasons, foods: (used.length ? [...parts, ...readFoods(wordsOf(said))] : parts).flatMap((part) => 'food' in part ? [part.food.phrase] : []) }
}

/** In a method these are mostly something to do, not something to add. */
const verbs = new Set(['roll', 'toast', 'shell', 'bone'])

function readRecipe(recipe: Recipe, avoid: Avoid, state: AppStateV4): Reason[] {
  const lines = (recipe.ingredients ?? []).filter((line) => line.trim())
  if (!lines.length) return [{ kind: 'no-ingredients', text: recipe.title }]
  const isHeading = (line: string) => /:\s*$/.test(line)
  const swaps = recipeSwaps(recipe)
  const own = new Map(swaps.flatMap((swap) => swap.use === undefined ? [] : [[swap.use, swap] as const]))
  const listed = lines.filter((line) => !isHeading(line)).map((line) => { const swap = own.get(line); return swap ? { reasons: [swapReason(`uses ${line}`, swapChecked(state, swap))], foods: [] } : readLine(line, avoid, state) })
  /** What this household no longer puts in, though the method may still name it. */
  /** Outside the list, a name that this recipe has its own version of means that, and not an always swap. */
  const elsewhere = { ...state, household: { ...state.household, swaps: (state.household.swaps ?? []).flatMap((swap) => {
    const from = swap.from.split(',').filter((name) => !swaps.some(({ was }) => swapLine([{ ...swap, from: name }], was).used.length)).join(',')
    return from.trim() ? [{ ...swap, from }] : []
  }) } }
  const always = (state.household.swaps ?? []).filter((swap) => lines.some((line) => !isHeading(line) && !own.has(line) && swapLine([swap], line).used.length))
  const replaced = new Set([...swaps.map((swap) => swap.was), ...always.flatMap((swap) => swap.from.split(','))].flatMap((text) => readFoods(wordsOf(text)).flatMap((part) => 'food' in part ? [part.food.phrase] : [])))
  if (!listed.length) return [{ kind: 'no-ingredients', text: recipe.title }]
  const foods = listed.flatMap((line) => line.foods)
  // Outside the list, only named foods count, and a product that the list already names more exactly does not.
  const mentions = (kind: 'name' | 'heading' | 'method', text: string) => readLine(text, avoid, elsewhere).reasons.flatMap((reason): Reason[] => {
    if (replaced.has(reason.text) || reason.kind === 'swap') return []
    if (reason.kind === 'swap-check') return [reason]
    if (reason.kind === 'unknown' || kind === 'method' && verbs.has(reason.text)) return []
    if (reason.kind !== 'label' && reason.kind !== 'packaged') return [{ kind, text: reason.text }]
    return (reason.product || reason.kind === 'packaged') && !foods.some((food) => food.endsWith(` ${reason.text}`)) ? [reason] : []
  })
  return [...listed.flatMap((line) => line.reasons), ...swaps.filter((swap) => swap.use === undefined).map((swap) => swapReason(`without ${swap.was}`, true)), ...lines.filter(isHeading).flatMap((line) => mentions('heading', line)), ...mentions('name', recipe.title), ...(recipe.instructions ?? []).flatMap((step) => mentions('method', step))]
}

export function sortMeals(state: AppStateV4, meals: Meal[], answers: Answers = new Map()): Sorted[] {
  const avoid = avoidOf(restrictionLabels(state))
  return meals.map((meal) => {
    const recipes = mealRecipes(state, meal)
    const named = recipes.length ? readLine(meal.name, avoid, state).reasons.filter((reason) => reason.kind === 'contains' || reason.kind === 'choice' || reason.kind === 'swap-check').map((reason): Reason => reason.kind === 'swap-check' ? reason : { kind: 'name', text: reason.text }) : [{ kind: 'no-ingredients' as const, text: meal.name }]
    const found = [...avoid.unclear.map((text): Reason => ({ kind: 'restriction', text })), ...recipes.flatMap((recipe) => readRecipe(recipe, avoid, state)), ...named]
    const answered = found.flatMap((reason): Reason[] => {
      const answer = reason.product && answers.get(reason.text)
      return answer === 'fine' ? [] : answer === 'avoid' ? [{ kind: 'contains', text: reason.text }] : [reason]
    })
    const sure = new Set(answered.filter((reason) => reason.kind === 'contains').map((reason) => reason.text))
    const reasons = [...new Map(answered.filter((reason) => reason.kind === 'contains' || !sure.has(reason.text)).map((reason) => [`${reason.kind} ${reason.text}`, reason])).values()]
    return { meal, group: sure.size ? 'unlikely' : reasons.some((reason) => reason.kind !== 'packaged' && reason.kind !== 'swap') ? 'unsure' : 'likely', reasons }
  })
}
