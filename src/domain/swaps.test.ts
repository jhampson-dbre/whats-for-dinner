import { describe, expect, it } from 'vitest'
import { createEmptyAppState } from '../state/storage'
import { appStateV4Schema } from '../state/schema'
import { sortMeals } from './restrictionSort'
import { nameToSwap, recipesUsing, removeSwap, saveSwap, shownGrocery, swapInRecipe, swapLine, swapProblem, undoRecipeSwap, usedLines, type Swap } from './swaps'

const swap = (from: string, use: string, more: Partial<Swap> = {}): Swap => ({ id: from.replace(/\W+/g, '-'), from, use, ...more })
const text = (line: string, ...swaps: Swap[]) => swapLine(swaps, line).text
const cream = swap('cream, heavy cream', 'oat cream')
const buns = swap('burger buns', 'Acme Bakery buns', { avoid: 'Golden Oven' })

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
  ])('reads %s as %s', (line, expected) => expect(text(line, cream)).toBe(expected))

  it('names the product to buy, without the brand to avoid', () => {
    expect(text('12 Golden Oven burger buns', buns)).toBe('12 Acme Bakery buns')
    expect(text('12 burger bun, split', buns)).toBe('12 Acme Bakery buns, split')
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

  it('refuses blanks and two swaps for one name, and counts recipes', () => {
    const state = saveSwap(household(), cream)
    expect(swapProblem(state, swap(' ', 'x'))).toBe('Enter what recipes call it.')
    expect(swapProblem(state, swap('milk', ' '))).toBe('Enter what you use instead.')
    expect(swapProblem(state, swap('Heavy creams', 'soy cream'))).toContain('You already use oat cream')
    expect(swapProblem(state, cream)).toBeUndefined()
    expect(recipesUsing(state, cream)).toHaveLength(1)
  })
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
    expect([without, unchecked, checked].map((next) => typeof next === 'string' ? next : group(next).group)).toEqual(['likely', 'unsure', 'likely'])
  })
})

it('suggests the food to swap from an ingredient line', () => {
  expect(nameToSwap('1/2 cup chickpeas, chilled')).toBe('chickpea, garbanzo bean')
  expect(nameToSwap('2 cups Zorbo mix (12 oz)')).toBe('Zorbo mix')
})
