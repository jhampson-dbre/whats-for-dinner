import { describe, expect, it } from 'vitest'
import { buildWeeklyPlan, effectiveCapacity, PLAN_WEIGHTS, replanRemainingWeek, type WeeklyPlan } from './weeklyPlan'

const base = { household: { diners: [], hardRestrictions: [], scheduleExceptions: [] }, recipes: [], plans: [], leftoverLots: [], outcomes: [] }
const meal = (id: string, extra = {}) => ({ id, name: id, active: true, safetyReview: 'approved' as const, ...extra })
const plan = (preview: WeeklyPlan) => {
  expect(preview.kind).toBe('plan')
  if (preview.kind !== 'plan') throw new Error('Expected plan')
  return preview
}
const cookingIds = (preview: ReturnType<typeof plan>) => preview.slots.filter((slot) => slot.leftoverFrom === undefined).map((slot) => slot.mealId)

describe('weekly plan', () => {
  it('does not block planning on a restriction scoped to an inactive diner', () => {
    const state = { ...base, household: { ...base.household, diners: [{ id: 'ava', active: false }], hardRestrictions: [{ id: 'peanuts', dinerId: 'ava' }] }, meals: [meal('a', { safetyReview: 'unknown' }), meal('b', { safetyReview: 'unknown' })] }
    expect(buildWeeklyPlan(state, '2026-08-17')).toMatchObject({ kind: 'plan' })
  })

  it('gives a later hands-off record precedence over an earlier constrained record', () => {
    expect(effectiveCapacity({ ...base, meals: [], household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', constrained: true }, { date: '2026-08-17', handsOff: true }] } }, '2026-08-17')).toBe('hands-off')
  })
  it('uses a reserved leftover before a marked slow-cooker recipe on hands-off dates', () => {
    const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-18', handsOff: true }, { date: '2026-08-20', handsOff: true }] }, meals: [meal('leftovers', { plannedLeftoverDinner: true }), meal('slow')], recipes: [{ id: 'leftovers-r', mealId: 'leftovers' }, { id: 'slow-r', mealId: 'slow', handsOffSlowCooker: true }] }
    const preview = plan(buildWeeklyPlan(state, '2026-08-17'))

    expect(preview.slots[1]).toMatchObject({ kind: 'leftover', mealId: 'leftovers' })
    expect(preview.slots[3]).toMatchObject({ kind: 'cook', mealId: 'slow', recipeId: 'slow-r' })
  })

  it('does not treat an unmarked recipe as hands-off capable during repairs', () => {
    const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', handsOff: true }] }, meals: [meal('quick', { recipeIds: ['quick-r'] }), meal('slow', { recipeIds: ['slow-r'] })], recipes: [{ id: 'quick-r', prepMinutes: 10 }, { id: 'slow-r', handsOffSlowCooker: true }], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'quick', recipeId: 'quick-r' }] }], leftoverLots: [] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'recovery', mealId: 'quick' } })).toMatchObject({ kind: 'invalid-target' })
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'recovery', mealId: 'slow' } })).toMatchObject({ kind: 'repair' })
  })
  it('keeps the initial wrapper equivalent and reserves requested takeout dates', () => {
    const state = { ...base, meals: [meal('a'), meal('b')] }
    expect(buildWeeklyPlan(state, '2026-08-17')).toEqual(replanRemainingWeek(state, { kind: 'initial', startDate: '2026-08-17' }))
    const preview = plan(replanRemainingWeek(state, { kind: 'initial', startDate: '2026-08-17', takeoutDates: ['2026-08-17', '2026-08-19'] }))
    expect(preview.slots.filter((slot) => slot.kind === 'takeout')).toHaveLength(2)
    expect(preview.slots.filter((slot) => slot.leftoverFrom !== undefined).every((slot) => slot.date !== '2026-08-17' && slot.date !== '2026-08-19')).toBe(true)
  })

  it('uses only a complete, distinct associated adaptation recipe for an optional meal', () => {
    const state = { ...base, meals: [meal('fallback'), meal('other'), meal('new', { provisional: true, recipeIds: ['new-normal', 'new-adapted'], adaptations: [{ id: 'missing-guard', recipeId: 'new-adapted', solvesIssue: true }, { id: 'same-recipe', recipeId: 'new-normal', solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }, { id: 'adapted', recipeId: 'new-adapted', solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }] })], recipes: [{ id: 'new-normal', mealId: 'new', title: 'Normal' }, { id: 'new-adapted', mealId: 'new', title: 'Adapted' }] }

    const preview = plan(buildWeeklyPlan(state, '2026-08-17', 'adapt'))

    expect(preview.slots[0]).toMatchObject({ mealId: 'new', recipeId: 'new-adapted' })
    expect(preview.slots[0].reasons).toContain('Uses shared adaptation with Adapted.')
  })

  it('repairs only the selected unfinished slot and emits a revision draft', () => {
    const state = { ...base, meals: [meal('a'), meal('b')], plans: [{ id: 'plan', slots: [{ id: 'done', date: '2026-08-17', mealId: 'a', dinnerReadyAt: '2026-08-17T18:00:00.000Z' }, { id: 'target', date: '2026-08-18', mealId: 'a' }, { id: 'outside', date: '2026-08-19', mealId: 'b' }] }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-18', action: { kind: 'takeout', takeoutContext: 'planned' } })
    expect(preview).toMatchObject({ kind: 'repair', changedSlotIds: ['target'], revisionDrafts: [{ slotId: 'target', kind: 'takeout' }] })
    if (preview.kind === 'repair') expect(preview.plan.slots.find((slot) => slot.id === 'outside')).toEqual(state.plans[0].slots[2])
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'recovery', mealId: 'b' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('turns an unfinished leftover source into takeout and replans its dependent', () => {
    const state = { ...base, meals: [meal('source'), meal('replacement')], plans: [{ id: 'plan', slots: [{ id: 'source', date: '2026-08-17', mealId: 'source', cookingStartedAt: '2026-08-17T17:00:00.000Z' }, { id: 'dependent', date: '2026-08-18', mealId: 'source', leftoverFromSlotId: 'source' }] }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'takeout', takeoutContext: 'planned' } })

    expect(preview).toMatchObject({ kind: 'repair', changedSlotIds: ['source', 'dependent'], revisionDrafts: [{ slotId: 'source', kind: 'takeout' }, { slotId: 'dependent', kind: 'replan' }] })
    if (preview.kind === 'repair') {
      expect(preview.plan.slots.find((slot) => slot.id === 'source')).not.toHaveProperty('cookingStartedAt')
      expect(preview.plan.slots.find((slot) => slot.id === 'dependent')).toMatchObject({ mealId: 'source' })
      expect(preview.plan.slots.find((slot) => slot.id === 'dependent')?.leftoverFromSlotId).toBeUndefined()
    }
  })

  it('rejects source takeout when its leftover dependent dinner is complete', () => {
    const state = { ...base, meals: [meal('source'), meal('replacement')], plans: [{ id: 'plan', slots: [{ id: 'source', date: '2026-08-17', mealId: 'source' }, { id: 'dependent', date: '2026-08-18', mealId: 'source', leftoverFromSlotId: 'source', dinnerReadyAt: '2026-08-18T18:00:00.000Z' }] }], leftoverLots: [] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'takeout', takeoutContext: 'planned' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('turns an unfinished leftover target into takeout without changing its source', () => {
    const state = { ...base, meals: [meal('source'), meal('replacement')], plans: [{ id: 'plan', slots: [{ id: 'source', date: '2026-08-17', mealId: 'source' }, { id: 'target', date: '2026-08-18', mealId: 'source', leftoverFromSlotId: 'source' }] }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-18', action: { kind: 'takeout', takeoutContext: 'planned' } })

    expect(preview).toMatchObject({ kind: 'repair', changedSlotIds: ['target'], revisionDrafts: [{ slotId: 'target', kind: 'takeout' }] })
    if (preview.kind === 'repair') {
      expect(preview.plan.slots.find((slot) => slot.id === 'source')).toEqual(state.plans[0].slots[0])
      expect(preview.plan.slots.find((slot) => slot.id === 'target')).toEqual(expect.objectContaining({ id: 'target', mealId: undefined }))
      expect(preview.plan.slots.find((slot) => slot.id === 'target')?.leftoverFromSlotId).toBeUndefined()
    }
  })

  it('keeps both sides of an ordinary swap attributed as swaps', () => {
    const state = { ...base, meals: [meal('a'), meal('b')], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'a' }, { id: 'other', date: '2026-08-18', mealId: 'b' }] }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'swap', otherDate: '2026-08-18' } })

    expect(preview).toMatchObject({ kind: 'repair', changedSlotIds: ['target', 'other'], revisionDrafts: [{ slotId: 'target', kind: 'swap' }, { slotId: 'other', kind: 'swap' }] })
  })

  it('rejects a swap that moves an unconfirmed meal into the target date', () => {
    const state = { ...base, household: { ...base.household, hardRestrictions: [{ id: 'peanuts' }] }, meals: [meal('safe'), meal('unknown', { safetyReview: 'unknown' })], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'safe' }, { id: 'other', date: '2026-08-18', mealId: 'unknown' }] }], leftoverLots: [] }
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'swap', otherDate: '2026-08-18' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('refills a source closure with an available recipe and leaves outside slots unchanged', () => {
    const state = { ...base, meals: [meal('blocked', { recipeIds: ['blocked-r'] }), meal('available', { recipeIds: ['available-r'] })], recipes: [{ id: 'blocked-r', ingredients: ['1 cup tomatoes'] }, { id: 'available-r', ingredients: ['1 cup beans'] }], plans: [{ id: 'plan', slots: [{ id: 'source', date: '2026-08-17', mealId: 'blocked' }, { id: 'dependent', date: '2026-08-18', mealId: 'blocked', leftoverFromSlotId: 'source' }, { id: 'outside', date: '2026-08-19', mealId: 'available' }], shopping: { items: [{ id: 'tomatoes', availability: 'unavailable', perishable: false, mealIds: ['blocked'], sourceLines: ['1 cup tomatoes'], sourceSlotIds: ['source'] }] } }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'replan' } })
    expect(preview).toMatchObject({ kind: 'repair', changedSlotIds: ['source', 'dependent'], revisionDrafts: [{ slotId: 'source', kind: 'replan' }, { slotId: 'dependent', kind: 'replan' }] })
    if (preview.kind === 'repair') {
      expect(preview.plan.slots.find((slot) => slot.id === 'source')).toMatchObject({ mealId: 'available', recipeId: 'available-r' })
      expect(preview.plan.slots.find((slot) => slot.id === 'outside')).toEqual(state.plans[0].slots[2])
    }
  })

  it('clears a stale cooking start when replanning an unfinished dinner', () => {
    const state = { ...base, meals: [meal('blocked', { recipeIds: ['blocked-r'] }), meal('available', { recipeIds: ['available-r'] })], recipes: [{ id: 'blocked-r', ingredients: ['1 cup tomatoes'] }, { id: 'available-r', ingredients: ['1 cup beans'] }], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'blocked', recipeId: 'blocked-r', cookingStartedAt: '2026-08-17T17:00:00.000Z' }], shopping: { items: [{ id: 'tomatoes', availability: 'unavailable', perishable: false, mealIds: ['blocked'], sourceLines: ['1 cup tomatoes'], sourceSlotIds: ['target'] }] } }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'replan' } })

    if (preview.kind === 'repair') expect(preview.plan.slots[0]).toMatchObject({ mealId: 'available', recipeId: 'available-r' })
    if (preview.kind === 'repair') expect(preview.plan.slots[0]).not.toHaveProperty('cookingStartedAt')
  })

  it('rejects automatic replanning of an unfinished takeout slot', () => {
    const state = { ...base, meals: [meal('available')], plans: [{ id: 'plan', slots: [{ id: 'takeout', date: '2026-08-17' }] }], leftoverLots: [] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'replan' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('reports immutable perishable contribution evidence', () => {
    const state = { ...base, meals: [meal('a'), meal('b')], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'a' }], shopping: { items: [{ id: 'milk', availability: 'available', perishable: true, mealIds: ['a'], sourceLines: ['1 cup milk'], sourceSlotIds: ['target'] }] } }], leftoverLots: [] }
    const before = JSON.stringify(state.plans[0].shopping)
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'recovery', mealId: 'b' } })
    expect(preview).toMatchObject({ kind: 'repair', perishableRisks: [{ itemId: 'milk', sourceSlotId: 'target', sourceLine: '1 cup milk' }] })
    expect(JSON.stringify(state.plans[0].shopping)).toBe(before)
  })

  it('uses selected recipe effort when refilling a constrained repair', () => {
    const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', constrained: true }] }, meals: [meal('slow', { recipeIds: ['slow-v'] }), meal('fast', { recipeIds: ['fast-v', 'other-v'] })], recipes: [{ id: 'slow-v', prepMinutes: 10 }, { id: 'fast-v', prepMinutes: 10 }, { id: 'other-v', prepMinutes: 50 }], outcomes: [{ id: 'slow-effort', mealId: 'slow', recipeId: 'slow-v', activeEffortMinutes: 31 }, { id: 'other-effort', mealId: 'fast', recipeId: 'other-v', activeEffortMinutes: 60 }], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'slow', recipeId: 'slow-v' }] }], leftoverLots: [] }
    const preview = replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'replan' } })

    expect(preview).toMatchObject({ kind: 'repair' })
    if (preview.kind === 'repair') expect(preview.plan.slots[0]).toMatchObject({ mealId: 'fast', recipeId: 'fast-v' })
  })

  it('rejects simpler repairs on leftover consumers and swaps with active leftover sources', () => {
    const meals = [meal('a', { recipeIds: ['a-r', 'a-simple'], adaptations: [{ id: 'simple', recipeId: 'a-simple' }] }), meal('b')]
    const state = { ...base, meals, recipes: [{ id: 'a-r', mealId: 'a', prepMinutes: 10 }, { id: 'a-simple', mealId: 'a', prepMinutes: 10 }], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'a', recipeId: 'a-r', leftoverLotIds: ['lot'] }, { id: 'source', date: '2026-08-18', mealId: 'b' }, { id: 'dependent', date: '2026-08-19', mealId: 'b', leftoverFromSlotId: 'source' }] }], leftoverLots: [{ id: 'lot', sourceMealId: 'a' }] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'simpler', recipeId: 'a-simple', adaptationId: 'simple' } })).toMatchObject({ kind: 'invalid-target' })
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'swap', otherDate: '2026-08-18' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('rejects simpler repairs that use the normal recipe or skip a shared-meal guard', () => {
    const meals = [meal('a', { recipeIds: ['a-normal', 'a-other'], adaptations: [{ id: 'normal', recipeId: 'a-normal', solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }, { id: 'missing-guard', recipeId: 'a-other', solvesIssue: true }] }), meal('b')]
    const state = { ...base, meals, recipes: [{ id: 'a-normal', mealId: 'a' }, { id: 'a-other', mealId: 'a' }], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'a', recipeId: 'a-other' }] }], leftoverLots: [] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'simpler', recipeId: 'a-normal', adaptationId: 'normal' } })).toMatchObject({ kind: 'invalid-target' })
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'simpler', recipeId: 'a-other', adaptationId: 'missing-guard' } })).toMatchObject({ kind: 'invalid-target' })
  })

  it('rejects confirmed leftovers whose source meal is inactive or unsafe', () => {
    const state = { ...base, meals: [meal('target'), meal('inactive', { active: false }), meal('unsafe', { safetyReview: 'rejected' })], plans: [{ id: 'plan', slots: [{ id: 'target', date: '2026-08-17', mealId: 'target' }] }], leftoverLots: [{ id: 'inactive-lot', sourceMealId: 'inactive' }, { id: 'unsafe-lot', sourceMealId: 'unsafe' }] }

    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'leftovers', leftoverLotId: 'inactive-lot' } })).toMatchObject({ kind: 'invalid-target' })
    expect(replanRemainingWeek(state, { kind: 'repair', planId: 'plan', targetDate: '2026-08-17', action: { kind: 'leftovers', leftoverLotId: 'unsafe-lot' } })).toMatchObject({ kind: 'invalid-target' })
  })
  it('returns actionable guidance instead of a confirmable partial plan for one familiar meal', () => {
    expect(buildWeeklyPlan({ ...base, meals: [meal('meal')] }, '2026-08-17')).toMatchObject({ kind: 'guidance', nextStep: expect.stringContaining('active compatible meal') })
  })

  it('makes familiar zero-outcome meals immediately plannable', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('b'), meal('a')] }, '2026-08-17'))

    expect(preview.slots).toHaveLength(7)
    expect(preview.slots.map((slot) => slot.mealId)).toEqual(['a', 'b', 'a', 'b', 'a', 'b', 'a'])
    expect(PLAN_WEIGHTS.acceptanceHistory).toBe(32)
  })

  it('offers an unfamiliar meal with an active compatible zero-outcome familiar fallback', () => {
    const state = { ...base, meals: [meal('b'), meal('a'), meal('new-a', { provisional: true }), meal('new-z', { provisional: true })] }
    const preview = plan(buildWeeklyPlan(state, '2026-08-17'))

    const offered = preview.optional!.mealId
    expect(['new-a', 'new-z']).toContain(offered)
    expect(preview.optional?.fallbackMealId).toBe('a')
    expect(preview.slots.some((slot) => slot.mealId.startsWith('new-'))).toBe(false)
    expect(plan(buildWeeklyPlan(state, '2026-08-17', 'use')).slots[0].mealId).toBe(offered)
  })

  it('reports the scored first-slot familiar fallback when an unfamiliar meal cannot fit', () => {
    const state = { ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals: [meal('a-slow'), meal('z-quick'), meal('new', { provisional: true })], recipes: [
      { id: 'a-recipe', mealId: 'a-slow', prepMinutes: 20, cookMinutes: 30 },
      { id: 'z-recipe', mealId: 'z-quick', prepMinutes: 10, cookMinutes: 10 },
      { id: 'new-recipe', mealId: 'new', prepMinutes: 20, cookMinutes: 30 },
    ], outcomes: [{ id: 'accepted', mealId: 'a-slow', acceptance: 'accepted' as const }] }

    expect(plan(buildWeeklyPlan(state, '2026-08-17')).optional).toEqual({ mealId: 'new', fallbackMealId: 'a-slow' })
    expect(plan(buildWeeklyPlan(state, '2026-08-17', 'use')).optional).toEqual({ mealId: 'new', fallbackMealId: 'a-slow' })
  })

  it('uses a corrected accepted outcome to make a provisional meal familiar without rewriting it', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('a'), meal('b'), meal('new', { provisional: true })], outcomes: [
      { id: 'old', mealId: 'new', acceptance: 'rejected' as const },
      { id: 'fixed', correctionOfOutcomeId: 'old', mealId: 'new', acceptance: 'accepted' as const },
    ] }, '2026-08-17'))

    expect(preview.optional).toBeUndefined()
    expect(preview.slots.some((slot) => slot.mealId === 'new')).toBe(true)
  })

  it('uses corrected outcomes for score reasons and confidence, not familiar eligibility', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('accepted'), meal('unknown')], outcomes: [
      { id: 'old', mealId: 'accepted', acceptance: 'rejected' as const },
      { id: 'fixed', correctionOfOutcomeId: 'old', mealId: 'accepted', acceptance: 'accepted' as const },
    ] }, '2026-08-17'))

    expect(preview.slots[0]).toMatchObject({ mealId: 'accepted', confidence: 'Learning' })
    expect(preview.slots[0].reasons).toContain('Household outcomes contribute 32/32.')
  })

  it('changes the next first choice when corrected household evidence reverses it', () => {
    const state = { ...base, meals: [meal('alpha'), meal('beta')], outcomes: [{ id: 'old', mealId: 'alpha', acceptance: 'accepted' as const }] }

    expect(plan(buildWeeklyPlan(state, '2026-08-17')).slots[0].mealId).toBe('alpha')
    expect(plan(buildWeeklyPlan({ ...state, outcomes: [...state.outcomes, { id: 'fixed', correctionOfOutcomeId: 'old', mealId: 'alpha', acceptance: 'rejected' as const }] }, '2026-08-17')).slots[0].mealId).toBe('beta')
  })

  it('keeps inactive and unknown-safety meals excluded within a valid restricted plan', () => {
    const preview = plan(buildWeeklyPlan({ ...base, household: { ...base.household, hardRestrictions: [{ id: 'restriction' }] }, meals: [
      meal('approved-a'), meal('approved-b'), meal('inactive', { active: false }), meal('unknown', { safetyReview: 'unknown' }),
    ] }, '2026-08-17'))

    expect(preview.slots.every((slot) => slot.mealId.startsWith('approved-'))).toBe(true)
    expect(preview.excluded).toEqual(expect.arrayContaining([expect.objectContaining({ mealId: 'inactive', reason: 'Meal is inactive.' }), expect.objectContaining({ mealId: 'unknown', reason: 'Confirm compatibility before planning.' })]))
  })

  it('keeps fixed weights and selects a quick meal over a slow meal on a constrained night', () => {
    const preview = plan(buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals: [meal('slow'), meal('quick')], recipes: [
      { id: 'slow-recipe', mealId: 'slow', prepMinutes: 20, cookMinutes: 30 }, { id: 'quick-recipe', mealId: 'quick', prepMinutes: 10, cookMinutes: 10 },
    ] }, '2026-08-17'))

    expect(PLAN_WEIGHTS).toEqual({ acceptanceHistory: 32, effortTimeFit: 18, scheduleContext: 12, sharedAdaptation: 12, variety: 12, leftoverFit: 8, confidence: 6 })
    expect(preview.slots[0]).toMatchObject({ mealId: 'quick', confidence: 'Estimated' })
    expect(preview.slots[0].reasons).toContain('Fits this constrained night (18 effort/time + 12 schedule).')
  })

  it('keeps elapsed explanatory but never uses it for constrained fit', () => {
    const observed = plan(buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals: [meal('tacos'), meal('quick')], recipes: [{ id: 'quick-recipe', mealId: 'quick', prepMinutes: 10, cookMinutes: 10 }], outcomes: [
      { id: 'old', mealId: 'tacos', acceptance: 'rejected' as const }, { id: 'fixed', correctionOfOutcomeId: 'old', mealId: 'tacos', acceptance: 'accepted' as const, cookingStartedAt: '2026-08-16T17:00:00.000Z', dinnerReadyAt: '2026-08-16T17:25:00.000Z' },
    ] }, '2026-08-17'))
    const constrained = buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals: [meal('unknown-a'), meal('unknown-b')], recipes: [{ id: 'partial', mealId: 'unknown-a', prepMinutes: 10 }] }, '2026-08-17')
    const ordinary = plan(buildWeeklyPlan({ ...base, meals: [meal('unknown-a'), meal('unknown-b')] }, '2026-08-17'))

    expect(observed.slots[0].mealId).toBe('quick')
    expect(constrained).toMatchObject({ kind: 'plan' })
    expect(ordinary.slots[0]).toMatchObject({ score: 40 })
    expect(ordinary.slots[0].reasons).toContain('Timing is unknown, so effort/time fit has no points.')
  })

  it('keeps contradictory outcomes Learning and includes the leftover-fit reason', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('leftovers', { plannedLeftoverDinner: true }), meal('mixed')], outcomes: [
      { id: 'one', mealId: 'mixed', acceptance: 'accepted' as const }, { id: 'two', mealId: 'mixed', acceptance: 'rejected' as const },
    ] }, '2026-08-17'))

    expect(preview.slots.find((slot) => slot.mealId === 'mixed')).toMatchObject({ confidence: 'Learning' })
    expect(preview.slots.find((slot) => slot.mealId === 'leftovers')?.reasons).toContain('Planned leftovers reserve one later dinner (8 leftover fit).')
  })

  it('uses least-used rotation before score and stable IDs only inside that pool', () => {
    const seven = plan(buildWeeklyPlan({ ...base, meals: ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map((id) => meal(id)) }, '2026-08-17'))
    const six = plan(buildWeeklyPlan({ ...base, meals: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => meal(id)) }, '2026-08-17'))
    const two = plan(buildWeeklyPlan({ ...base, meals: [meal('strong'), meal('weak')], outcomes: [{ id: 'accepted', mealId: 'strong', acceptance: 'accepted' as const }] }, '2026-08-17'))

    expect(cookingIds(seven)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect(new Set(cookingIds(six)).size).toBe(6)
    expect(cookingIds(six).filter((id) => id === 'a')).toHaveLength(2)
    expect(cookingIds(two)).toEqual(['strong', 'weak', 'strong', 'weak', 'strong', 'weak', 'strong'])
  })

  describe('across weeks', () => {
    const addDays = (start: string, days: number) => new Date(Date.parse(`${start}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
    type Outcome = { id: string; mealId: string; acceptance: 'accepted' | 'rejected' }
    const confirmed = (id: string, start: string, mealIds: Array<string | undefined>, extra = {}) => ({ id, confirmed: true, slots: mealIds.map((mealId, index) => ({ id: `${id}-${index}`, date: addDays(start, index), ...(mealId && { mealId }), ...extra })) })
    /** Confirms consecutive weeks the way the app does, and returns what each one cooks. */
    const weeks = (count: number, meals: ReturnType<typeof meal>[], outcomesAfter: (mealIds: string[], week: number) => Outcome[] = () => []) => {
      const state = { ...base, meals, plans: [] as ReturnType<typeof confirmed>[], outcomes: [] as Outcome[] }
      return Array.from({ length: count }, (_, week) => {
        const start = addDays('2026-08-17', week * 7)
        const ids = plan(buildWeeklyPlan(state, start)).slots.map((slot) => slot.mealId)
        state.plans.push(confirmed(`week-${week}`, start, ids))
        state.outcomes.push(...outcomesAfter(ids, week))
        return ids
      })
    }
    const library = (size: number) => Array.from({ length: size }, (_, index) => meal(`m${String(index).padStart(3, '0')}`))
    const liked = (mealIds: string[], week: number): Outcome[] => mealIds.map((mealId, index) => ({ id: `o-${week}-${index}`, mealId, acceptance: 'accepted' }))

    it('goes through a large library before repeating a dinner nobody has rated', () => {
      const cooked = weeks(33, library(240)).flat()
      expect(new Set(cooked).size).toBe(33 * 7)
    })

    it('rests liked dinners, then brings some back beside others', () => {
      const [first, second, third] = weeks(3, library(20), liked)
      expect(second.filter((id) => first.includes(id))).toEqual([])
      expect(third.filter((id) => first.includes(id)).length).toBeGreaterThan(0)
      expect(third.some((id) => !first.includes(id) && !second.includes(id))).toBe(true)
    })

    it('gets round to every dinner, even when everything it cooks is liked', () => {
      const cooked = weeks(16, library(60), liked)
      expect(new Set(cooked.flat()).size).toBe(60)
      // Nothing waits forever once everything has had a turn, either.
      const mixed = weeks(40, library(30), (ids, week) => liked(ids, week).filter(({ mealId }) => mealId < 'm015')).slice(20)
      expect(new Set(mixed.flat()).size).toBe(30)
    })

    it('offers a newly added dinner in the next week, ahead of liked ones and older untried ones', () => {
      const meals = library(60)
      const plans = [confirmed('last', '2026-08-03', meals.slice(0, 7).map(({ id }) => id))]
      const outcomes = liked(meals.slice(0, 7).map(({ id }) => id), 0)
      const slots = plan(buildWeeklyPlan({ ...base, meals: [...meals, meal('zz-new')], plans, outcomes } as Parameters<typeof buildWeeklyPlan>[0], '2026-08-24')).slots
      const added = slots.slice(0, 2).find((slot) => slot.mealId === 'zz-new')
      expect(added?.reasons).toContain('It has not been planned before, so it gets a turn.')
    })

    it('plans a weekly dinner every week, on the same night once it settles', () => {
      const cooked = weeks(14, [meal('tacos', { howOften: 'weekly' }), ...library(40)], liked)
      expect(cooked.map((ids) => ids.filter((id) => id === 'tacos').length)).toEqual(Array(14).fill(1))
      expect(new Set(cooked.slice(4).map((ids) => ids.indexOf('tacos'))).size).toBe(1)
    })

    it('still gives other dinners a turn when many are weekly', () => {
      const cooked = weeks(20, [...library(7).map((item) => ({ ...item, howOften: 'weekly' as const })), ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id) => meal(id))], liked)
      expect(new Set(cooked.flat()).size).toBe(19)
    })

    it('waits a month before planning a treat again, even in a small library', () => {
      for (const size of [4, 10, 40]) {
        const nights = weeks(25, [meal('steak', { howOften: 'treat' }), ...library(size)], liked).flat().flatMap((id, night) => id === 'steak' ? [night] : [])
        expect(nights.length).toBeGreaterThan(1)
        nights.slice(1).forEach((night, index) => expect(night - nights[index]).toBeGreaterThanOrEqual(30))
      }
    })

    describe('with the same quick, hands-off and takeout nights every week', () => {
      /** One letter a night: N normal, Q quick, H hands-off, T takeout. */
      const pattern = (nights: string, count: number, meals: ReturnType<typeof meal>[], recipes: Array<{ id: string; mealId: string; prepMinutes?: number; handsOffSlowCooker?: boolean }>, likes: (id: string) => boolean = () => true, action: 'fallback' | 'use' = 'fallback') => {
        const state = { ...base, meals, recipes, plans: [] as ReturnType<typeof confirmed>[], outcomes: [] as Outcome[] }
        return Array.from({ length: count }, (_, week) => {
          const start = addDays('2026-08-17', week * 7)
          const on = (kind: string) => [...nights].flatMap((night, day) => night === kind ? [addDays(start, day)] : [])
          const scheduleExceptions = [...on('Q').map((date) => ({ date, constrained: true })), ...on('H').map((date) => ({ date, handsOff: true }))]
          const { slots } = plan(buildWeeklyPlan({ ...state, household: { ...base.household, scheduleExceptions } }, start, action, on('T')))
          state.plans.push(confirmed(`week-${week}`, start, slots.map((slot) => slot.mealId || undefined)))
          state.outcomes.push(...liked(slots.filter((slot) => slot.kind === 'cook').map((slot) => slot.mealId), week).filter(({ mealId }) => likes(mealId)))
          return slots
        })
      }
      const named = (prefix: string, size: number, extra = {}) => Array.from({ length: size }, (_, index) => meal(`${prefix}${String(index).padStart(2, '0')}`, extra))
      const minutes = (meals: ReturnType<typeof meal>[], prepMinutes: number, extra = {}) => meals.map(({ id }) => ({ id: `${id}-r`, mealId: id, prepMinutes, ...extra }))
      const planned = (cooked: ReturnType<typeof pattern>) => new Set(cooked.flat().map((slot) => slot.mealId).filter(Boolean))

      it('gives slow dinners a turn beside ones that also cover the next night', () => {
        const [quick, batch, slow] = [named('q', 20), named('b', 3, { plannedLeftoverDinner: true }), named('s', 8)]
        const cooked = planned(pattern('QQQQQNN', 40, [...quick, ...batch, ...slow], [...minutes(quick, 10), ...minutes([...batch, ...slow], 50)]))
        expect([...cooked].filter((id) => id.startsWith('s'))).toHaveLength(8)
      })

      it('gives dinners with leftovers a turn when only the first and last nights are free', () => {
        const [quick, slow, batch] = [named('q', 20), named('s', 8), named('b', 4, { plannedLeftoverDinner: true })]
        const cooked = pattern('NQQQQQN', 60, [...quick, ...slow, ...batch], [...minutes(quick, 10), ...minutes([...slow, ...batch], 50)], (id) => !id.startsWith('b')).slice(30)
        expect([...planned(cooked)].filter((id) => id.startsWith('b'))).toHaveLength(4)
      })

      it('gives every slow-cooker dinner a turn on the only hands-off night', () => {
        const [quick, slow] = [named('q', 20), named('s', 8)]
        const cooked = planned(pattern('QQHQQQQ', 60, [...quick, ...slow], [...minutes(quick, 10), ...minutes(slow, 50, { handsOffSlowCooker: true })], (id) => id < 's04'))
        expect([...cooked].filter((id) => id.startsWith('s'))).toHaveLength(8)
      })

      it('shares the only normal night between a weekly dinner and the rest', () => {
        const [quick, slow] = [named('q', 20), named('s', 4)]
        const weekly = meal('w', { howOften: 'weekly' })
        const cooked = pattern('QQQQQQN', 30, [...quick, ...slow, weekly], [...minutes(quick, 10), ...minutes([...slow, weekly], 50)])
        expect(cooked.filter((slots) => slots[6].mealId === 'w').length).toBeGreaterThanOrEqual(10)
        expect(planned(cooked).size).toBe(25)
      })

      it.each(['NQQQQQN', 'QNQNQQQ', 'QQQQNNN', 'NNNNNNN'])('keeps a weekly dinner weekly on %s', (nights) => {
        const [quick, slow] = [named('q', 14), named('s', 12)]
        const weekly = meal('w', { howOften: 'weekly' })
        const cooked = pattern(nights, 40, [...quick, ...slow, weekly], [...minutes(quick, 10), ...minutes([...slow, weekly], 50)])
        expect(cooked.map((slots) => slots.filter((slot) => slot.mealId === 'w').length)).toEqual(Array(40).fill(1))
        expect(planned(cooked).size).toBe(27)
      })

      it.each([
        ['NNNNNNT', 2, 0], ['NNNNNTT', 1, 1], ['NNNNTTT', 1, 0], ['NNNNTTT', 0, 2], ['NNNNNNN', 2, 1], ['QQQNNNN', 1, 1], ['QQNNNNN', 1, 2], ['NNNHQQQ', 0, 2],
      ])('leaves nothing out on %s with %i weekly dinners that make leftovers and %i that do not', (nights, withLeftovers, without) => {
        const [quick, slow, batch] = [named('q', 8), named('s', 6), named('b', 3, { plannedLeftoverDinner: true })]
        const weekly = [...named('w', withLeftovers, { howOften: 'weekly', plannedLeftoverDinner: true }), ...named('x', without, { howOften: 'weekly' })]
        const cooked = pattern(nights, 78, [...quick, ...slow, ...batch, ...weekly], [...minutes(quick, 10), ...minutes([...slow, ...batch, ...weekly], 50)], (id) => !id.startsWith('s'))
        // The second half shows that nothing drops out later either.
        expect(planned(cooked.slice(39)).size).toBe(17 + weekly.length)
        for (const { id } of weekly) expect(cooked.filter((slots) => slots.some((slot) => slot.mealId === id)).length).toBeGreaterThanOrEqual(39)
      })

      it('leaves nothing out when an unfamiliar meal is used every week', () => {
        const [quick, slow, fresh, weekly] = [named('q', 8), named('s', 4), named('n', 4, { provisional: true }), named('w', 2, { howOften: 'weekly' })]
        const cooked = planned(pattern('NNNQQQQ', 60, [...quick, ...slow, ...fresh, ...weekly], [...minutes(quick, 10), ...minutes([...slow, ...fresh, ...weekly], 50)], (id) => !id.startsWith('n'), 'use'))
        expect(cooked.size).toBe(18)
      })

      it('leaves room for other dinners with leftovers beside a weekly one', () => {
        const [quick, slow, batch] = [named('q', 10), named('s', 4), named('b', 3, { plannedLeftoverDinner: true })]
        const weekly = meal('w', { howOften: 'weekly', plannedLeftoverDinner: true })
        const cooked = pattern('QQQQNNN', 60, [...quick, ...slow, ...batch, weekly], [...minutes(quick, 10), ...minutes([...slow, ...batch, weekly], 50)])
        expect(planned(cooked).size).toBe(18)
        expect(cooked.filter((slots) => slots.some((slot) => slot.mealId === 'w')).length).toBeGreaterThan(24)
      })

      it('does not use a quick treat when a slower dinner can provide the leftovers the next night', () => {
        const [quick, slow] = [named('q', 8), named('s', 20)]
        const [treat, batch] = [meal('steak', { plannedLeftoverDinner: true, howOften: 'treat' }), meal('batch', { plannedLeftoverDinner: true })]
        const nights = pattern('QNHNNNN', 20, [...quick, ...slow, treat, batch], [...minutes([...quick, treat], 10), ...minutes([...slow, batch], 50)]).flat().flatMap((slot, night) => slot.kind === 'cook' && slot.mealId === 'steak' ? [night] : [])
        nights.slice(1).forEach((night, index) => expect(night - nights[index]).toBeGreaterThanOrEqual(29))
      })

      it('does not use a treat for leftovers that another dinner can provide', () => {
        const meals = [...named('d', 30), meal('batch', { plannedLeftoverDinner: true }), meal('steak', { plannedLeftoverDinner: true, howOften: 'treat' })]
        const nights = pattern('NNNHNNN', 20, meals, []).flat().flatMap((slot, night) => slot.kind === 'cook' && slot.mealId === 'steak' ? [night] : [])
        nights.slice(1).forEach((night, index) => expect(night - nights[index]).toBeGreaterThanOrEqual(29))
      })
    })

    it('offers each unfamiliar meal in time when they are passed over', () => {
      const meals = [...library(20), ...['ua', 'ub', 'uc'].map((id) => meal(id, { provisional: true }))]
      const offered = [0, 2, 4, 6, 8, 10].map((week) => plan(buildWeeklyPlan({ ...base, meals }, addDays('2026-08-17', week * 7))).optional?.mealId)
      expect(new Set(offered)).toEqual(new Set(['ua', 'ub', 'uc']))
    })

    it('says a dinner is new only the first time it is in the week', () => {
      const reasons = plan(buildWeeklyPlan({ ...base, meals: library(3) }, '2026-08-17')).slots.map((slot) => slot.reasons.join(' '))
      expect(reasons.filter((text) => text.includes('Used again') && text.includes('not been planned before'))).toEqual([])
    })

    it('does not bring the same few liked dinners back every week in a small library', () => {
      const cooked = weeks(6, library(10), (ids, week) => liked(ids, week).filter(({ mealId }) => ['m005', 'm006'].includes(mealId))).flat()
      cooked.forEach((id, index) => expect(cooked.slice(index + 1, index + 7)).not.toContain(id))
    })

    it('repeats only what a small library makes necessary', () => {
      const [first, second] = weeks(2, library(10), liked)
      expect(second.slice(0, 3).filter((id) => first.includes(id))).toEqual([])
      expect(new Set(second).size).toBe(7)
      expect(second.slice(3).every((id) => first.includes(id))).toBe(true)
    })

    it('does not bring back a disliked dinner only because it has rested', () => {
      const meals = library(8)
      const outcomes = [{ id: 'no', mealId: 'm007', acceptance: 'rejected' as const }]
      const plans = [confirmed('last', '2026-08-10', meals.slice(0, 7).map(({ id }) => id))]
      const state = { ...base, meals, outcomes, plans }
      expect(cookingIds(plan(buildWeeklyPlan(state, '2026-08-17')))).not.toContain('m007')
    })

    it('starts the week with something other than the night before', () => {
      const state = { ...base, meals: [meal('strong'), meal('weak')], outcomes: [{ id: 'yes', mealId: 'strong', acceptance: 'accepted' as const }], plans: [confirmed('last', '2026-08-16', ['strong'])] }
      expect(plan(buildWeeklyPlan(state, '2026-08-17')).slots[0].mealId).toBe('weak')
    })

    it('counts the nearest confirmed dinner on either side, including leftovers', () => {
      const first = (plans: unknown[]) => plan(buildWeeklyPlan({ ...base, meals: library(8), plans } as Parameters<typeof buildWeeklyPlan>[0], '2026-08-17')).slots[0].mealId
      expect(first([confirmed('before', '2026-08-04', ['m000'])])).toBe('m001')
      expect(first([confirmed('leftovers', '2026-08-15', ['m000'], { leftoverLotIds: ['lot'] })])).toBe('m001')
      expect(first([confirmed('after', '2026-08-24', ['m000'])])).toBe('m001')
      expect(first([confirmed('eaten', '2026-08-17', ['m000'], { dinnerReadyAt: '2026-08-17T23:00:00.000Z' })])).toBe('m001')
    })

    it('ignores drafts, takeout, and an unfinished week being planned again', () => {
      const first = (plans: unknown[]) => plan(buildWeeklyPlan({ ...base, meals: library(8), plans } as Parameters<typeof buildWeeklyPlan>[0], '2026-08-17')).slots[0].mealId
      expect(first([{ ...confirmed('draft', '2026-08-10', ['m000']), confirmed: undefined }])).toBe('m000')
      expect(first([confirmed('takeout', '2026-08-10', [undefined])])).toBe('m000')
      expect(first([confirmed('same', '2026-08-17', ['m000'])])).toBe('m000')
    })

    it('still covers a hands-off night with leftovers from a dinner that has not rested', () => {
      const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-20', handsOff: true }] }, meals: [meal('chili', { plannedLeftoverDinner: true }), ...library(9)], plans: [confirmed('last', '2026-08-10', ['chili'])] }
      expect(plan(buildWeeklyPlan(state, '2026-08-17')).slots[3]).toMatchObject({ kind: 'leftover', mealId: 'chili' })
    })

    it('varies the other nights when every week needs leftovers for a hands-off night', () => {
      const meals = [meal('chili', { plannedLeftoverDinner: true }), ...library(60)]
      const plans: ReturnType<typeof confirmed>[] = []
      const others: string[] = []
      for (let week = 0; week < 6; week++) {
        const start = addDays('2026-08-17', week * 7)
        const { slots } = plan(buildWeeklyPlan({ ...base, meals, plans, household: { ...base.household, scheduleExceptions: [{ date: addDays(start, 3), handsOff: true }] } } as Parameters<typeof buildWeeklyPlan>[0], start))
        expect(slots[3]).toMatchObject({ kind: 'leftover', mealId: 'chili' })
        const rest = slots.filter((slot) => slot.mealId !== 'chili')
        expect(rest.flatMap((slot) => slot.reasons).join(' ')).not.toContain('sooner than usual')
        others.push(...rest.map((slot) => slot.mealId))
        plans.push(confirmed(`week-${week}`, start, slots.map((slot) => slot.mealId)))
      }
      expect(new Set(others).size).toBe(30)
    })

    it('varies the other nights when a quick night and a hands-off night both need leftovers', () => {
      const meals = [meal('chili', { plannedLeftoverDinner: true }), meal('stew', { plannedLeftoverDinner: true }), ...library(40)]
      const plans: ReturnType<typeof confirmed>[] = []
      const others: string[] = []
      for (let week = 0; week < 4; week++) {
        const start = addDays('2026-08-17', week * 7)
        const { slots } = plan(buildWeeklyPlan({ ...base, meals, plans, household: { ...base.household, scheduleExceptions: [{ date: addDays(start, 2), constrained: true }, { date: addDays(start, 4), handsOff: true }] } } as Parameters<typeof buildWeeklyPlan>[0], start))
        others.push(...slots.map((slot) => slot.mealId).filter((id) => id.startsWith('m')))
        plans.push(confirmed(`week-${week}`, start, slots.map((slot) => slot.mealId)))
      }
      expect(new Set(others).size).toBe(12)
    })

    it('saves the only leftovers for a quick night when a slow cooker covers the hands-off night', () => {
      const slow = ['slow1', 'slow2', 'slow3']
      const meals = [meal('chili', { plannedLeftoverDinner: true }), ...slow.map((id) => meal(id)), ...library(20)]
      const plans = [confirmed('before', '2026-08-10', ['chili'])]
      const others: string[] = []
      for (let week = 0; week < 3; week++) {
        const start = addDays('2026-08-17', week * 7)
        const { slots } = plan(buildWeeklyPlan({ ...base, meals, plans, recipes: slow.map((id) => ({ id: `${id}-r`, mealId: id, handsOffSlowCooker: true })), household: { ...base.household, scheduleExceptions: [{ date: addDays(start, 2), handsOff: true }, { date: addDays(start, 5), constrained: true }] } } as Parameters<typeof buildWeeklyPlan>[0], start))
        expect(slots[5]).toMatchObject({ kind: 'leftover', mealId: 'chili' })
        others.push(...slots.map((slot) => slot.mealId).filter((id) => id !== 'chili'))
        plans.push(confirmed(`week-${week}`, start, slots.map((slot) => slot.mealId)))
      }
      expect(new Set(others).size).toBe(15)
    })

    it('names the fallback that taking no action would plan', () => {
      const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-19', handsOff: true }, { date: '2026-08-23', handsOff: true }] }, meals: [meal('m0', { plannedLeftoverDinner: true }), meal('m1'), meal('m2', { provisional: true })] }
      for (const plans of [[], [confirmed('last', '2026-08-10', ['m0'])], [confirmed('last', '2026-08-10', ['m1'])]]) {
        const used = plan(buildWeeklyPlan({ ...state, plans } as Parameters<typeof buildWeeklyPlan>[0], '2026-08-17', 'use'))
        const noAction = plan(buildWeeklyPlan({ ...state, plans } as Parameters<typeof buildWeeklyPlan>[0], '2026-08-17'))
        expect(used.optional?.fallbackMealId).toBe(noAction.slots[0].mealId)
      }
    })

    it('does not repeat last night to avoid the next confirmed night', () => {
      const state = { ...base, meals: [meal('strong'), meal('weak')], plans: [confirmed('last', '2026-08-16', ['strong']), confirmed('next', '2026-08-24', ['weak'])] }
      const ids = plan(buildWeeklyPlan(state, '2026-08-17')).slots.map((slot) => slot.mealId)
      expect(ids.every((id, index) => id !== ids[index + 1])).toBe(true)
    })

    it('keeps the chosen unfamiliar meal and its fallback whatever was planned the night before', () => {
      const meals = [meal('f'), meal('g'), meal('new', { provisional: true })]
      const only = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', handsOff: true }] }, meals, recipes: ['f', 'new'].map((id) => ({ id: `${id}-r`, mealId: id, handsOffSlowCooker: true })), plans: [confirmed('last', '2026-08-16', ['f'])] }
      expect(plan(buildWeeklyPlan(only, '2026-08-17', 'use'))).toMatchObject({ optional: { mealId: 'new', fallbackMealId: 'f' }, slots: expect.arrayContaining([expect.objectContaining({ date: '2026-08-17', mealId: 'new' })]) })
      const again = { ...base, meals, plans: [confirmed('last', '2026-08-16', ['new'])] }
      const { slots } = plan(buildWeeklyPlan(again, '2026-08-17', 'use'))
      expect(slots[0].mealId).toBe('new')
      expect(slots[0].reasons.join(' ')).not.toContain('sooner than usual')
    })

    it('ends the week with something other than the next confirmed night', () => {
      const state = { ...base, meals: [meal('a'), meal('b'), meal('c')], plans: [confirmed('next', '2026-08-24', ['a'])] }
      expect(plan(buildWeeklyPlan(state, '2026-08-17')).slots[6].mealId).not.toBe('a')
    })

    it('offers a different unfamiliar meal after one was just planned', () => {
      const state = { ...base, meals: [meal('a'), meal('b'), meal('new-a', { provisional: true }), meal('new-b', { provisional: true })], plans: [confirmed('last', '2026-08-10', ['new-a'])] }
      expect(plan(buildWeeklyPlan(state, '2026-08-17')).optional?.mealId).toBe('new-b')
    })

    it('never leaves a night empty to avoid a repeat, and says why it repeats', () => {
      const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', handsOff: true }] }, meals: library(9), recipes: [{ id: 'slow', mealId: 'm000', handsOffSlowCooker: true }], plans: [confirmed('last', '2026-08-10', ['m000'])] }
      const { slots } = plan(buildWeeklyPlan(state, '2026-08-17'))
      expect(slots[0].mealId).toBe('m000')
      expect(slots[0].reasons).toContain('Comes back sooner than usual, because nothing better suited was available.')
      expect(slots[1].reasons).not.toContain('Comes back sooner than usual, because nothing better suited was available.')
    })
  })

  it('avoids adjacent cooking duplicates while allowing explicit leftover duplicates', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('leftover', { plannedLeftoverDinner: true }), meal('regular')] }, '2026-08-17'))
    expect(preview.slots.some((slot) => slot.leftoverFrom !== undefined)).toBe(true)
    expect(preview.slots.filter((slot) => slot.leftoverFrom !== undefined).every((slot) => slot.mealId === preview.slots[slot.leftoverFrom ?? 0].mealId)).toBe(true)
  })

  it('returns no-eligible only when capacity or eligibility prevents a complete plan', () => {
    const capacity = buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals: [meal('slow-a'), meal('slow-b')], recipes: [
      { id: 'slow-a-recipe', mealId: 'slow-a', prepMinutes: 20, cookMinutes: 30 },
      { id: 'slow-b-recipe', mealId: 'slow-b', prepMinutes: 20, cookMinutes: 30 },
    ] }, '2026-08-17')
    const inactive = buildWeeklyPlan({ ...base, meals: [meal('inactive-a', { active: false }), meal('inactive-b', { active: false })] }, '2026-08-17')
    const incompatible = buildWeeklyPlan({ ...base, meals: [meal('rejected-a', { safetyReview: 'rejected' }), meal('rejected-b', { safetyReview: 'rejected' })] }, '2026-08-17')

    expect(capacity).toMatchObject({ kind: 'plan' })
    expect(inactive).toMatchObject({ kind: 'no-eligible', excluded: expect.arrayContaining([expect.objectContaining({ reason: 'Meal is inactive.' })]) })
    expect(incompatible).toMatchObject({ kind: 'no-eligible', excluded: expect.arrayContaining([expect.objectContaining({ reason: 'Not compatible with household restrictions.' })]) })
  })

  it('identifies the date and capacity that blocks an otherwise eligible plan', () => {
    const preview = buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'hands-off', date: '2026-08-25', handsOff: true }] }, meals: [meal('first'), meal('second')] }, '2026-08-25')

    expect(preview).toMatchObject({ kind: 'no-eligible', blockedDates: [{ date: '2026-08-25', capacity: 'hands-off' }] })
  })

  it('returns guidance for unfamiliar meals without a familiar fallback', () => {
    expect(buildWeeklyPlan({ ...base, meals: [meal('new', { provisional: true })] }, '2026-08-17')).toMatchObject({ kind: 'guidance', nextStep: expect.stringContaining('familiar meal') })
  })

  it('uses timing from either supported meal-recipe association', () => {
    const state = (recipes: Array<{ id: string; mealId?: string; prepMinutes?: number; cookMinutes?: number }>, meals = [meal('a'), meal('b')]) => plan(buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ id: 'late', date: '2026-08-17', constrained: true }] }, meals, recipes }, '2026-08-17'))

    expect(state([{ id: 'a-r', mealId: 'a', prepMinutes: 10, cookMinutes: 10 }, { id: 'b-r', mealId: 'b', prepMinutes: 10, cookMinutes: 10 }]).slots[0].recipeId).toBe('a-r')
    expect(state([{ id: 'a-r', prepMinutes: 10, cookMinutes: 10 }, { id: 'b-r', prepMinutes: 10, cookMinutes: 10 }], [meal('a', { recipeIds: ['a-r'] }), meal('b', { recipeIds: ['b-r'] })]).slots[0].recipeId).toBe('a-r')
  })

  it('keeps recipe association order instead of sorting opaque IDs', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('a', { recipeIds: ['z-first', 'a-second'] }), meal('b')], recipes: [{ id: 'a-second', prepMinutes: 10 }, { id: 'z-first', prepMinutes: 20 }] }, '2026-08-17'))
    expect(preview.slots[0].recipeId).toBe('z-first')
  })

  it('uses effort evidence for the selected recipe version only', () => {
    const state = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', constrained: true }] }, meals: [meal('a', { recipeIds: ['a-fast', 'a-slow'] }), meal('b')], recipes: [{ id: 'a-fast', prepMinutes: 10 }, { id: 'a-slow', prepMinutes: 40 }, { id: 'b-r', mealId: 'b', prepMinutes: 20 }], outcomes: [{ mealId: 'a', recipeId: 'a-slow', activeEffortMinutes: 60 }] }
    expect(plan(buildWeeklyPlan(state, '2026-08-17')).slots[0]).toMatchObject({ mealId: 'a', recipeId: 'a-fast' })
  })

  it('uses active effort, not cook or elapsed time, for constrained fit', () => {
    const constrained = { ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', constrained: true }] }, meals: [meal('crockpot'), meal('quick')], recipes: [{ id: 'crockpot-r', mealId: 'crockpot', prepMinutes: 30, cookMinutes: 600 }, { id: 'quick-r', mealId: 'quick', prepMinutes: 10 }] }
    expect(plan(buildWeeklyPlan(constrained, '2026-08-17')).slots[0].mealId).toBe('crockpot')
    expect(plan(buildWeeklyPlan({ ...constrained, outcomes: [{ id: 'old', mealId: 'crockpot', recipeId: 'crockpot-r', activeEffortMinutes: 20 }, { id: 'fix', correctionOfOutcomeId: 'old', mealId: 'crockpot', recipeId: 'crockpot-r', activeEffortMinutes: 31 }] }, '2026-08-17')).slots[0].mealId).toBe('quick')
    expect(buildWeeklyPlan({ ...constrained, meals: [meal('crockpot'), meal('other')], recipes: [], outcomes: [{ id: 'elapsed', mealId: 'crockpot', cookingStartedAt: '2026-08-16T17:00:00.000Z', dinnerReadyAt: '2026-08-16T17:10:00.000Z' }] }, '2026-08-17')).toMatchObject({ kind: 'no-eligible' })
    expect(buildWeeklyPlan({ ...constrained, meals: [meal('unknown'), meal('other')], recipes: [{ id: 'unknown-r', mealId: 'unknown', cookMinutes: 1 }] }, '2026-08-17')).toMatchObject({ kind: 'no-eligible' })
    expect(buildWeeklyPlan({ ...constrained, meals: [meal('fractional'), meal('other')], outcomes: [{ mealId: 'fractional', activeEffortMinutes: 30 }, { mealId: 'fractional', activeEffortMinutes: 31 }] }, '2026-08-17')).toMatchObject({ kind: 'no-eligible' })
  })

  it('reserves one later leftover slot per selected source', () => {
    const preview = plan(buildWeeklyPlan({ ...base, household: { ...base.household, scheduleExceptions: [{ date: '2026-08-17', constrained: true }, { date: '2026-08-19', constrained: true }] }, meals: [meal('crockpot', { plannedLeftoverDinner: true }), meal('regular')], recipes: [{ id: 'crockpot-r', mealId: 'crockpot', prepMinutes: 30, cookMinutes: 600 }] }, '2026-08-17'))
    expect(preview.slots.slice(0, 3)).toMatchObject([{ date: '2026-08-17', mealId: 'crockpot' }, { date: '2026-08-18', mealId: 'regular' }, { date: '2026-08-19', mealId: 'crockpot', leftoverFrom: 0 }])
    expect(preview.slots[2].leftoverFrom).toBe(0)
  })

  it('gives every selected leftover source one distinct later target', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('a', { plannedLeftoverDinner: true }), meal('b', { plannedLeftoverDinner: true }), meal('c'), meal('d')] }, '2026-08-17'))
    const sources = preview.slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.leftoverFrom === undefined && (slot.mealId === 'a' || slot.mealId === 'b'))
    const targets = preview.slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.leftoverFrom !== undefined)

    expect(targets).toHaveLength(sources.length)
    expect(new Set(targets.map(({ index }) => index)).size).toBe(targets.length)
    sources.forEach(({ index }) => expect(targets.filter(({ slot }) => slot.leftoverFrom === index)).toHaveLength(1))
    targets.forEach(({ slot, index }) => expect(slot.leftoverFrom).toBeLessThan(index))
  })

  it('does not select a leftover source on the final day without a later target', () => {
    const preview = plan(buildWeeklyPlan({ ...base, meals: [meal('leftovers', { plannedLeftoverDinner: true }), meal('regular')] }, '2026-08-17'))

    expect(preview.slots.filter((slot) => slot.leftoverFrom === undefined).at(-1)?.mealId).toBe('regular')
  })
})
