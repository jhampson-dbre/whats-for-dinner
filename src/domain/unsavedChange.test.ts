import { describe, expect, it } from 'vitest'
import type { AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { changeRows } from '../views/changeRows'
import { setAvailability, shoppingList } from './shoppingList'
import { reapplyChange } from './unsavedChange'

type Change = (state: AppStateV4) => void
type Slot = AppStateV4['plans'][number]['slots'][number]

function household(): AppStateV4 {
  const state = createEmptyAppState()
  state.household.diners.push({ id: 'ava', name: 'Ava', active: true }, { id: 'ben', name: 'Ben', active: true })
  for (const id of ['tacos', 'pasta', 'soup']) {
    state.meals.push({ id, name: id, active: true, recipeIds: [`${id}-r`] })
    state.recipes.push({ id: `${id}-r`, title: id, mealId: id, prepMinutes: 20, ingredients: [`1 cup ${id} base`] })
  }
  state.plans.push({ id: 'plan', confirmed: true, slots: [
    { id: 'mon', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-r' },
    { id: 'tue', date: '2026-08-18', mealId: 'pasta', recipeId: 'pasta-r' },
  ] })
  return state
}
/** What two people did to the same version, at the same time. */
function both(mine: Change, theirs: Change, start: Change = () => {}) {
  const base = household()
  start(base)
  const [draft, current] = [structuredClone(base), structuredClone(base)]
  mine(draft); theirs(current)
  return { base, draft, current, result: reapplyChange(base, draft, current, '2026-08-17') }
}
const saved = (...changes: Parameters<typeof both>) => {
  const { result } = both(...changes)
  if (result.kind !== 'ready') throw new Error(result.reason)
  return result
}
const reason = (...changes: Parameters<typeof both>) => {
  const { result } = both(...changes)
  return result.kind === 'redo' ? result.reason : 'saved'
}
const slot = (id: string, change: Partial<Slot>): Change => (state) => { Object.assign(state.plans[0].slots.find((item) => item.id === id)!, change) }
const meal = (id: string, change: object): Change => (state) => { Object.assign(state.meals.find((item) => item.id === id)!, change) }
const recipe = (id: string, change: object): Change => (state) => { Object.assign(state.recipes.find((item) => item.id === id)!, change) }
const restrict = (id: string, label = id, dinerId?: string): Change => (state) => { state.household.hardRestrictions.push({ id, label, ...(dinerId && { dinerId }) }) }
const all = (...changes: Change[]): Change => (state) => changes.forEach((change) => change(state))
const approved: Change = (state) => { state.meals.forEach((item) => { item.safetyReview = 'approved' }) }
const noChange: Change = () => {}

describe('putting an unsaved change onto the household’s version', () => {
  it('keeps both changes when they are to different things', () => {
    const { next } = saved(all(recipe('tacos-r', { prepMinutes: 10 }), slot('mon', { mealId: 'soup', recipeId: 'soup-r' })), all(recipe('tacos-r', { title: 'Fish tacos' }), slot('tue', { mealId: 'soup', recipeId: 'soup-r' })))
    expect(next.recipes[0]).toMatchObject({ title: 'Fish tacos', prepMinutes: 10 })
    expect(next.plans[0].slots.map((item) => item.mealId)).toEqual(['soup', 'soup'])
  })

  it('uses this person’s value where both changed the same field', () => {
    expect(saved(meal('tacos', { name: 'Bean tacos' }), meal('tacos', { name: 'Fish tacos' })).next.meals[0].name).toBe('Bean tacos')
    expect(saved(slot('mon', { mealId: 'soup', recipeId: 'soup-r' }), slot('mon', { mealId: 'pasta', recipeId: 'pasta-r' })).next.plans[0].slots[0]).toMatchObject({ mealId: 'soup', recipeId: 'soup-r' })
  })

  it('leaves a cleared value cleared', () => {
    expect(saved(recipe('tacos-r', { prepMinutes: undefined }), meal('soup', { name: 'Lentil soup' })).next.recipes[0]).not.toHaveProperty('prepMinutes')
  })

  it('does not choose a dinner again once it was cooked, and the other way around', () => {
    const cooking = slot('mon', { cookingStartedAt: '2026-08-17T17:00:00.000Z' })
    const change = slot('mon', { mealId: 'soup', recipeId: 'soup-r' })
    expect(reason(change, cooking)).toMatch(/changed or recorded in the meantime/)
    expect(reason(cooking, change)).toMatch(/changed or recorded in the meantime/)
  })

  it('never carries a compatibility check over to something it did not cover', () => {
    const start = all(restrict('nuts'), approved)
    // Someone else adds a restriction while an unrelated edit waits.
    const added = saved(meal('tacos', { name: 'Bean tacos' }), all(restrict('milk'), (state) => { state.meals.forEach((item) => { item.safetyReview = 'unknown' }) }), start)
    expect(added.next.meals.map((item) => item.safetyReview)).toEqual(['unknown', 'unknown', 'unknown'])
    // This person's restriction reaches a meal that someone else checked without it.
    const mine = saved(all(restrict('milk'), (state) => { state.meals.forEach((item) => { item.safetyReview = 'unknown' }) }), all(recipe('soup-r', { title: 'Lentil soup' })), start)
    expect(mine.next.meals.every((item) => item.safetyReview === 'unknown')).toBe(true)
    // A check made against the old ingredients is not saved over the new ones.
    expect(reason(meal('tacos', { safetyReview: 'approved' }), recipe('tacos-r', { ingredients: ['1 cup peanuts'] }), restrict('nuts'))).toMatch(/Check the meal again/)
    expect(reason(meal('tacos', { safetyReview: 'approved' }), meal('tacos', { safetyReview: 'rejected' }), restrict('nuts'))).toMatch(/Check the meal again/)
    expect(reason(meal('tacos', { safetyReview: 'approved' }), restrict('milk'), restrict('nuts'))).toMatch(/Check the meal again/)
  })

  it('stops a restriction that would apply to nobody', () => {
    const gone: Change = (state) => { state.household.diners[1].active = false }
    expect(reason(restrict('milk', 'Milk', 'ben'), gone)).toMatch(/no longer at the table/)
    expect(reason((state) => { state.household.diners[0].active = false }, gone)).toMatch(/nobody at the table/)
  })

  it('puts two people’s swaps together, and asks again where one swap or one check is in doubt', () => {
    const cream = { id: 'cream', from: 'base', use: 'oat base' }
    const start: Change = (state) => { state.household.swaps = [{ ...cream }] }
    const add = (id: string): Change => (state) => { state.household.swaps = [...state.household.swaps ?? [], { id, from: id, use: `our ${id}` }] }
    expect(saved(add('milk'), add('flour')).next.household.swaps?.map((swap) => swap.id).sort()).toEqual(['flour', 'milk'])
    expect(saved((state) => { state.meals[0].name = 'New' }, () => {}).next.household).not.toHaveProperty('swaps')
    const edit = (use: string): Change => (state) => { state.household.swaps![0].use = use }
    expect(reason(edit('soy base'), edit('rice base'), start)).toMatch(/before you change it/)
    expect(reason((state) => { delete state.household.swaps }, edit('rice base'), start)).toMatch(/before you remove it/)
    // A confirmation does not cover what someone else has swapped since.
    const approve: Change = (state) => { state.meals[0].safetyReview = 'approved' }
    expect(reason(approve, (state) => { state.household.hardRestrictions = [{ id: 'd', label: 'Dairy' }]; start(state) }, (state) => { state.household.hardRestrictions = [{ id: 'd', label: 'Dairy' }] })).toMatch(/Check the meal again/)
    const withCheck: Change = (state) => { state.household.hardRestrictions = [{ id: 'd', label: 'Dairy' }]; state.household.swaps = [{ ...cream, checkedFor: ['Dairy'] }] }
    expect(reason(approve, (state) => { delete state.household.swaps![0].checkedFor }, withCheck)).toMatch(/Check the meal again/)
    expect(reason(add('milk'), (state) => { state.household.swaps = [{ id: 'other', from: 'cream, milk', use: 'soy milk' }] })).toMatch(/are both for/)
    // Shopping while someone else adds a swap: what was bought is not taken for the new product, whoever saved first.
    const buy: Change = (state) => { state.plans = setAvailability(state, 'plan', shoppingList(state, 'plan').rows[0].id, 'available').plans }
    for (const result of [saved(buy, start), saved(start, buy)]) expect(shoppingList(result.next, 'plan').rows[0].status).toBe('open')
    const rename: Change = (state) => { state.meals[2].name = 'New soup' }
    const swapThenBuy: Change = (state) => { start(state); buy(state) }
    for (const result of [saved(swapThenBuy, rename), saved(rename, swapThenBuy)]) expect(shoppingList(result.next, 'plan').rows[0].status).toBe('checked')
    expect(shoppingList(saved(buy, add('flour')).next, 'plan').rows[0].status).toBe('checked')
    const { base, draft, current } = both(add('milk'), () => {})
    expect(changeRows(base, draft, current)).toContainEqual(expect.objectContaining({ field: 'Always swap', mine: 'our milk, for milk' }))
  })

  it('puts two people’s shopping list names together, and asks again where they disagree', () => {
    const teach = (id: string, name: string, as: string): Change => (state) => { state.household.groceryNames = [...state.household.groceryNames ?? [], { id, name, as }] }
    const names = (result: ReturnType<typeof saved>) => result.next.household.groceryNames?.map(({ name, as }) => `${name} > ${as}`).sort()
    const start = teach('a', 'zorbo', 'bean')
    const edit = (as: string): Change => (state) => { state.household.groceryNames![0].as = as }
    const remove: Change = (state) => { delete state.household.groceryNames }
    expect(names(saved(teach('b', 'leek', 'onion'), teach('c', 'yam', 'potato'), start))).toEqual(['leek > onion', 'yam > potato', 'zorbo > bean'])
    // An unrelated change keeps what someone else taught, and nothing is saved where there is none.
    expect(names(saved(meal('tacos', { name: 'New' }), start))).toEqual(['zorbo > bean'])
    expect(saved(meal('tacos', { name: 'New' }), noChange).next.household).not.toHaveProperty('groceryNames')
    expect(saved(remove, noChange, start).next.household).not.toHaveProperty('groceryNames')
    expect(names(saved(start, teach('b', 'zorbo', 'bean')))).toEqual(['zorbo > bean'])
    expect(reason(start, teach('b', 'zorbo', 'lentil'))).toMatch(/How zorbo is listed was changed/)
    // Bean became lentil, so what is listed as bean would be left behind.
    expect(reason(start, teach('b', 'bean', 'lentil'))).toMatch(/How bean is listed was changed/)
    expect(reason(edit('pea'), edit('lentil'), start)).toMatch(/How zorbo is listed was changed/)
    expect(reason(remove, edit('lentil'), start)).toMatch(/How zorbo is listed was changed/)
    expect(reason(edit('pea'), remove, start)).toMatch(/was removed in the meantime/)
    expect(saved(edit('pea'), edit('pea'), start).replaces).toBe(false)
    const { base, draft, current } = both((state) => { start(state); state.household.groceryNames![0].checkedFor = ['Dairy'] }, teach('b', 'leek', 'leek'))
    expect(changeRows(base, draft, current)).toEqual([expect.objectContaining({ field: 'Shopping list name', mine: 'zorbo is listed as bean. Checked for Dairy' }), expect.objectContaining({ household: 'leek is listed on its own' })])
  })

  it('does not put two edits of one restriction together', () => {
    const start = restrict('nuts', 'Nuts')
    const edit = (change: object): Change => (state) => { Object.assign(state.household.hardRestrictions[0], change) }
    expect(reason(edit({ dinerId: 'ava' }), edit({ label: 'Nuts and sesame' }), start)).toMatch(/Look at the restriction again/)
    expect(reason((state) => { state.household.hardRestrictions = [] }, edit({ label: 'Nuts and sesame' }), start)).toMatch(/before you remove it/)
    expect(reason(edit({ dinerId: 'ava' }), (state) => { state.household.hardRestrictions = [] }, start)).toMatch(/was removed in the meantime/)
    expect(saved(edit({ dinerId: 'ava' }), edit({ dinerId: 'ava' }), start).next.household.hardRestrictions[0]).toEqual({ id: 'nuts', label: 'Nuts', dinerId: 'ava' })
  })

  it('does not start cooking a meal that now needs a check', () => {
    const restricted = all(restrict('milk'), (state) => { state.meals.forEach((item) => { item.safetyReview = 'unknown' }) })
    expect(reason(slot('mon', { cookingStartedAt: '2026-08-17T17:00:00.000Z' }), restricted, approved)).toMatch(/no longer work with both changes/)
  })

  it('says when it would replace something they changed, even under the same meal', () => {
    const recipes: Change = (state) => { state.recipes.push({ id: 'mild', title: 'Mild tacos', mealId: 'tacos' }); state.meals[0].recipeIds!.push('mild') }
    const [mild, soup] = [slot('mon', { recipeId: 'mild' }), slot('mon', { mealId: 'soup', recipeId: 'soup-r' })]
    for (const [mine, theirs, own, household] of [[mild, soup, 'tacos (Mild tacos)', 'soup'], [soup, mild, 'soup', 'tacos (Mild tacos)']] as const) {
      const { base, draft, current, result } = both(mine, theirs, recipes)
      expect(result).toMatchObject({ kind: 'ready', replaces: true })
      expect(changeRows(base, draft, current)).toEqual([expect.objectContaining({ field: 'Dinner', before: 'tacos', household, mine: own })])
    }
    const quick = (id: string): Change => (state) => { state.household.scheduleExceptions.push({ id, date: '2026-08-18', constrained: true }) }
    expect(saved(quick('a'), quick('b')).replaces).toBe(false)
    expect(saved(mild, meal('soup', { name: 'Lentil soup' }), recipes).replaces).toBe(false)
  })

  it('does not save the same name twice', () => {
    const curry = (id: string): Change => (state) => { state.meals.push({ id, name: 'Curry', active: true }) }
    expect(reason(curry('a'), curry('b'))).toBe('Curry is already in the household’s version.')
  })

  it('keeps one record when two people check the same shopping line, and repeats no trip', () => {
    const line = (id: string, availability: 'available' | 'unavailable') => ({ id, label: '1 cup tacos base', sourceLines: ['1 cup tacos base'], sourceSlotIds: ['mon'], mealIds: ['tacos'], perishable: false, availability })
    const list = (id: string, availability: 'available' | 'unavailable', trips?: object[]): Change => (state) => { state.plans[0].shopping = { items: [line(id, availability)], ...(trips && { trips }) } as never }
    const { next } = saved(list('mine', 'unavailable'), list('theirs', 'available'))
    expect(next.plans[0].shopping?.items).toEqual([line('theirs', 'unavailable')])
    const trip = { id: 'trip', confirmedAt: '2026-08-16T10:00:00.000Z', incompleteMealIds: [], checkedItemIds: ['mine'], unavailableItemIds: [], uncheckedItemIds: [] }
    expect(reason(list('mine', 'available', [trip]), list('theirs', 'available'))).toMatch(/record the trip again/)
  })

  it('does not record feedback twice, or plan the same dates twice', () => {
    const feedback = (id: string): Change => (state) => { state.outcomes.push({ id, planId: 'plan', planSlotId: 'mon', mealId: 'tacos' }) }
    expect(reason(feedback('a'), feedback('b'))).toMatch(/Feedback for that dinner was saved/)
    const week = (id: string): Change => (state) => { state.plans.push({ id, confirmed: true, slots: [{ id: `${id}-1`, date: '2026-08-24', mealId: 'soup', recipeId: 'soup-r' }] }) }
    expect(reason(week('a'), week('b'))).toMatch(/planned some of the same dates/)
  })

  it('does not plan a dinner from a meal that was removed in the meantime', () => {
    expect(reason(slot('mon', { mealId: 'soup', recipeId: 'soup-r' }), meal('soup', { active: false }))).toMatch(/no longer work with both changes/)
  })

  it('changes nothing in the household’s version when there is nothing to add', () => {
    const { current, result } = both(noChange, meal('tacos', { name: 'Fish tacos' }))
    expect(result).toEqual({ kind: 'ready', next: current, rechecks: 0, replaces: false })
  })
})

describe('comparing an unsaved change with the household’s version', () => {
  it('shows each change in words, and marks the ones that are only someone else’s', () => {
    const { base, draft, current } = both(all(meal('tacos', { name: 'Bean tacos' }), slot('tue', { mealId: undefined, recipeId: undefined })), all(meal('tacos', { name: 'Fish tacos' }), restrict('milk', 'Milk')))
    const rows = changeRows(base, draft, current)
    expect(rows).toContainEqual(expect.objectContaining({ field: 'Meal name', before: 'tacos', household: 'Fish tacos', mine: 'Bean tacos' }))
    expect(rows).toContainEqual(expect.objectContaining({ title: 'Tuesday, August 18', field: 'Dinner', before: 'pasta', household: 'pasta', mine: 'Takeout' }))
    expect(rows).toHaveLength(3)
    const other = rows.find((row) => row.field === 'Hard restriction')!
    expect(other).toMatchObject({ before: 'Not there', household: 'Milk, for everyone' })
    expect(other).not.toHaveProperty('mine')
    expect(JSON.stringify(rows)).not.toMatch(/tacos-r|"mon"|undefined/)
  })
})
