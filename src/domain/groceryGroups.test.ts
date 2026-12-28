import { describe, expect, it } from 'vitest'
import { appStateV4Schema, type AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { amountText, combineDoubts, combineItems, combineProblem, groceryGroups, listSeparately, removeGroceryName, unusedNames, type GroceryGroup } from './groceryGroups'
import { readIngredient } from './ingredientName'
import { setAvailability, shoppingList } from './shoppingList'
import { saveSwap, swapInRecipe } from './swaps'

/** One dinner a day, each with these ingredients. */
function week(...dinners: string[][]): AppStateV4 {
  const state = createEmptyAppState()
  dinners.forEach((ingredients, index) => { state.meals.push({ id: `m${index}`, name: `Dish ${index}`, active: true }); state.recipes.push({ id: `r${index}`, mealId: `m${index}`, title: `Dish ${index}`, ingredients }) })
  state.plans.push({ id: 'w', confirmed: true, slots: dinners.map((_, index) => ({ id: `s${index}`, date: `2026-08-${17 + index}`, mealId: `m${index}`, recipeId: `r${index}` })) })
  return state
}
const groups = (state: AppStateV4) => groceryGroups(state, state.plans[0], shoppingList(state, 'w').rows)
const list = (state: AppStateV4) => groups(state).map(({ title, amount }) => [title, amount].filter(Boolean).join(': '))
const find = (state: AppStateV4, title: string): GroceryGroup => groups(state).find((group) => group.title === title)!
const combine = (state: AppStateV4, from: string, into: string) => combineItems(state, find(state, from), find(state, into), `${from} ${into}`.replaceAll(' ', '-'))
const restricted = (state: AppStateV4, ...labels: string[]) => ({ ...state, household: { ...state.household, hardRestrictions: labels.map((label) => ({ id: label, label })) } })
const chicken = [['3 boneless skinless chicken breast'], ['1.5 lb chicken breast'], ['6 cups shredded cooked chicken breast']]

describe('one item for one thing to buy', () => {
  it('puts three ways to ask for chicken breast together, with each amount', () => {
    const [group, ...others] = groups(week(...chicken))
    expect(others).toEqual([])
    expect(group).toMatchObject({ title: 'Chicken breast', amount: '3 + 1.5 lb + 6 cups (cooked)', status: 'open' })
    expect(group.rows.map((row) => row.label)).toEqual(['3 boneless skinless chicken breast', '1.5 lbs chicken breast', '6 cups shredded cooked chicken breast'])
    expect(group.names).toEqual([
      { name: 'boneless skinless chicken breast', product: 'chicken breast', example: '3 boneless skinless chicken breast' }, { name: 'chicken breast', product: 'chicken breast', example: '1.5 lbs chicken breast' }, { name: 'cooked shredded chicken breast', product: 'chicken breast', example: '6 cups shredded cooked chicken breast' },
    ])
  })

  it('keeps the order of the list, and what differs, apart', () => {
    expect(list(week(['2 tbsp butter', '1 onion', '1 cup milk'], ['1 tbsp vegan butter', '2 large onions, diced', '1 cup non-dairy milk']))).toEqual(['Butter: 2 tbsp', 'Onion: 3', 'Milk: 1 cup', 'Vegan butter: 1 tbsp', 'Non-dairy milk: 1 cup'])
  })

  it('counts a line that one recipe has twice as often as it is there, and names its dinner once for each', () => {
    const [group] = groups(week(['1 onion', '1 onion']))
    expect(group.amount).toBe('2')
    expect(group.lines).toHaveLength(2)
    expect(group.own).toHaveLength(1)
  })

  it('follows the status of every line', () => {
    let state = week(...chicken)
    const mark = (index: number, how: 'available' | 'unavailable') => { state = setAvailability(state, 'w', shoppingList(state, 'w').rows[index].id, how) }
    mark(0, 'available')
    expect(groups(state)[0]).toMatchObject({ status: 'partly-checked', marked: false })
    mark(1, 'unavailable')
    expect(groups(state)[0]).toMatchObject({ status: 'rest-unavailable', marked: false })
    mark(1, 'available'); mark(2, 'available')
    expect(groups(state)[0].status).toBe('checked')
  })

  it('takes the amounts of a larger batch', () => {
    const state = week(['2 cups chopped onion'], ['1 onion'])
    state.recipes[0].leftoverQuantityMultiplier = 1.5
    expect(list(state)).toEqual(['Onion: 3 cups + 1'])
  })
})

describe('amounts', () => {
  const text = (...lines: string[]) => amountText(lines.map((line) => readIngredient(line).amounts))
  it.each([
    [['1 onion', '2 onions'], '3'], [['1/2 cup milk', '1/4 cup milk'], '3/4 cup'], [['1/3 cup milk', '1 cup milk'], '1 1/3 cups'], [['0.1 cup milk', '0.2 cup milk'], '0.3 cup'], [['1/7 cup milk'], '0.14 cup'],
    [['1.5 lb beef', '8 oz beef'], '2 lb'], [['8 oz beef', '12 oz beef'], '20 oz'], [['1 to 1.5 lb beef'], '1 to 1.5 lb'], [['1 to 1.5 lb beef', '2 lb beef'], '3 to 3.5 lb'],
    [['1 tbsp oil', '1 cup oil', '2 tbsp oil'], '3 tbsp + 1 cup'], [['1 cup plus 2 tbsp flour', '1 cup flour'], '2 cups + 2 tbsp'],
    [['2 (15 oz) cans corn', '1 (15 oz) can corn'], '3 cans (15 oz)'], [['1 bunch parsley', '1 bunch parsley'], '2 bunches'], [['1 box pasta', '1 box pasta'], '2 boxes'], [['a pinch of salt', '1 dash salt', '1 dash salt'], '1 pinch + 2 dashes'], [['2-inch piece ginger'], '2 inches'], [['1 dozen eggs', '1 dozen eggs'], '2 dozen'],
    [['1 cup cooked rice', '1 cup rice', '2 cups rice, cooked'], '3 cups (cooked) + 1 cup'],
    [['1 onion, plus 1 more for garnish'], '1, plus some more'], [['1 cup flour, 1/2 cup for dusting', '2 cups flour'], '3 cups, plus some more'], [['1 3 lb chuck roast', '2 lb chuck roast'], '1 (3 lb) + 2 lb'], [['2 cans (28 oz each) tomatoes', '1 (15 oz) can tomatoes'], '2 cans (28 oz) + 1 can (15 oz)'],
    [['2 400g cans tomatoes', '1 400g can tomatoes'], '3 cans (400 g)'], [['8 oz milk', '1 lb milk'], '8 oz + 1 lb'], [['8 fl oz milk', '4 fluid ounces milk'], '12 fl oz'], [['1 lb beef', '8 fl oz beef'], '1 lb + 8 fl oz'],
    [['1 tsp salt', 'salt to taste'], '1 tsp, plus some more'], [['salt', 'salt to taste'], ''],
  ])('adds %j as %s', (lines, expected) => expect(text(...lines)).toBe(expected))
})

describe('names the household put together', () => {
  const start = week(['2 cups zorbo beans'], ['1 can pinto beans'], ['1 cup white zorbo beans'])

  it('lists one thing as another, for every recipe, until that is taken back', () => {
    const taught = combine(start, 'Zorbo bean', 'White zorbo bean')
    expect(taught.household.groceryNames).toEqual([{ id: 'Zorbo-bean-White-zorbo-bean', name: 'zorbo bean', as: 'white zorbo bean' }])
    expect(taught.recipes).toBe(start.recipes)
    expect(appStateV4Schema.safeParse(taught).success).toBe(true)
    expect(list(taught)).toEqual(['White zorbo bean: 3 cups', 'Canned pinto bean: 1 can'])
    expect(removeGroceryName(taught, 'Zorbo-bean-White-zorbo-bean')).toEqual(start)
    expect(removeGroceryName(taught, 'Zorbo-bean-White-zorbo-bean').household).not.toHaveProperty('groceryNames')
  })

  it('takes along what was put together before', () => {
    const all = combine(combine(start, 'Zorbo bean', 'White zorbo bean'), 'White zorbo bean', 'Canned pinto bean')
    expect(all.household.groceryNames?.map(({ name, as }) => [name, as])).toEqual([['zorbo bean', 'canned pinto bean'], ['white zorbo bean', 'canned pinto bean']])
    expect(list(all)).toEqual(['Canned pinto bean: 3 cups + 1 can'])
  })

  it('lists one wording separately, and puts it back', () => {
    const state = week(...chicken)
    const [, , { name, product }] = groups(state)[0].names
    const apart = listSeparately(state, name, product, 'x')
    expect(apart.household.groceryNames).toEqual([{ id: 'x', name, as: name }])
    expect(list(apart)).toEqual(['Chicken breast: 3 + 1.5 lb', 'Cooked shredded chicken breast: 6 cups (cooked)'])
    const back = combine(apart, 'Cooked shredded chicken breast', 'Chicken breast')
    expect(back.household.groceryNames).toEqual([{ id: 'x', name, as: 'chicken breast' }])
    expect(list(back)).toEqual(['Chicken breast: 3 + 1.5 lb + 6 cups (cooked)'])
  })

  it('replaces a saved match that a restriction has set aside', () => {
    const state = week(['1 cup butter'], ['1 cup vegan butter'], ['1 cup salted butter'])
    state.household.groceryNames = [{ id: 'old', name: 'butter', as: 'vegan butter' }]
    state.household.hardRestrictions = [{ id: 'd', label: 'Dairy' }]
    expect(list(state)).toHaveLength(3)
    const next = combineItems(state, find(state, 'Butter'), find(state, 'Salted butter'), 'new', ['Dairy'])
    expect(next.household.groceryNames).toEqual([{ id: 'old', name: 'butter', as: 'salted butter', checkedFor: ['Dairy'] }])
    expect(list(next)).toEqual(['Salted butter: 2 cups', 'Vegan butter: 1 cup'])
  })

  it('only takes back what was taught where that is enough', () => {
    const taught = combine(start, 'Zorbo bean', 'White zorbo bean')
    expect(listSeparately(taught, 'zorbo bean', 'zorbo bean', 'x')).toEqual(start)
    // Taught for the food, so one wording of it needs its own entry.
    const thighs = combine(week(['1 lb chicken thighs'], ['6 boneless chicken thighs'], ['1 lb chicken breast']), 'Chicken thigh', 'Chicken breast')
    expect(list(thighs)).toEqual(['Chicken breast: 2 lb + 6'])
    expect(list(listSeparately(thighs, 'boneless chicken thigh', 'chicken thigh', 'x'))).toEqual(['Chicken breast: 2 lb', 'Boneless chicken thigh: 6'])
  })

  it('says why two items cannot be put together', () => {
    const problem = (state: AppStateV4, from: string, into: string) => combineProblem(state, find(state, from), find(state, into))
    expect(problem(start, 'Zorbo bean', 'White zorbo bean')).toBeUndefined()
    expect(problem(start, 'Zorbo bean', 'Zorbo bean')).toBe('Choose two different items.')
    expect(problem(week([`1 ${'zorbo '.repeat(40)}`], ['1 onion']), `Z${'orbo z'.repeat(39)}orbo`, 'Onion')).toMatch(/too long/)
    const full = (length: number, text: string) => ({ ...start, household: { ...start.household, groceryNames: Array.from({ length }, (_, index) => ({ id: `n${index}`, name: `${text} ${index}`, as: text })) } })
    expect(problem(full(200, 'x'), 'Zorbo bean', 'White zorbo bean')).toMatch(/most names/)
    expect(problem(full(199, 'x'.repeat(150)), 'Zorbo bean', 'White zorbo bean')).toMatch(/no room/)
  })
})

describe('restrictions', () => {
  const butter = week(['2 tbsp butter'], ['2 tbsp zorbo spread'], ['1 apple'], ['1 cup zorbo fruit'])

  it('refuses to put together what differs in a way that matters, and allows the rest', () => {
    const state = restricted(butter, 'Dairy', 'Sesame')
    expect(combineProblem(state, find(state, 'Zorbo spread'), find(state, 'Butter'))).toBe('These may differ in a way that matters for Dairy. They stay separate.')
    expect(combineProblem(state, find(state, 'Zorbo fruit'), find(state, 'Apple'))).toBeUndefined()
    const other = restricted(butter, 'Sesame')
    expect(combineProblem(other, find(other, 'Zorbo spread'), find(other, 'Butter'))).toBeUndefined()
  })

  it('stops following a match once a restriction makes it matter', () => {
    const taught = combine(butter, 'Zorbo spread', 'Butter')
    expect(list(taught)[0]).toBe('Butter: 4 tbsp')
    expect(unusedNames(taught)).toEqual([])
    expect(unusedNames(restricted(taught, 'Dairy')).map(({ name }) => name)).toEqual(['zorbo spread'])
    expect(list(restricted(taught, 'Dairy')).slice(0, 2)).toEqual(['Butter: 2 tbsp', 'Zorbo spread: 2 tbsp'])
    // A restriction this app cannot read could be about anything.
    expect(list(restricted(taught, 'Whatever upsets Sam')).slice(0, 2)).toEqual(['Butter: 2 tbsp', 'Zorbo spread: 2 tbsp'])
  })

  it('asks about what it cannot tell, and follows the answer only for the restrictions it was about', () => {
    const state = restricted(butter, 'Sesame')
    const [spread, plain] = [find(state, 'Zorbo spread'), find(state, 'Butter')]
    expect(combineDoubts(state, spread, plain)).toEqual(['zorbo spread'])
    expect(list(combineItems(state, spread, plain, 'x'))).toHaveLength(4)
    const checked = combineItems(state, spread, plain, 'x', ['Sesame'])
    expect(checked.household.groceryNames).toEqual([{ id: 'x', name: 'zorbo spread', as: 'butter', checkedFor: ['Sesame'] }])
    expect(appStateV4Schema.safeParse(checked).success).toBe(true)
    expect(list(checked)[0]).toBe('Butter: 4 tbsp')
    const later = restricted(checked, 'Sesame', 'Peanut')
    expect(list(later)).toHaveLength(4)
    expect(unusedNames(later)).toHaveLength(1)
    const again = combineItems(later, find(later, 'Zorbo spread'), find(later, 'Butter'), 'y', ['Sesame', 'Peanut'])
    expect(again.household.groceryNames).toEqual([{ id: 'x', name: 'zorbo spread', as: 'butter', checkedFor: ['Sesame', 'Peanut'] }])
    expect(list(again)[0]).toBe('Butter: 4 tbsp')
    // Nothing is asked without a restriction, or about foods and names this knows.
    expect(combineDoubts(butter, spread, plain)).toEqual([])
    expect(combineDoubts(state, { product: 'yellow onion' }, { product: 'onion' })).toEqual([])
    expect(list(restricted(week(['4 scallions'], ['1 bunch green onions']), 'Sesame'))).toHaveLength(1)
    expect(combineDoubts(restricted(butter, 'Whatever upsets Sam'), { product: 'pear' }, { product: 'apple' })).toEqual(['pear'])
  })

  it('does not take a check of one pair for one of another', () => {
    let state = restricted(week(['1 zorbo'], ['1 blick'], ['1 apple'], ['1 pear']), 'Sesame')
    state = combineItems(state, find(state, 'Zorbo'), find(state, 'Apple'), 'x', ['Sesame'])
    expect(combineDoubts(state, find(state, 'Apple'), find(state, 'Pear'))).toEqual(['zorbo'])
    const unasked = combineItems(state, find(state, 'Apple'), find(state, 'Pear'), 'y')
    expect(unasked.household.groceryNames).toEqual([{ id: 'x', name: 'zorbo', as: 'pear' }, { id: 'y', name: 'apple', as: 'pear' }])
    expect(list(unasked)).toEqual(['Zorbo: 1', 'Blick: 1', 'Pear: 2'])
    expect(list(combineItems(state, find(state, 'Apple'), find(state, 'Pear'), 'y', ['Sesame']))).toEqual(['Pear: 3', 'Blick: 1'])
  })

  it.each([
    ['Soy', '1 lb Beyond crumbles', '1 lb Impossible crumbles'], ['Gluten', '1 cup einkorn', '1 cup kamut'], ['Gluten', '1 cup curry', '1 cup soup'],
  ])('with %s, asks before it takes %s for %s', (label, one, other) => {
    const state = restricted(week([one], [other]), label)
    const [from, into] = groups(state)
    expect(combineProblem(state, from, into)).toBeUndefined()
    expect(combineDoubts(state, from, into)).toHaveLength(1)
  })

  it.each([
    ['Low sodium', 'chicken broth', 'low sodium chicken broth'], ['Low sodium', 'salted butter', 'unsalted butter'], ['Sugar', 'applesauce', 'unsweetened applesauce'], ['Sulfites', 'apricots', 'dried apricots'], ['Histamine', 'salmon', 'smoked salmon'], ['Whole grains', 'pasta', 'whole grain pasta'],
    ['Egg', 'Just mayo', 'mayonnaise'], ['Egg', 'Just egg', 'eggs'],
  ])('with %s, asks whether %s is %s, and sets an earlier match aside until then', (label, one, other) => {
    const free = week([`1 cup ${one}`], [`1 cup ${other}`])
    const [from, into] = groups(free)
    expect(combineDoubts(free, from, into)).toEqual([])
    const taught = combineItems(free, from, into, 'x')
    expect(groups(taught)).toHaveLength(1)
    const state = restricted(taught, label)
    expect(groups(state)).toHaveLength(2)
    expect(unusedNames(state)).toHaveLength(1)
    const [again, target] = groups(state)
    expect(combineProblem(state, again, target)).toBeUndefined()
    expect(combineDoubts(state, again, target)).toHaveLength(1)
    expect(groups(combineItems(state, again, target, 'x', [label]))).toHaveLength(1)
  })

  it('does not ask about names and preparations that it puts together by itself', () => {
    for (const label of ['Low sodium', 'Sesame']) {
      const state = restricted(butter, label)
      for (const [one, other] of [['yellow onion', 'onion'], ['scallion', 'green onion'], ['mayo', 'mayonnaise'], ['onions', 'onion']]) expect(combineDoubts(state, { product: one }, { product: other })).toEqual([])
    }
  })

  it('asks whether raw milk is milk where it cannot tell what a restriction is about', () => {
    const state = restricted(week(['1 cup raw milk'], ['1 cup milk']), 'Pregnancy')
    const [from, into] = groups(state)
    expect(combineDoubts(state, from, into)).toHaveLength(1)
  })

  it('hears a brand in capitals on the list too', () => {
    expect(groups(week(['1 cup chocolate chips'], ['1 cup chocolate chips (I use Simply Organic)']))).toHaveLength(2)
  })

  it('keeps a brand in a note, and a claim, apart from the plain food', () => {
    expect(groups(restricted(week(['1 cup chocolate chips'], ['1 cup chocolate chips (such as Enjoy Life)'], ['1 cup chocolate chips (I use Acme)']), 'Dairy'))).toHaveLength(3)
    expect(groups(week(['2 cups flour'], ['1 cup flour for celiacs'], ['1 cup gluten-less flour']))).toHaveLength(3)
  })

  it.each([
    ['Dairy', '1 cup zorbo milk', '1 cup vegan zorbo milk'], ['Dairy', '1 cup broth', '1 cup water'], ['Gluten', '1 lb pasta', '1 lb gluten-free pasta'], ['Mushroom', '1 cup mushrooms', '1 cup zorbo'], ['Mushroom', '1 cup tomato sauce', '1 cup zorbo'], ['Peanut', '1 cup almonds', '1 cup sunflower seeds'], ['Sesame', '1 package tater tots', '2 potatoes'],
  ])('with %s, does not take %s for %s', (label, one, other) => {
    const state = restricted(week([one], [other]), label)
    const [from, into] = groups(state)
    expect(combineProblem(state, from, into)).toMatch(/matters for/)
  })

  it('keeps lines apart where only a note names what is avoided', () => {
    const lines = week(['1 lb chicken breast'], ['2 chicken breasts (for the butter sauce)'])
    expect(groups(lines)).toHaveLength(1)
    expect(groups(restricted(lines, 'Dairy'))).toHaveLength(2)
  })
})

describe('swaps', () => {
  const today = '2026-08-17'
  const mayo = { id: 'mayo', from: 'mayo, mayonnaise', use: 'Acme Sandwich Spread', avoid: 'Golden Oven' }

  it('lists all that one swap replaces as what the household uses', () => {
    const state = saveSwap(week(['2 tbsp mayo'], ['1/4 cup mayonnaise'], ['1/2 cup mayonnaise, chilled'], ['1 cup mayo and mustard'], ['1 tbsp Acme sandwich spread']), mayo, today)
    expect(groups(state).map(({ title, amount, avoid, rows, names, swapped }) => [title, amount, avoid, rows.length, names.length, swapped])).toEqual([
      ['Acme Sandwich Spread', '3 tbsp + 3/4 cup', ['Golden Oven'], 4, 0, true], ['1 cup Acme Sandwich Spread and mustard', '', ['Golden Oven'], 1, 0, true],
    ])
  })

  it('never puts what is swapped with what is not, or a brand to avoid with none', () => {
    const swapped = swapInRecipe(saveSwap(week(['2 tbsp mayo'], ['1 cup mayonnaise']), { ...mayo, use: 'hummus', avoid: undefined }, today), 'r1', '1 cup mayonnaise', { use: '1 cup hummus' })
    if (typeof swapped === 'string') throw new Error(swapped)
    expect(list(swapped)).toEqual(['Hummus: 2 tbsp', 'Hummus: 1 cup'])
    const own = swapInRecipe(week(['1 cup rice'], ['2 cups white rice']), 'r1', '2 cups white rice', { use: '2 cups rice, rinsed', avoid: 'Acme' })
    if (typeof own === 'string') throw new Error(own)
    expect(groups(own).map(({ title, avoid }) => [title, avoid])).toEqual([['Rice', []], ['Rice, rinsed', ['Acme']]])
    for (const state of [swapped, own]) expect(combineProblem(state, groups(state)[0], groups(state)[1])).toMatch(/Our swaps/)
  })

  it('takes a recipe’s own version as exactly what it says, brand to avoid or not', () => {
    const own = (state: AppStateV4, recipe: string, line: string, use: string) => { const next = swapInRecipe(state, recipe, line, { use }); if (typeof next === 'string') throw new Error(next); return next }
    let state = week(['1 cup milk'], ['1 cup oat milk'], ['1 cup milk'], ['1 cup almond milk'])
    state.household.groceryNames = [{ id: 'x', name: 'almond milk', as: 'oat milk' }]
    state = own(own(state, 'r0', '1 cup milk', '1 cup almond milk (Acme)'), 'r2', '1 cup milk', '2 cups almond milk (Acme)')
    expect(list(state)).toEqual(['Almond milk (acme): 3 cups', 'Oat milk: 2 cups'])
    expect(combineProblem(state, groups(state)[0], groups(state)[1])).toMatch(/Our swaps/)
    // The same line in a recipe that never changed it is still what someone chose by name.
    expect(groups(own(week(['1 cup rice'], ['1 cup barley']), 'r1', '1 cup barley', '1 cup rice'))).toMatchObject([{ swapped: true }])
  })

  it('tells products apart by all that their names say', () => {
    let state = week(['1 cup yogurt'], ['1 cup cottage cheese'], ['2 cups  yogurt'])
    for (const [from, use] of [['yogurt', 'Acme 0%'], ['cottage cheese', 'Acme 5%']]) state = saveSwap(state, { id: from, from, use }, today)
    expect(list(state)).toEqual(['Acme 0%: 3 cups', 'Acme 5%: 1 cup'])
  })
})
