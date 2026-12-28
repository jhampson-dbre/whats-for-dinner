import { describe, expect, it } from 'vitest'
import type { AppStateV4 } from '../state/schema'
import { createEmptyAppState, importAppState } from '../state/storage'
import { confirmTrip, dinnersMissingIngredients, setAvailability, setEachAvailability, setPerishable, shoppingHistory, shoppingList, stillUnavailable, waitsOnIngredient, wastesFreshFood } from './shoppingList'

/** Monday and Wednesday both need tomatoes; Tuesday has no ingredient list. */
function week(): AppStateV4 {
  const state = createEmptyAppState()
  state.meals.push({ id: 'pasta', name: 'Pasta', active: true }, { id: 'soup', name: 'Soup', active: true }, { id: 'mystery', name: 'Mystery', active: true })
  state.recipes.push({ id: 'pasta-r', title: 'Pasta', mealId: 'pasta', ingredients: ['1 cup tomatoes', 'salt'] }, { id: 'soup-r', title: 'Soup', mealId: 'soup', ingredients: ['2 cups tomatoes'] })
  state.plans.push({ id: 'plan', confirmed: true, slots: [
    { id: 'mon', date: '2026-08-17', mealId: 'pasta', recipeId: 'pasta-r' }, { id: 'tue', date: '2026-08-18', mealId: 'mystery' }, { id: 'wed', date: '2026-08-19', mealId: 'soup', recipeId: 'soup-r' },
  ] })
  return state
}
const row = (state: AppStateV4, label: string) => shoppingList(state, 'plan').rows.find((item) => item.label === label)!
const mark = (state: AppStateV4, label: string, availability: 'available' | 'unavailable' | 'skipped') => setAvailability(state, 'plan', row(state, label).id, availability)
const change = (state: AppStateV4, slotId: string, next: object): AppStateV4 => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === slotId ? { ...slot, ...next } : slot) })) })
const valid = (state: AppStateV4) => expect(importAppState(JSON.stringify(state))).toEqual(JSON.parse(JSON.stringify(state)))

describe('several rows that are one thing to buy', () => {
  it('undoes a mark without unchecking what was bought for a dinner that moved', () => {
    let state = createEmptyAppState()
    state.meals = [{ id: 'm0', name: 'Stew', active: true }, { id: 'm1', name: 'Curry', active: true }]
    state.recipes = [{ id: 'r0', mealId: 'm0', title: 'Stew', ingredients: ['2 onions', '2 onions'] }, { id: 'r1', mealId: 'm1', title: 'Curry', ingredients: ['1 cup chopped onion'] }]
    state.plans = [{ id: 'plan', confirmed: true, slots: [0, 0, 1].map((meal, index) => ({ id: `s${index}`, date: `2026-08-1${index}`, mealId: `m${meal}`, recipeId: `r${meal}` })) }]
    const rows = () => shoppingList(state, 'plan').rows
    const standing = () => rows().map(({ id, status }) => [id, status])
    const each = (ids: string[], how: 'available' | 'unavailable' | 'skipped') => { state = setEachAvailability(state, 'plan', ids, how) }
    each(['s0:0', 's1:0', 's2:0'], 'available')
    each(['s0:0'], 'skipped')
    const [first, , last] = state.plans[0].slots
    state = change(change(state, 's0', { mealId: last.mealId, recipeId: last.recipeId }), 's2', { mealId: first.mealId, recipeId: first.recipeId })
    const before = standing()
    each(rows().filter((item) => item.status !== 'checked').map((item) => item.id), 'unavailable')
    each(rows().filter((item) => /unavailable/.test(item.status)).map((item) => item.id), 'skipped')
    expect(standing()).toEqual(before)
    valid(state)
  })
})

