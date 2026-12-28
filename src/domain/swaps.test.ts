import { describe, expect, it } from 'vitest'
import { createEmptyAppState } from '../state/storage'
import { appStateV4Schema } from '../state/schema'
import { sortMeals } from './restrictionSort'
import { setAvailability, shoppingList } from './shoppingList'
import { groceryText, nameToSwap, recipesUsing, removeSwap as remove, saveSwap as save, shownGrocery, swapInRecipe, swapLine, swapProblem, undoRecipeSwap, usedLines, type Swap } from './swaps'

const swap = (from: string, use: string, more: Partial<Swap> = {}): Swap => ({ id: from.replace(/\W+/g, '-'), from, use, ...more })
const text = (line: string, ...swaps: Swap[]) => swapLine(swaps, line).text
const cream = swap('cream, heavy cream', 'oat cream')
const buns = swap('burger buns', 'Acme Bakery buns', { avoid: 'Golden Oven' })

const today = '2026-08-17'
const saveSwap = (state: Parameters<typeof save>[0], item: Swap) => save(state, item, today)
const removeSwap = (state: Parameters<typeof save>[0], id: string) => remove(state, id, today)

function household() {
  const state = createEmptyAppState()
  state.household.hardRestrictions = [{ id: 'd', label: 'Dairy' }]
  const add = (id: string, ...ingredients: string[]) => { state.meals.push({ id, name: id, active: true, safetyReview: 'approved' }); state.recipes.push({ id: `${id}-r`, mealId: id, title: id, ingredients }) }
  add('Soup', '1 cup heavy cream', '1 onion'); add('Rice', '1 cup rice', '1 carrot'); add('Pie', '2 tbsp butter', '1 cup rice')
  return state
}
const reviews = (state: ReturnType<typeof household>) => state.meals.map((meal) => meal.safetyReview)

