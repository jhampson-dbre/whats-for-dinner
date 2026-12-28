import { describe, expect, it } from 'vitest'
import { appStateV4Schema, type AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { dinnerChange, dinnerChoices, reviewDinner } from './dinnerChange'
import type { RepairChoice } from './repair'

const today = '2026-08-17'

// Tuesday relies on Monday's chili. Wednesday is already soup.
function household(change: (state: AppStateV4) => void = () => {}): AppStateV4 {
  const state = createEmptyAppState() as AppStateV4
  for (const [id, prepMinutes] of [['tacos', 15], ['soup', 50], ['pasta', 20], ['chili', 20]] as const) {
    state.meals.push({ id, name: id, active: true, recipeIds: [`${id}-recipe`], ...(id === 'chili' && { plannedLeftoverDinner: true }) })
    state.recipes.push({ id: `${id}-recipe`, title: id, mealId: id, prepMinutes, ingredients: [`1 cup ${id} base`] })
  }
  state.plans.push({ id: 'plan', confirmed: true, slots: [
    { id: 'mon', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe' },
    { id: 'tue', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'mon' },
    { id: 'wed', date: '2026-08-19', mealId: 'soup', recipeId: 'soup-recipe' },
  ] })
  change(state)
  expect(appStateV4Schema.safeParse(state).error).toBeUndefined()
  return state
}
const review = (state: AppStateV4, choice: Partial<RepairChoice>, on = today) => reviewDinner(state, state.plans[0], { slotId: 'mon', kind: 'recovery', mealId: 'tacos', ...choice }, on)
const slotAfter = (result: ReturnType<typeof review>, id = 'tue') => result.preview?.plans.flatMap((plan) => plan.slots).find((slot) => slot.id === id)

describe('dinners that relied on a changed dinner’s leftovers', () => {
  it('starts from the planned meal, cooked, and lists the rest with repeats last', () => {
    const result = review(household(), {})
    expect(result.others).toMatchObject([{ slotId: 'tue', date: '2026-08-18', past: false, replacement: { kind: 'meal', mealId: 'chili' } }])
    expect(result.others[0].options.meals.map(({ mealId, plannedDates }) => [mealId, plannedDates])).toEqual([['chili', []], ['pasta', []], ['tacos', ['2026-08-17']], ['soup', ['2026-08-19']]])
    expect(slotAfter(result)).toMatchObject({ mealId: 'chili', recipeId: 'chili-recipe', leftoverFromSlotId: undefined })
  })

  it('offers the meal’s backups before other meals when it cannot be cooked itself', () => {
    const state = household((next) => { next.meals[3].active = false; next.meals[3].recoveryMealIds = ['pasta'] })
    expect(review(state, { kind: 'takeout' }).others[0].options.meals.map((meal) => meal.mealId)).toEqual(['pasta', 'tacos', 'soup'])
  })

  it('saves the household’s own pick, with its groceries and its own history', () => {
    const state = household()
    const before = structuredClone(state)
    const result = review(state, { others: { tue: { kind: 'meal', mealId: 'pasta' } } })
    expect(slotAfter(result)).toMatchObject({ mealId: 'pasta', recipeId: 'pasta-recipe' })
    expect(slotAfter(result, 'wed')).toMatchObject({ mealId: 'soup' })
    expect(result.preview!.revisionDrafts).toEqual([{ planId: 'plan', slotId: 'mon', kind: 'recovery' }, { planId: 'plan', slotId: 'tue', kind: 'recovery', reason: 'replan' }])
    const { dinners, groceries } = dinnerChange(state, result.preview!)
    expect(dinners.map((item) => [item.slotId, item.after.mealId])).toEqual([['mon', 'tacos'], ['tue', 'pasta']])
    expect(groceries).toMatchObject({ added: ['1 cup tacos base', '1 cup pasta base'], removed: ['1 cup chili base'] })
    expect(state).toEqual(before)
  })

  it('records planned takeout for that night without giving either dinner the other’s details', () => {
    const picked = review(household(), { others: { tue: { kind: 'takeout', takeoutContext: 'planned' } } })
    expect(slotAfter(picked)).toMatchObject({ mealId: undefined, leftoverFromSlotId: undefined })
    expect(picked.preview!.revisionDrafts[1]).toEqual({ planId: 'plan', slotId: 'tue', kind: 'takeout', takeoutContext: 'planned' })
    const takeout = review(household(), { kind: 'takeout', mealId: undefined, takeoutContext: 'unforeseeable-disruption' })
    expect(takeout.preview!.revisionDrafts[1]).toEqual({ planId: 'plan', slotId: 'tue', kind: 'recovery', reason: 'replan' })
  })

  it('uses leftovers the household has once, for whichever night takes them', () => {
    const state = household((next) => {
      next.plans.unshift({ id: 'earlier', confirmed: true, slots: [{ id: 'sat', date: '2026-08-15', mealId: 'soup', recipeId: 'soup-recipe', dinnerReadyAt: '2026-08-15T18:00:00.000Z' }] })
      next.leftoverLots.push({ id: 'lot', sourcePlanId: 'earlier', sourceSlotId: 'sat', sourceMealId: 'soup', dinnerCoverage: 'one', active: true })
      next.plans.reverse()
    })
    const result = review(state, { others: { tue: { kind: 'leftovers', leftoverLotId: 'lot' } } })
    expect(slotAfter(result)).toMatchObject({ mealId: 'soup', leftoverLotIds: ['lot'] })
    expect(result.preview!.consumedLotIds).toEqual(['lot'])
    expect(result.preview!.revisionDrafts).toEqual([{ planId: 'plan', slotId: 'mon', kind: 'recovery' }, { planId: 'plan', slotId: 'tue', kind: 'leftovers', leftoverLotId: 'lot' }])
    const taken = review(state, { kind: 'leftovers', leftoverLotId: 'lot', others: { tue: { kind: 'leftovers', leftoverLotId: 'lot' } } })
    expect(taken.others[0].options.leftovers).toEqual([])
    expect(taken.others[0].replacement).toBeUndefined()
    expect(taken.preview).toBeUndefined()
  })

  it('chooses nothing when only repeats or new meals fit, and waits for an answer', () => {
    const state = household((next) => { next.meals[2].provisional = true; next.meals[3].active = false })
    const result = review(state, {})
    expect(result.others[0].options.meals.map((meal) => meal.mealId)).toEqual(['pasta', 'tacos', 'soup'])
    expect(result.others[0].replacement).toBeUndefined()
    expect(result.preview).toBeUndefined()
    expect(slotAfter(review(state, { others: { tue: { kind: 'meal', mealId: 'soup' } } }))).toMatchObject({ mealId: 'soup' })
  })

  it('still lets a dinner change when no meal fits the other night, which can be takeout', () => {
    const state = household((next) => { next.household.scheduleExceptions.push({ id: 'tuesday', date: '2026-08-18', handsOff: true }) })
    expect(dinnerChoices(state, state.plans[0], state.plans[0].slots[0]).meals.map((meal) => meal.mealId)).toContain('tacos')
    const result = review(state, {})
    expect(result.others[0].options).toMatchObject({ meals: [], leftovers: [] })
    expect(result.preview).toBeUndefined()
    expect(slotAfter(review(state, { others: { tue: { kind: 'takeout' } } }))).toMatchObject({ mealId: undefined })
    // A pick that does not fit is not saved.
    expect(review(state, { others: { tue: { kind: 'meal', mealId: 'pasta' } } }).preview).toBeUndefined()
  })

  it('assumes takeout for a night that went by unrecorded', () => {
    expect(review(household(), {}, '2026-08-20').others).toMatchObject([{ past: true, replacement: { kind: 'takeout' } }])
  })

  it('asks about dinners in other weeks too, and never offers leftovers that were not made', () => {
    const state = household((next) => {
      Object.assign(next.plans[0].slots[0], { cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' })
      next.plans.push({ id: 'next', confirmed: true, slots: [{ id: 'later', date: '2026-08-24', mealId: 'chili', leftoverLotIds: ['made'] }] })
      next.leftoverLots.push({ id: 'made', sourcePlanId: 'plan', sourceSlotId: 'mon', sourceMealId: 'chili', dinnerCoverage: 'more-than-one', active: true })
    })
    const result = review(state, { kind: 'takeout', mealId: undefined, others: { later: { kind: 'meal', mealId: 'soup' } } })
    expect(result.others.map((item) => [item.planId, item.slotId, item.options.leftovers.length])).toEqual([['plan', 'tue', 0], ['next', 'later', 0]])
    expect(slotAfter(result)).toMatchObject({ mealId: 'chili', recipeId: 'chili-recipe' })
    expect(slotAfter(result, 'later')).toMatchObject({ mealId: 'soup', leftoverLotIds: undefined })
    expect(result.preview!.leftoverLots).toMatchObject([{ id: 'made', active: false }])
  })

  it('counts fresh food as used when its meal moves to the other night, also after the batch size changed', () => {
    const state = household((next) => {
      next.recipes[3].leftoverQuantityMultiplier = 1.5
      next.plans[0].shopping = { confirmedAt: '2026-08-16T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'mon:0', label: '1 cup chili base', sourceLines: ['1 cup chili base'], sourceSlotIds: ['mon'], mealIds: ['chili'], perishable: true, availability: 'available' }] }
    })
    expect(dinnerChange(state, review(state, {}).preview!)).not.toHaveProperty('freshFood')
    expect(dinnerChange(state, review(state, { others: { tue: { kind: 'meal', mealId: 'pasta' } } }).preview!).freshFood).toEqual(['1 cup chili base'])
  })

  it('asks nothing when no other dinner is affected', () => {
    expect(review(household(), { slotId: 'wed' })).toMatchObject({ others: [], preview: { changedSlotIds: ['wed'] } })
    expect(() => review(household(), { mealId: 'missing' })).toThrow('Choose an eligible recovery meal.')
  })
})
