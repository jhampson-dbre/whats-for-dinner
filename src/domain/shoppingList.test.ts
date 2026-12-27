import { describe, expect, it } from 'vitest'
import type { AppStateV4 } from '../state/schema'
import { createEmptyAppState, importAppState } from '../state/storage'
import { confirmTrip, dinnersMissingIngredients, setAvailability, setPerishable, shoppingHistory, shoppingList, stillUnavailable, waitsOnIngredient } from './shoppingList'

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
    expect(waitsOnIngredient(state.plans[0], state.plans[0].slots[0], state.recipes[0])).toBe(true)
    state = setAvailability(state, 'plan', item.id, 'skipped')
    expect(stillUnavailable(state, 'plan')).toEqual([])
    expect(waitsOnIngredient(state.plans[0], state.plans[0].slots[0], state.recipes[0])).toBe(false)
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
})