describe('always swaps', () => {
  it.each([
    ['1/2 cup Heavy Cream, warmed', '1/2 cup oat cream, warmed'], ['1 cup oat cream', '1 cup oat cream'], ['1 cup oat heavy cream', '1 cup oat cream'],
    ['1 cup cream, plus more heavy cream', '1 cup oat cream, plus more oat cream'], ['1 cup cream cheese', '1 cup cream cheese'], ['8 oz ice cream', '8 oz ice cream'], ['1 cup creamed corn', '1 cup creamed corn'], ['1 onion', '1 onion'],
    ['1 can cream corn', '1 can cream corn'], ['1 can cream of potato soup', '1 can cream of potato soup'], ['1 cup cream powder', '1 cup cream powder'], ['1 cup cream crackers', '1 cup cream crackers'], ['1cream', '1 oat cream'], ['1 cup cream roasted corn', '1 cup cream roasted corn'], ['1 cup cream cold whipped', '1 cup oat cream cold whipped'], ['1 cup cream for the corn', '1 cup oat cream for the corn'],
    ['1 cup cream or milk', '1 cup oat cream or milk'], ['1 cup cream (chilled)', '1 cup oat cream (chilled)'], ['onion, cream', 'onion, oat cream'],
  ])('reads %s as %s', (line, expected) => expect(text(line, cream)).toBe(expected))

  it('names the product to buy, without the brand to avoid', () => {
    expect(text('12 Golden Oven burger buns', buns)).toBe('12 Acme Bakery buns')
    expect(text('12 burger bun, split', buns)).toBe('12 Acme Bakery buns, split')
  })

  it('does not repeat words that are already in the product name', () => {
    expect(text('1 cup oat cream', swap('cream', 'Acme oat cream'))).toBe('1 cup Acme oat cream')
    expect(text('1 cup oat and cream', swap('cream', 'Acme oat and rice cream'))).toBe('1 cup oat and Acme oat and rice cream')
  })

  it('keeps signs in a product name, and never swaps what another swap put in', () => {
    expect(text('1 cup cream and 2 burger buns', swap('burger buns', 'cream $& rolls'), cream)).toBe('1 cup oat cream and 2 cream $& rolls')
    expect(text('2 tbsp butter', swap('butter', 'Acme oil spread'), swap('oil', 'broth'))).toBe('2 tbsp Acme oil spread')
  })

  it('sends only the meals it changes back for a check, also when it is removed', () => {
    const state = household()
    const next = saveSwap(state, cream)
    expect(reviews(next)).toEqual(['unknown', 'approved', 'approved'])
    expect(next.recipes).toEqual(state.recipes)
    expect(appStateV4Schema.safeParse(next).success).toBe(true)
    const approved = { ...next, meals: state.meals }
    expect(reviews(saveSwap(approved, { ...cream, avoid: 'Acme' }))).toEqual(['approved', 'approved', 'approved'])
    const removed = removeSwap(approved, cream.id)
    expect(reviews(removed)).toEqual(['unknown', 'approved', 'approved'])
    expect(removed.household).not.toHaveProperty('swaps')
  })

  it('takes back confirmations when someone takes back that they checked the product', () => {
    const state = { ...saveSwap(household(), { ...cream, checkedFor: ['Dairy'] }), meals: household().meals }
    expect(reviews(saveSwap(state, cream))).toEqual(['unknown', 'approved', 'approved'])
  })

  it('unchecks what was bought or unavailable under another product, but not for a dinner that is over', () => {
    const state = household()
    state.plans.push({ id: 'w', confirmed: true, slots: [{ id: 'mon', date: '2026-08-17', mealId: 'Soup', recipeId: 'Soup-r' }, { id: 'tue', date: '2026-08-18', mealId: 'Rice', recipeId: 'Rice-r' }] })
    const status = (from: typeof state) => Object.fromEntries(shoppingList(from, 'w').rows.map((row) => [row.label, row.status]))
    const mark = (from: typeof state, label: string, how: 'available' | 'unavailable') => setAvailability(from, 'w', shoppingList(from, 'w').rows.find((row) => row.label === label)!.id, how)
    const bought = mark(mark(state, '1 cup heavy cream', 'available'), '1 cup rice', 'available')
    expect(status(saveSwap(bought, cream))).toMatchObject({ '1 cup heavy cream': 'open', '1 cup rice': 'checked' })
    expect(status(saveSwap(mark(state, '1 cup heavy cream', 'unavailable'), cream))['1 cup heavy cream']).toBe('open')
    const again = mark(saveSwap(bought, cream), '1 cup heavy cream', 'available')
    expect(status(saveSwap(again, { ...cream, avoid: 'Acme' }))['1 cup heavy cream']).toBe('checked')
    bought.plans[0].slots[0].dinnerReadyAt = '2026-08-17T23:00:00.000Z'
    expect(saveSwap(bought, cream).plans).toEqual(bought.plans)
    // The same line for a cooked dinner and a later one. Only what the later one waits for is open again.
    const twice = household()
    twice.plans.push({ id: 'w', confirmed: true, slots: [{ id: 'mon', date: '2026-08-17', mealId: 'Soup', recipeId: 'Soup-r' }, { id: 'tue', date: '2026-08-18', mealId: 'Soup', recipeId: 'Soup-r' }] })
    const both = setAvailability(twice, 'w', shoppingList(twice, 'w').rows[0].id, 'available')
    both.plans[0].slots[0].dinnerReadyAt = '2026-08-17T23:00:00.000Z'
    expect(saveSwap(both, cream).plans[0].shopping!.items.map((item) => [item.sourceSlotIds![0], item.availability])).toEqual([['mon', 'available'], ['tue', 'skipped']])
    delete both.plans[0].slots[0].dinnerReadyAt
    expect(save(both, cream, '2026-09-01').plans).toEqual(both.plans)
  })

  it('refuses blanks and two swaps for one name, and counts recipes', () => {
    const state = saveSwap(household(), cream)
    expect(swapProblem(state, swap(' ', 'x'))).toBe('Enter what recipes call it.')
    expect(swapProblem(state, swap('milk', ' '))).toBe('Enter what you use instead.')
    expect(swapProblem(state, swap('Heavy creams', 'soy cream'))).toContain('You already use oat cream')
    expect(swapProblem(state, cream)).toBeUndefined()
    expect(recipesUsing(state, cream)).toHaveLength(1)
  })
})

it('reads egg-less as one word in what a swap is from and for', () => {
  const swap = (from: string, use: string): Swap => ({ id: 'x', from, use })
  expect(text('2 tbsp egg-less mayo', swap('egg-less mayo, mayo', 'Acme spread'))).toBe('2 tbsp Acme spread')
  expect(text('2 tbsp Egg-Less Mayo', swap('egg-less mayo', 'Acme spread'))).toBe('2 tbsp Acme spread')
  expect(text('2 tbsp eggless mayo', swap('egg-less mayo', 'Acme spread'))).toBe('2 tbsp Acme spread')
  expect(text('2 tbsp mayo', swap('mayo', 'egg-less mayo'))).toBe('2 tbsp egg-less mayo')
  expect(text('2 tbsp egg-less mayo', swap('mayo', 'egg-less mayo'))).toBe('2 tbsp egg-less mayo')
})

