import { describe, expect, it } from 'vitest'
import { appStateV4Schema, type AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { buildGroceryList } from './grocery'
import { previewRepair } from './repair'
import { confirmFailedLeftover, failedLeftoverOptions, leftoversUncovered, previewFailedLeftover, unresolvedFailedLeftovers } from './failedLeftovers'

const target = { planId: 'plan', dependentSlotId: 'tue' }
const context = () => { let next = 0; return { now: '2026-08-17T20:00:00.000Z', newId: () => `new-${next++}` } }

// Monday's chili was meant to cover Tuesday. Wednesday is already soup.
function household(change: (state: AppStateV4) => void = () => {}): AppStateV4 {
  const state = createEmptyAppState() as AppStateV4
  state.meals.push(
    { id: 'chili', name: 'Chili', active: true, plannedLeftoverDinner: true, recipeIds: ['chili-recipe'] },
    { id: 'soup', name: 'Soup', active: true, recipeIds: ['soup-recipe'] },
    { id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] },
  )
  state.recipes.push(
    { id: 'chili-recipe', title: 'Chili', mealId: 'chili', prepMinutes: 20, ingredients: ['2 cups beans', 'salt to taste'] },
    { id: 'soup-recipe', title: 'Soup', mealId: 'soup', prepMinutes: 50, ingredients: ['1 cup tomatoes'] },
    { id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', prepMinutes: 15, ingredients: ['1 cup tomatoes', '1 onion'] },
  )
  state.plans.push({ id: 'plan', confirmed: true, slots: [
    { id: 'mon', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' },
    { id: 'tue', date: '2026-08-18', mealId: 'chili', recipeId: 'chili-recipe', leftoverFromSlotId: 'mon' },
    { id: 'wed', date: '2026-08-19', mealId: 'soup', recipeId: 'soup-recipe' },
  ] })
  state.outcomes.push({ id: 'outcome', planId: 'plan', planSlotId: 'mon', mealId: 'chili', recipeId: 'chili-recipe', leftoverCoverage: 'none' })
  change(state)
  expect(appStateV4Schema.safeParse(state).error).toBeUndefined()
  return state
}
const failure = (state: AppStateV4) => unresolvedFailedLeftovers(state)[0]
const mealIds = (state: AppStateV4) => failedLeftoverOptions(state, failure(state)).meals.map((meal) => meal.mealId)

describe('failed leftovers', () => {
  it('finds a dinner whose leftovers fell short until it is repaired, recorded, or the report is corrected', () => {
    expect(unresolvedFailedLeftovers(household())).toEqual([{ planId: 'plan', sourceSlotId: 'mon', dependentSlotId: 'tue', mealId: 'chili', recipeId: 'chili-recipe', outcomeId: 'outcome' }])
    expect(unresolvedFailedLeftovers(household((state) => { state.outcomes[0].leftoverCoverage = 'some' }))).toHaveLength(1)
    expect(unresolvedFailedLeftovers(household((state) => { state.outcomes.push({ ...state.outcomes[0], id: 'fixed', correctionOfOutcomeId: 'outcome', leftoverCoverage: 'one' }) }))).toEqual([])
    expect(unresolvedFailedLeftovers(household((state) => { state.plans[0].slots[1].dinnerReadyAt = '2026-08-18T18:00:00.000Z' }))).toEqual([])
  })

  it('offers fitting dinners without the failed meal, puts repeats last, and never picks a repeat itself', () => {
    const state = household()
    const options = failedLeftoverOptions(state, failure(state))
    expect(options.meals.map(({ mealId, plannedDates }) => ({ mealId, plannedDates }))).toEqual([{ mealId: 'tacos', plannedDates: [] }, { mealId: 'soup', plannedDates: ['2026-08-19'] }])
    expect(options.defaultMealId).toBe('tacos')
    const repeatsOnly = household((next) => { next.meals[2].active = false })
    expect(failedLeftoverOptions(repeatsOnly, failure(repeatsOnly))).toMatchObject({ meals: [{ mealId: 'soup' }], defaultMealId: undefined })
  })

  it('puts linked recovery dinners first and does not pick an untried meal itself', () => {
    const state = household((next) => {
      next.meals.push({ id: 'eggs', name: 'Eggs', active: true }, { id: 'curry', name: 'Curry', active: true, provisional: true })
      next.meals[0].recoveryMealIds = ['eggs']
    })
    expect(mealIds(state)).toEqual(['eggs', 'tacos', 'curry', 'soup'])
    const untried = household((next) => { next.meals[2].provisional = true })
    expect(failedLeftoverOptions(untried, failure(untried)).defaultMealId).toBeUndefined()
  })

  it('leaves out dinners that are incompatible, unavailable, or do not fit the night', () => {
    expect(mealIds(household((state) => { state.meals[2].safetyReview = 'rejected' }))).toEqual(['soup'])
    expect(mealIds(household((state) => { state.household.scheduleExceptions.push({ id: 'busy', date: '2026-08-18', constrained: true }) }))).toEqual(['tacos'])
    expect(mealIds(household((state) => { state.household.scheduleExceptions.push({ id: 'off', date: '2026-08-18', handsOff: true }) }))).toEqual([])
    expect(mealIds(household((state) => { state.plans[0].shopping = { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'mon:9', label: '1 cup tomatoes', sourceLines: ['1 cup tomatoes'], mealIds: ['soup'], perishable: false, availability: 'unavailable' }] } }))).toEqual([])
  })

  it('offers only confirmed leftovers from an earlier dinner that nothing else needs', () => {
    const withLot = (coverage: 'one' | 'more-than-one' | 'some', date: string, reserved = false) => household((state) => {
      state.plans.push({ id: 'earlier', confirmed: true, slots: [
        { id: 'old', date, mealId: 'soup', recipeId: 'soup-recipe', dinnerReadyAt: '2026-08-15T18:00:00.000Z' },
        ...(reserved ? [{ id: 'old-next', date: '2026-08-20', mealId: 'soup', leftoverFromSlotId: 'old' }] : []),
      ] })
      state.leftoverLots.push({ id: 'lot', sourcePlanId: 'earlier', sourceSlotId: 'old', sourceMealId: 'soup', dinnerCoverage: coverage, active: true })
    })
    const lots = (state: AppStateV4) => failedLeftoverOptions(state, failure(state)).leftovers
    expect(lots(withLot('one', '2026-08-15'))).toEqual([{ leftoverLotId: 'lot', name: 'Soup', cookedDate: '2026-08-15' }])
    expect(lots(withLot('some', '2026-08-15'))).toEqual([])
    expect(lots(withLot('one', '2026-08-18'))).toEqual([])
    expect(lots(withLot('one', '2026-08-15', true))).toEqual([])
    expect(lots(withLot('more-than-one', '2026-08-15', true))).toHaveLength(1)
  })

  it('offers larger batches only when they can be cooked and have not already failed', () => {
    const future = (change?: (state: AppStateV4) => void) => { const state = household(change); return failedLeftoverOptions(state, failure(state)).future }
    expect(future()).toEqual(['stop', 1.5, 2])
    expect(future((state) => { state.recipes[0].leftoverQuantityMultiplier = 1.5 })).toEqual(['stop', 2])
    expect(future((state) => { state.recipes[0].leftoverQuantityMultiplier = 2 })).toEqual(['stop'])
    expect(future((state) => { delete state.recipes[0].ingredients })).toEqual(['stop'])
    expect(future((state) => { delete state.meals[0].plannedLeftoverDinner })).toEqual(['stop'])
  })

  it('previews the replacement and its groceries without rebuying or rescaling cooked food', () => {
    const state = household()
    const preview = previewFailedLeftover(state, target, { replacement: { kind: 'meal', mealId: 'tacos' }, future: 1.5 })
    expect(preview.groceries).toEqual({ added: ['1 onion'], removed: [], changed: [{ before: '1 cup tomatoes', after: '2 cups tomatoes' }], manual: [], alreadyShopped: false })
    expect(preview.batch).toEqual([{ before: '2 cups beans', after: '3 cups beans' }, { before: 'salt to taste' }])
    const next = confirmFailedLeftover(state, target, { replacement: { kind: 'meal', mealId: 'tacos' }, future: 1.5 }, context())
    expect(buildGroceryList(next, 'plan').items.map((item) => item.label)).toEqual(['2 cups beans', 'salt to taste', '2 cups tomatoes', '1 onion'])
    const larger = household((later) => { later.outcomes = []; later.recipes[0].leftoverQuantityMultiplier = 1.5 })
    expect(buildGroceryList(larger, 'plan').items[0].label).toBe('3 cups beans')
  })

  it('includes later planned batches of the same recipe in the grocery changes', () => {
    const state = household((next) => { next.plans[0].slots.push({ id: 'fri', date: '2026-08-21', mealId: 'chili', recipeId: 'chili-recipe' }) })
    expect(previewFailedLeftover(state, target, { replacement: { kind: 'takeout' }, future: 2 }).groceries).toEqual({ added: [], removed: [], changed: [{ before: '2 cups beans', after: '4 cups beans' }], manual: ['salt to taste'], alreadyShopped: false })
  })

  it('saves both choices together and keeps the cooked dinner, its outcome, and leftover evidence', () => {
    const state = household()
    const before = structuredClone(state)
    const next = confirmFailedLeftover(state, target, { replacement: { kind: 'meal', mealId: 'tacos' }, future: 2 }, context())
    expect(state).toEqual(before)
    expect(appStateV4Schema.safeParse(next).error).toBeUndefined()
    expect(next.plans[0].slots[0]).toEqual(before.plans[0].slots[0])
    expect(next.plans[0].slots[2]).toEqual(before.plans[0].slots[2])
    expect(next.outcomes).toEqual(before.outcomes)
    expect(next.leftoverLots).toEqual(before.leftoverLots)
    expect(next.plans[0].slots[1]).toMatchObject({ mealId: 'tacos', recipeId: 'tacos-recipe', leftoverFromSlotId: undefined })
    expect(next.plans[0].repairRevisions).toEqual([{ id: 'new-0', createdAt: '2026-08-17T20:00:00.000Z', slotId: 'tue', kind: 'recovery' }])
    expect(next.recipes[0].leftoverQuantityMultiplier).toBe(2)
    expect(next.meals[0].plannedLeftoverDinner).toBe(true)
    expect(unresolvedFailedLeftovers(next)).toEqual([])
  })

  it('stops leftover planning, returns the recipe to its normal amount, and names other dinners that relied on it', () => {
    const state = household((next) => {
      next.recipes[0].leftoverQuantityMultiplier = 1.5
      next.plans[0].slots.push({ id: 'thu', date: '2026-08-20', mealId: 'chili', recipeId: 'chili-recipe' }, { id: 'fri', date: '2026-08-21', mealId: 'chili', recipeId: 'chili-recipe', leftoverFromSlotId: 'thu' })
    })
    const choice = { replacement: { kind: 'takeout', takeoutContext: 'planned' }, future: 'stop' } as const
    expect(previewFailedLeftover(state, target, choice).uncovered).toEqual([{ planId: 'plan', slotId: 'fri', date: '2026-08-21' }])
    const next = confirmFailedLeftover(state, target, choice, context())
    expect(next.meals[0]).not.toHaveProperty('plannedLeftoverDinner')
    expect(next.recipes[0]).not.toHaveProperty('leftoverQuantityMultiplier')
    expect(next.plans[0].slots[1].mealId).toBeUndefined()
    expect(next.plans[0].repairRevisions).toEqual([expect.objectContaining({ slotId: 'tue', kind: 'takeout', takeoutContext: 'planned' })])
    expect(leftoversUncovered(next, next.plans[0], next.plans[0].slots[4])).toBe(true)
  })

  it('asks before shrinking a later batch that was already bought fresh', () => {
    const state = household((next) => {
      next.recipes[0].leftoverQuantityMultiplier = 1.5
      next.plans[0].slots.push({ id: 'thu', date: '2026-08-20', mealId: 'chili', recipeId: 'chili-recipe' })
      next.plans[0].shopping = { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'mon:0', label: '6 cups beans', sourceLines: ['2 cups beans', '2 cups beans'], sourceSlotIds: ['mon', 'thu'], mealIds: ['chili'], perishable: true, availability: 'available' }] }
    })
    const choice = { replacement: { kind: 'meal', mealId: 'tacos' }, future: 'stop' } as const
    expect(previewFailedLeftover(state, target, choice).perishable).toEqual(['6 cups beans'])
    expect(() => confirmFailedLeftover(state, target, choice, context())).toThrow('fresh food')
    expect(confirmFailedLeftover(state, target, choice, { ...context(), perishableAcknowledged: true }).plans[0].repairRevisions?.[0]).toMatchObject({ perishableDisposition: 'acknowledged-preservation-risk' })
    expect(previewFailedLeftover(state, target, { ...choice, future: 2 }).perishable).toEqual([])
  })

  it('reserves chosen confirmed leftovers without buying their ingredients again', () => {
    const state = household((next) => {
      next.plans.push({ id: 'earlier', confirmed: true, slots: [{ id: 'old', date: '2026-08-15', mealId: 'soup', recipeId: 'soup-recipe', dinnerReadyAt: '2026-08-15T18:00:00.000Z' }] })
      next.leftoverLots.push({ id: 'lot', sourcePlanId: 'earlier', sourceSlotId: 'old', sourceMealId: 'soup', dinnerCoverage: 'one', active: true })
    })
    const choice = { replacement: { kind: 'leftovers', leftoverLotId: 'lot' }, future: 'stop' } as const
    expect(previewFailedLeftover(state, target, choice).groceries).toEqual({ added: [], removed: [], changed: [], manual: [], alreadyShopped: false })
    const next = confirmFailedLeftover(state, target, choice, context())
    expect(next.plans[0].slots[1]).toMatchObject({ mealId: 'soup', leftoverLotIds: ['lot'] })
    expect(next.leftoverLots[0].active).toBe(true)
    expect(next.plans[0].repairRevisions?.[0]).toMatchObject({ kind: 'leftovers', leftoverLotId: 'lot' })
  })

  it('ignores old dinners nobody recorded and says when shopping is already recorded', () => {
    const state = household((next) => {
      next.plans.push({ id: 'old', confirmed: true, slots: [{ id: 'july', date: '2026-07-01', mealId: 'chili', recipeId: 'chili-recipe' }] })
      next.plans[0].shopping = { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [] }
    })
    expect(previewFailedLeftover(state, target, { replacement: { kind: 'takeout' }, future: 2 }).groceries).toEqual({ added: [], removed: [], changed: [], manual: [], alreadyShopped: false })
    expect(previewFailedLeftover(state, target, { replacement: { kind: 'meal', mealId: 'tacos' }, future: 2 }).groceries.alreadyShopped).toBe(true)
  })

  it('does not bring back leftovers that were corrected away when their dinner is replaced', () => {
    const released = (coverage: 'none' | 'one') => {
      const state = household((next) => {
        next.outcomes[0].leftoverCoverage = coverage
        next.leftoverLots.push({ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'mon', sourceMealId: 'chili', dinnerCoverage: 'one', active: false })
        next.plans[0].slots[2] = { id: 'wed', date: '2026-08-19', mealId: 'chili', leftoverLotIds: ['lot'] }
      })
      return previewRepair(state, state.plans[0], { slotId: 'wed', kind: 'recovery', mealId: 'soup' }).leftoverLots[0].active
    }
    expect(released('none')).toBe(false)
    expect(released('one')).toBe(true)
  })

  it('refuses the failed meal, a choice that was not offered, and a repair that is no longer needed', () => {
    const state = household()
    expect(() => previewFailedLeftover(state, target, { replacement: { kind: 'meal', mealId: 'chili' }, future: 'stop' })).toThrow('no longer fits')
    expect(() => previewFailedLeftover(household((next) => { next.recipes[0].leftoverQuantityMultiplier = 2 }), target, { replacement: { kind: 'takeout' }, future: 2 })).toThrow('next time')
    expect(() => previewFailedLeftover({ ...state, outcomes: [] }, target, { replacement: { kind: 'takeout' }, future: 'stop' })).toThrow('no longer need')
  })

  it('treats a dinner as uncovered after a shortfall or once its uncooked source stops making extra', () => {
    const state = household()
    const [, tue] = state.plans[0].slots
    expect(leftoversUncovered(state, state.plans[0], tue)).toBe(true)
    expect(leftoversUncovered({ ...state, outcomes: [] }, state.plans[0], tue)).toBe(false)
    const uncooked = household((next) => { next.outcomes = []; delete next.plans[0].slots[0].dinnerReadyAt; delete next.meals[0].plannedLeftoverDinner })
    expect(leftoversUncovered(uncooked, uncooked.plans[0], uncooked.plans[0].slots[1])).toBe(true)
  })
})