describe('shopping list', () => {
  it('adds matching amounts together, checks them as one row, and stays open after each confirmation', () => {
    let state = week()
    expect(shoppingList(state, 'plan').rows.map(({ label, status }) => [label, status])).toEqual([['3 cups tomatoes', 'open'], ['salt', 'open']])

    state = mark(state, '3 cups tomatoes', 'available')
    expect(row(state, '3 cups tomatoes').status).toBe('checked')
    state = confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
    state = mark(state, 'salt', 'available')
    state = confirmTrip(state, 'plan', '2026-08-18T10:00:00.000Z')
    valid(state)
    expect(shoppingHistory(state, 'plan').map((trip) => [trip.confirmedAt, trip.incompleteMeals, trip.rows.map(({ label, status }) => [label, status])])).toEqual([
      ['2026-08-16T10:00:00.000Z', ['Mystery'], [['3 cups tomatoes', 'checked'], ['salt', 'open']]],
      ['2026-08-18T10:00:00.000Z', ['Mystery'], [['3 cups tomatoes', 'checked'], ['salt', 'checked']]],
    ])
  })

  it('keeps what was bought when a changed week needs more, and marks only the rest unavailable', () => {
    let state = change(week(), 'wed', { mealId: undefined, recipeId: undefined })
    state = mark(state, '1 cup tomatoes', 'available')
    state = change(state, 'wed', { mealId: 'soup', recipeId: 'soup-r' })
    expect(row(state, '3 cups tomatoes')).toMatchObject({ status: 'partly-checked', lines: [{ slotId: 'mon', checked: true }, { slotId: 'wed', checked: false }] })

    state = mark(state, '3 cups tomatoes', 'unavailable')
    valid(state)
    expect(row(state, '3 cups tomatoes').status).toBe('rest-unavailable')
    expect(dinnersMissingIngredients(state, 'plan')).toEqual([{ slotId: 'wed', ingredients: ['2 cups tomatoes'] }])

    state = mark(state, '3 cups tomatoes', 'skipped')
    expect(row(state, '3 cups tomatoes').status).toBe('partly-checked')
    expect(dinnersMissingIngredients(state, 'plan')).toEqual([])
  })

  it('remembers an unavailable ingredient after its dinner changed, until it is available again', () => {
    let state = mark(week(), 'salt', 'unavailable')
    state = change(state, 'mon', { mealId: undefined, recipeId: undefined })
    const [item] = stillUnavailable(state, 'plan')
    expect(item.label).toBe('salt')
    expect(waitsOnIngredient(state, state.plans[0], state.plans[0].slots[0], state.recipes[0])).toBe(true)
    state = setAvailability(state, 'plan', item.id, 'skipped')
    expect(stillUnavailable(state, 'plan')).toEqual([])
    expect(waitsOnIngredient(state, state.plans[0], state.plans[0].slots[0], state.recipes[0])).toBe(false)
  })

  it('asks again when the recipe now needs a different amount than the one bought', () => {
    let state = mark(change(week(), 'wed', { mealId: undefined, recipeId: undefined }), '1 cup tomatoes', 'available')
    state = { ...state, recipes: state.recipes.map((recipe) => recipe.id === 'pasta-r' ? { ...recipe, leftoverQuantityMultiplier: 2 as const } : recipe) }
    expect(row(state, '2 cups tomatoes').status).toBe('open')
    state = mark(state, '2 cups tomatoes', 'available')
    valid(state)
    expect(row(state, '2 cups tomatoes').status).toBe('checked')
  })

  it('stores which bought items spoil', () => {
    let state = mark(week(), 'salt', 'available')
    state = setPerishable(state, 'plan', row(state, 'salt').id, true)
    expect(row(state, 'salt').perishable).toBe(true)
    expect(state.plans[0].shopping!.items).toEqual([expect.objectContaining({ label: 'salt', perishable: true, availability: 'available' })])
  })

  it('keeps a confirmation made before trips existed as the first trip once its list changes', () => {
    let state = week()
    state.plans[0].shopping = { confirmedAt: '2026-08-15T10:00:00.000Z', partial: true, skippedIncompleteMealIds: ['mystery'], items: [
      { label: '3 cups tomatoes', sourceLines: ['1 cup tomatoes', '2 cups tomatoes'], sourceSlotIds: ['mon', 'wed'], mealIds: ['pasta', 'soup'], perishable: true, availability: 'available' },
      { label: 'salt', sourceLines: ['salt'], mealIds: ['pasta'], perishable: false, availability: 'unavailable' },
    ] }
    const before = shoppingHistory(state, 'plan')
    expect(before).toMatchObject([{ confirmedAt: '2026-08-15T10:00:00.000Z', incompleteMeals: ['Mystery'], rows: [{ label: '3 cups tomatoes', status: 'checked' }, { label: 'salt', status: 'unavailable' }] }])
    expect(shoppingList(state, 'plan').rows.map((item) => item.status)).toEqual(['checked', 'unavailable'])

    state = mark(state, '3 cups tomatoes', 'skipped')
    valid(state)
    expect(row(state, '3 cups tomatoes').status).toBe('open')
    expect(shoppingHistory(state, 'plan').map(({ confirmedAt, rows }) => [confirmedAt, rows.map((item) => item.status)])).toEqual([['2026-08-15T10:00:00.000Z', ['checked', 'unavailable']]])
    expect(shoppingHistory(confirmTrip(state, 'plan', '2026-08-18T10:00:00.000Z'), 'plan')).toHaveLength(2)
  })

  it('says when the list has changed since the last confirmation', () => {
    let state = week()
    expect(shoppingList(state, 'plan').changedSinceTrip).toBe(false)
    state = confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
    expect(shoppingList(state, 'plan').changedSinceTrip).toBe(false)
    expect(shoppingList(mark(state, 'salt', 'available'), 'plan').changedSinceTrip).toBe(true)
    expect(shoppingList(change(state, 'mon', { mealId: undefined, recipeId: undefined }), 'plan').changedSinceTrip).toBe(true)
  })

  const swapped = (state: AppStateV4) => change(change(state, 'mon', { mealId: 'soup', recipeId: 'soup-r' }), 'wed', { mealId: 'pasta', recipeId: 'pasta-r' })

  it('keeps every mark when two dinners swap dates, so nothing is bought twice', () => {
    let state = mark(mark(week(), '3 cups tomatoes', 'available'), 'salt', 'unavailable')
    state = setPerishable(state, 'plan', row(state, '3 cups tomatoes').id, true)
    const before = confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
    state = swapped(before)
    expect(row(state, '3 cups tomatoes')).toMatchObject({ status: 'checked', perishable: true })
    expect(row(state, 'salt').status).toBe('unavailable')
    expect(dinnersMissingIngredients(state, 'plan')).toEqual([{ slotId: 'wed', ingredients: ['salt'] }])
    expect(shoppingList(state, 'plan').changedSinceTrip).toBe(false)
    const risks = before.plans[0].shopping!.items.flatMap((item) => item.perishable ? item.sourceLines.map((sourceLine) => ({ itemId: item.id, sourceLine })) : [])
    expect(risks).toHaveLength(2)
    expect(wastesFreshFood(before, state, risks)).toBe(false)
    expect(wastesFreshFood(state, change(state, 'mon', { mealId: undefined, recipeId: undefined }), [])).toBe(true)

    state = mark(state, '3 cups tomatoes', 'skipped')
    expect(row(state, '3 cups tomatoes').status).toBe('open')
    valid(state)
  })

  it('uses food bought once for only one of two dinners that now need it', () => {
    let state = mark(week(), 'salt', 'available')
    state = change(change(change(state, 'mon', { mealId: undefined, recipeId: undefined }), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' }), 'wed', { mealId: 'pasta', recipeId: 'pasta-r' })
    expect(shoppingList(state, 'plan').rows.filter((item) => item.label === 'salt').map((item) => item.status)).toEqual(['checked', 'open'])
  })

  it('unchecks only the row that was pressed when the same ingredient is on two rows', () => {
    let state = week()
    state.recipes[1].ingredients = ['salt']
    const rows = () => shoppingList(state, 'plan').rows.filter((item) => item.label === 'salt')
    state = setAvailability(state, 'plan', rows()[0].id, 'available')
    state = setAvailability(state, 'plan', rows()[1].id, 'unavailable')
    state = setAvailability(state, 'plan', rows()[0].id, 'skipped')
    expect(rows()[1].status).toBe('unavailable')
    expect(shoppingList(state, 'plan').rows[1].lines[0].checked).toBe(false)
  })

  it('opens what grew in a combined item from before trips existed', () => {
    const state = week()
    state.plans[0].shopping = { confirmedAt: '2026-08-16T10:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'old', label: '3 cups tomatoes', sourceLines: ['1 cup tomatoes', '2 cups tomatoes'], sourceSlotIds: ['mon', 'wed'], mealIds: ['pasta', 'soup'], perishable: false, availability: 'available' }] }
    expect(row(state, '3 cups tomatoes').status).toBe('checked')
    state.recipes[1].leftoverQuantityMultiplier = 2
    expect(row(state, '5 cups tomatoes').status).toBe('partly-checked')
  })

  it('agrees with the list about a larger amount that is not available', () => {
    let state = mark(week(), '3 cups tomatoes', 'available')
    state = { ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-r' ? { ...recipe, leftoverQuantityMultiplier: 2 as const } : recipe) }
    state = mark(state, '5 cups tomatoes', 'unavailable')
    expect(dinnersMissingIngredients(state, 'plan').map((item) => item.slotId)).toEqual(['wed'])
    expect(waitsOnIngredient(state, state.plans[0], state.plans[0].slots[2], state.recipes[1])).toBe(true)
  })

  const combined = (state: AppStateV4, label: string, sourceLines: string[], sourceSlotIds: string[], mealIds: string[]) => {
    state.plans[0].shopping = { confirmedAt: '2026-08-16T10:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'old', label, sourceLines, sourceSlotIds, mealIds, perishable: true, availability: 'available' }] }
    return state
  }
  const takeout = { mealId: undefined, recipeId: undefined }

  it('warns when one of two dinners sharing fresh food no longer uses its part', () => {
    const state = combined(change(week(), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' }), '2 cups tomatoes', ['1 cup tomatoes', '1 cup tomatoes'], ['mon', 'tue'], ['pasta'])
    expect(wastesFreshFood(state, change(state, 'mon', takeout), [{ itemId: 'old', sourceSlotId: 'mon', sourceLine: '1 cup tomatoes' }])).toBe(true)
  })

  it('uses the food that was bought before an item that was not', () => {
    let state = change(week(), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' })
    const salt = () => shoppingList(state, 'plan').rows.filter((item) => item.lines.some((line) => line.label === 'salt'))
    state = setAvailability(state, 'plan', salt()[0].id, 'available')
    state = confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
    state = change(swapped(state), 'tue', takeout)
    expect(salt().map((item) => item.status)).toEqual(['checked'])
  })

  it('opens a combined item that is too small for the one dinner left on it', () => {
    let state = combined(week(), '3 cups tomatoes', ['1 cup tomatoes', '2 cups tomatoes'], ['mon', 'wed'], ['pasta', 'soup'])
    state = change(state, 'mon', takeout)
    state.recipes[1].leftoverQuantityMultiplier = 2
    expect(row(state, '4 cups tomatoes').status).toBe('open')
  })

  it('does not warn again about fresh food that was already given up', () => {
    let state = mark(week(), '3 cups tomatoes', 'available')
    state = setPerishable(state, 'plan', row(state, '3 cups tomatoes').id, true)
    const monday = state.plans[0].shopping!.items.find((item) => item.sourceSlotIds?.includes('mon') && item.perishable)!
    state = change(swapped(state), 'wed', takeout)
    expect(wastesFreshFood(state, change(state, 'mon', { mealId: 'soup', recipeId: 'soup-r', cookingStartedAt: undefined }), [{ itemId: monday.id, sourceSlotId: 'mon', sourceLine: '1 cup tomatoes' }])).toBe(false)
  })

  it('unchecks in one press when a spare purchase could take over, and leaves other rows alone', () => {
    let state = change(week(), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' })
    const salt = () => shoppingList(state, 'plan').rows.filter((item) => item.label === 'salt')
    for (const { id } of salt()) state = setAvailability(state, 'plan', id, 'available')
    state = change(change(change(state, 'mon', takeout), 'tue', takeout), 'wed', { mealId: 'pasta', recipeId: 'pasta-r' })
    expect(salt().map((item) => item.status)).toEqual(['checked'])
    state = setAvailability(state, 'plan', salt()[0].id, 'skipped')
    expect(salt().map((item) => item.status)).toEqual(['open'])
    valid(state)
    state = setAvailability(state, 'plan', salt()[0].id, 'available')
    expect(salt().map((item) => item.status)).toEqual(['checked'])
  })

  it('unchecks only the pressed row when both rows use food bought for other dates', () => {
    let state = change(week(), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' })
    state.plans[0].slots.push({ id: 'thu', date: '2026-08-20' })
    const salt = () => shoppingList(state, 'plan').rows.filter((item) => item.label === 'salt')
    for (const { id } of salt()) state = setAvailability(state, 'plan', id, 'available')
    for (const [slotId, next] of [['mon', takeout], ['tue', takeout], ['wed', { mealId: 'pasta', recipeId: 'pasta-r' }], ['thu', { mealId: 'pasta', recipeId: 'pasta-r' }]] as const) state = change(state, slotId, next)
    expect(salt().map((item) => item.status)).toEqual(['checked', 'checked'])
    state = setAvailability(state, 'plan', salt()[0].id, 'skipped')
    expect(salt().map((item) => item.status)).toEqual(['open', 'checked'])
  })

  it('warns about fresh food bought before a batch grew only when its dinner is dropped', () => {
    let state = mark(week(), '3 cups tomatoes', 'available')
    state = setPerishable(state, 'plan', row(state, '3 cups tomatoes').id, true)
    state = { ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-r' ? { ...recipe, leftoverQuantityMultiplier: 2 as const } : recipe) }
    const risks = (...slotIds: string[]) => state.plans[0].shopping!.items.filter((item) => item.perishable && item.sourceSlotIds?.some((id) => slotIds.includes(id))).map((item) => ({ itemId: item.id, sourceSlotId: item.sourceSlotIds![0], sourceLine: item.sourceLines[0] }))
    const moved = swapped(state)
    expect(row(moved, '5 cups tomatoes').status).toBe('partly-checked')
    expect(wastesFreshFood(state, moved, risks('mon', 'wed'))).toBe(false)
    expect(wastesFreshFood(moved, change(moved, 'mon', takeout), risks('mon'))).toBe(true)
    expect(wastesFreshFood(state, change(state, 'wed', takeout), risks('wed'))).toBe(true)
  })

  it.each(['skipped', 'unavailable'] as const)('warns when bought fresh food is dropped while the same meal on another night is %s', (availability) => {
    let state = change(week(), 'tue', { mealId: 'pasta', recipeId: 'pasta-r' })
    const salt = () => shoppingList(state, 'plan').rows.filter((item) => item.label === 'salt')
    state = setAvailability(state, 'plan', salt()[0].id, 'available')
    state = setPerishable(state, 'plan', salt()[0].id, true)
    state = setAvailability(state, 'plan', salt()[1].id, availability)
    state = confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')
    const { id } = state.plans[0].shopping!.items.find((item) => item.perishable)!
    expect(wastesFreshFood(state, change(state, 'mon', takeout), [{ itemId: id, sourceSlotId: 'mon', sourceLine: 'salt' }])).toBe(true)
  })

  it('follows both purchases when the larger amount was bought too', () => {
    let state = mark(week(), '3 cups tomatoes', 'available')
    state = setPerishable(state, 'plan', row(state, '3 cups tomatoes').id, true)
    state = { ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-r' ? { ...recipe, leftoverQuantityMultiplier: 2 as const } : recipe) }
    state = mark(state, '5 cups tomatoes', 'available')
    const risks = state.plans[0].shopping!.items.filter((item) => item.perishable).map((item) => ({ itemId: item.id, sourceSlotId: item.sourceSlotIds![0], sourceLine: item.sourceLines[0] }))
    const moved = swapped(state)
    expect(wastesFreshFood(state, moved, risks)).toBe(false)
    expect(wastesFreshFood(moved, change(moved, 'mon', takeout), [])).toBe(true)
  })
})