describe('our version of one recipe', () => {
  it('changes one line, remembers what it said, and can go back', () => {
    const next = swapInRecipe(household(), 'Soup-r', '1 cup heavy cream', { use: ' 1 cup  blended beans ', avoid: 'Acme' })
    if (typeof next === 'string') throw new Error(next)
    expect(next.recipes[0]).toMatchObject({ ingredients: ['1 cup blended beans', '1 onion'], swaps: [{ was: '1 cup heavy cream', use: '1 cup blended beans', avoid: 'Acme' }] })
    expect(reviews(next)).toEqual(['unknown', 'approved', 'approved'])
    expect(appStateV4Schema.safeParse(next).success).toBe(true)
    const again = swapInRecipe(next, 'Soup-r', '1 cup blended beans', { use: '1 cup broth' })
    if (typeof again === 'string') throw new Error(again)
    expect(again.recipes[0].swaps).toEqual([{ was: '1 cup heavy cream', use: '1 cup broth' }])
    expect(undoRecipeSwap(again, 'Soup-r', again.recipes[0].swaps![0]).recipes[0]).toEqual(household().recipes[0])
    expect(shownGrocery(next, [{ mealId: 'Soup' }], '1 cup blended beans').avoid).toEqual(['Acme'])
  })

  it('can be checked later, which takes nothing back, and a check can be withdrawn', () => {
    const next = swapInRecipe(household(), 'Soup-r', '1 cup heavy cream', { use: '1 cup soy cream' })
    if (typeof next === 'string') throw new Error(next)
    const approved = { ...next, meals: household().meals }
    const checked = swapInRecipe(approved, 'Soup-r', '1 cup soy cream', { use: '1 cup soy cream', checkedFor: ['Dairy'] })
    if (typeof checked === 'string') throw new Error(checked)
    expect(checked.recipes[0].swaps).toEqual([{ was: '1 cup heavy cream', use: '1 cup soy cream', checkedFor: ['Dairy'] }])
    expect(reviews(checked)[0]).toBe('approved')
    const withdrawn = swapInRecipe(checked, 'Soup-r', '1 cup soy cream', { use: '1 cup soy cream' })
    expect(typeof withdrawn === 'string' ? withdrawn : reviews(withdrawn)[0]).toBe('unknown')
  })

  it('wins over an always swap, in the recipe, the list and the count', () => {
    const next = swapInRecipe(household(), 'Soup-r', '1 cup heavy cream', { use: '1 cup rice cream', avoid: 'Golden Oven' })
    if (typeof next === 'string') throw new Error(next)
    const both = saveSwap(next, { ...cream, avoid: 'Acme' })
    expect(usedLines(both, both.recipes[0])[0]).toBe('1 cup rice cream')
    expect(groceryText(both, '1 cup rice cream')).toBe('1 cup rice cream (not Golden Oven)')
    expect(recipesUsing(both, cream)).toHaveLength(0)
    both.recipes[1].ingredients!.push('1 cup rice cream')
    expect(shownGrocery(both, [{ mealId: 'Soup' }, { mealId: 'Rice' }], '1 cup rice cream')).toMatchObject({ text: '1 cup rice oat cream', avoid: ['Golden Oven', 'Acme'] })
  })

  it('refuses a line it could not find again', () => {
    const state = household()
    state.recipes[0].ingredients = ['1 cup cream', '1 cup cream', '1 onion']
    expect(swapInRecipe(state, 'Soup-r', '1 cup cream', {})).toContain('more than once')
    expect(swapInRecipe(state, 'Soup-r', '1 onion', { use: '1 cup cream' })).toContain('already has that line')
  })

  it('can leave a line out, but not the last one', () => {
    const next = swapInRecipe(household(), 'Soup-r', '1 cup heavy cream', {})
    if (typeof next === 'string') throw new Error(next)
    expect(usedLines(next, next.recipes[0])).toEqual(['1 onion'])
    expect(swapInRecipe(next, 'Soup-r', '1 onion', {})).toContain('Keep at least one ingredient')
    expect(undoRecipeSwap(next, 'Soup-r', next.recipes[0].swaps![0]).recipes[0].ingredients).toEqual(['1 onion', '1 cup heavy cream'])
    expect(swapInRecipe(next, 'Soup-r', '1 cup heavy cream', { use: 'x' })).toContain('changed in the meantime')
  })
})

describe('sorting with swaps', () => {
  const group = (state: ReturnType<typeof household>) => sortMeals(state, state.meals.slice(0, 1))[0]

  it('counts a swap only once a person checked the product for every restriction', () => {
    const state = household()
    expect(group(state).group).toBe('unlikely')
    expect(group(saveSwap(state, cream))).toMatchObject({ group: 'unsure', reasons: [{ kind: 'swap-check', text: 'uses oat cream' }] })
    const checked = saveSwap(state, { ...cream, checkedFor: ['Dairy'] })
    expect(group(checked)).toMatchObject({ group: 'likely', reasons: [{ kind: 'swap', text: 'uses oat cream' }] })
    checked.household.hardRestrictions.push({ id: 's', label: 'Soy' })
    expect(group(checked).group).toBe('unsure')
  })

  it('still finds what else a swapped line or its method has', () => {
    const state = saveSwap(household(), { ...cream, checkedFor: ['Dairy'] })
    state.recipes[0].ingredients = ['1 cup heavy cream and 2 tbsp butter']
    expect(group(state).group).toBe('unlikely')
    state.recipes[0].ingredients = ['1 cup heavy cream']
    state.recipes[0].instructions = ['Stir in the heavy cream.']
    expect(group(state).group).toBe('likely')
    state.recipes[0].instructions = ['Stir in the butter.']
    expect(group(state)).toMatchObject({ group: 'unsure', reasons: expect.arrayContaining([{ kind: 'method', text: 'butter' }]) })
  })

  it.each([
    ['its method', { instructions: ['Stir in the heavy cream.'] }], ['its title', { title: 'Onions in cream' }], ['a heading', { ingredients: ['For the cream:', '1 onion'] }],
  ])('is not settled by an unchecked swap that only %s names', (_where, change) => {
    const state = household()
    Object.assign(state.recipes[0], { ingredients: ['1 onion'], ...change })
    expect(group(saveSwap(state, cream)).group).toBe('unsure')
    expect(group(saveSwap(state, { ...cream, checkedFor: ['Dairy'] })).group).toBe('likely')
  })

  it('is not settled by an unchecked swap for a food in the name of the meal', () => {
    const state = household()
    state.recipes[0].ingredients = ['1 onion']
    state.meals[0].name = 'Onions with cream'
    expect(group(saveSwap(state, cream)).group).toBe('unsure')
  })

  it.each(['1 lb butter chicken', '1 cup butter pecans', '1 cup butter powder', '1 cup butter crackers', '1 jar cookie butter', '1 lb butter roasted turkey', '1 cup butter toasted pecans'])('does not let a checked swap settle %s', (line) => {
    const state = household()
    state.recipes[0].ingredients = [line]
    expect(group(saveSwap(state, swap('butter', 'Acme spread', { checkedFor: ['Dairy'] }))).group).not.toBe('likely')
  })

  it('does not ask about the short name of what was swapped', () => {
    const state = saveSwap(household(), { ...buns, checkedFor: ['Dairy'] })
    state.recipes[0].ingredients = ['8 burger buns', '1 onion']
    state.recipes[0].instructions = ['Toast the buns.']
    expect(group(state).group).toBe('likely')
    state.recipes[0].instructions = ['Toast the hot dog buns.']
    expect(group(state).group).toBe('unsure')
  })

  it('follows our version of a recipe, though the method still names what was there', () => {
    const state = household()
    state.recipes[0].instructions = ['Pour in the heavy cream.']
    const without = swapInRecipe(state, 'Soup-r', '1 cup heavy cream', {})
    const unchecked = swapInRecipe(state, 'Soup-r', '1 cup heavy cream', { use: '1 cup soy cream' })
    const checked = swapInRecipe(state, 'Soup-r', '1 cup heavy cream', { use: '1 cup soy cream', checkedFor: ['Dairy'] })
    if (typeof without === 'string') throw new Error(without)
    expect(group(saveSwap(without, cream)).group).toBe('likely')
    // Another name of that always swap is still about something nobody checked.
    const milky = structuredClone(without)
    milky.recipes[0].instructions = ['Pour in the heavy cream.', 'Stir in the milk.']
    expect(group(saveSwap(milky, swap('cream, heavy cream, milk', 'oat drink'))).group).toBe('unsure')
    expect([without, unchecked, checked].map((next) => typeof next === 'string' ? next : group(next).group)).toEqual(['likely', 'unsure', 'likely'])
  })
})

it('suggests the food to swap from an ingredient line', () => {
  expect(nameToSwap('1/2 cup chickpeas, chilled')).toBe('chickpea, garbanzo bean')
  expect(nameToSwap('2 cups Zorbo mix (12 oz)')).toBe('Zorbo mix')
})
