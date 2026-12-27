import { describe, expect, it } from 'vitest'
import { appStateV4Schema, type AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { dinerNameProblem, editRecipe, linkRecipe, recipeFields, removeDiner, removeRestriction, restoreDiner, saveRestriction, type RecipeFields } from './upkeep'

function household(): AppStateV4 {
  const state = createEmptyAppState()
  state.household.diners.push({ id: 'ava', name: 'Ava', active: true }, { id: 'ben', name: 'Ben', active: true })
  state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts', dinerId: 'ava' })
  state.meals.push(
    { id: 'chili', name: 'Chili', active: true, safetyReview: 'approved', plannedLeftoverDinner: true, recipeIds: ['chili-r', 'mild-r'] },
    { id: 'soup', name: 'Soup', active: true, safetyReview: 'rejected' },
  )
  state.recipes.push(
    { id: 'chili-r', title: 'Chili', mealId: 'chili', ingredients: ['1 cup beans'], prepMinutes: 20, servings: 4, leftoverQuantityMultiplier: 2 },
    { id: 'mild-r', title: 'Mild chili', mealId: 'chili', ingredients: ['1 cup beans'], leftoverQuantityMultiplier: 2 },
  )
  return state
}
const reviews = (state: AppStateV4) => state.meals.map((meal) => meal.safetyReview)

/** Edits the usual chili recipe, or a meal that has no recipe. */
function edit(state: AppStateV4, change: Partial<RecipeFields>, before = state, mealId = 'chili', recipeId: string | undefined = mealId === 'chili' ? 'chili-r' : undefined) {
  const base = recipeFields(before.meals.find((meal) => meal.id === mealId), before.recipes.find((recipe) => recipe.id === recipeId))
  return editRecipe(state, { mealId, recipeId }, base, { ...base, ...change }, 'new-r')
}
function saved(result: ReturnType<typeof edit>): AppStateV4 {
  if (result.kind !== 'saved') throw new Error(JSON.stringify(result))
  expect(appStateV4Schema.safeParse(result.state).error).toBeUndefined()
  return result.state
}

describe('diners and restrictions', () => {
  it('deletes a diner nobody recorded and keeps one who is on record', () => {
    const state = household()
    expect(removeDiner(state, 'ben').household.diners.map((diner) => diner.id)).toEqual(['ava'])
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'chili', expectedDinerIds: ['ben'] }] })
    const removed = removeDiner(state, 'ben')
    expect(removed.household.diners).toContainEqual({ id: 'ben', name: 'Ben', active: false })
    expect(dinerNameProblem(removed, 'ben ')).toContain('Add them back')
  })

  it('never relaxes a restriction when its diner is removed, and rechecks every meal when they return', () => {
    const removed = removeDiner(household(), 'ava')
    expect(removed.household.hardRestrictions).toEqual([{ id: 'nuts', label: 'Nuts' }])
    expect(reviews(removed)).toEqual(['approved', 'rejected'])
    expect(reviews(restoreDiner(removed, 'ava'))).toEqual(['unknown', 'unknown'])
  })

  it('clears confirmations when a restriction is added or changed, and only then', () => {
    const state = household()
    expect(saveRestriction(state, { id: 'nuts', label: ' Nuts ', dinerId: 'ava' })).toBe(state)
    expect(reviews(saveRestriction(state, { id: 'nuts', label: 'Nuts' }))).toEqual(['unknown', 'unknown'])
    expect(reviews(saveRestriction(state, { id: 'dairy', label: 'Dairy' }))).toEqual(['unknown', 'unknown'])
    expect(reviews(removeRestriction(state, 'nuts'))).toEqual(['approved', 'rejected'])
  })
})

describe('recipe edits', () => {
  it('writes only what changed', () => {
    const state = household()
    expect(saved(edit(state, {}))).toEqual(state)
    const next = saved(edit(state, { prep: '', makes: '6 bowls', method: ' Simmer \n\nServe' }))
    expect(next.recipes[0]).toEqual({ id: 'chili-r', title: 'Chili', mealId: 'chili', ingredients: ['1 cup beans'], leftoverQuantityMultiplier: 2, yield: '6 bowls', instructions: ['Simmer', 'Serve'] })
    expect(reviews(next)).toEqual(reviews(state))
  })

  it('asks for a new check when ingredients change, but keeps a refusal', () => {
    const state = household()
    expect(reviews(saved(edit(state, { ingredients: '1 cup beans\n1 onion' })))).toEqual(['unknown', 'rejected'])
    expect(reviews(saved(edit(state, { ingredients: '1 onion' }, state, 'soup')))).toEqual(['approved', 'rejected'])
  })

  it('gives a name-only meal a recipe once it has recipe details', () => {
    expect(saved(edit(household(), { name: 'Stew' }, undefined, 'soup')).recipes).toHaveLength(2)
    const next = saved(edit(household(), { name: 'Stew', prep: '15' }, undefined, 'soup'))
    expect(next.recipes[2]).toEqual({ id: 'new-r', title: 'Stew', mealId: 'soup', prepMinutes: 15 })
    expect(next.meals[1]).toMatchObject({ name: 'Stew', recipeIds: ['new-r'] })
  })

  it('returns every version to one batch when the meal stops making an extra dinner', () => {
    const next = saved(edit(household(), { leftovers: false }))
    expect(next.meals[0]).not.toHaveProperty('plannedLeftoverDinner')
    for (const recipe of next.recipes) expect(recipe).not.toHaveProperty('leftoverQuantityMultiplier')
  })

  it('explains what cannot be saved', () => {
    expect(edit(household(), { name: 'soup', title: ' ', prep: '1.5', cook: '10081', ingredients: '' })).toMatchObject({ kind: 'problems', problems: { name: expect.any(String), title: expect.any(String), prep: expect.any(String), cook: expect.any(String), ingredients: expect.any(String) } })
    expect(edit(household(), { slowCooker: true }, undefined, 'soup')).toMatchObject({ kind: 'problems', problems: { ingredients: expect.any(String) } })
  })

  it('keeps someone else’s change to another field, and refuses to overwrite the same one', () => {
    const before = household()
    const now = structuredClone(before)
    now.recipes[0].prepMinutes = 35
    expect(saved(edit(now, { cook: '40' }, before)).recipes[0]).toMatchObject({ prepMinutes: 35, cookMinutes: 40 })
    expect(edit(now, { prep: '25' }, before)).toEqual({ kind: 'changed-meanwhile', fields: ['prep'] })
    expect(saved(edit(now, { prep: '35' }, before)).recipes[0].prepMinutes).toBe(35)
  })
})

it('asks for a new check of both meals when a recipe moves', () => {
  const state = household()
  state.meals[1].safetyReview = 'approved'
  const moved = linkRecipe(state, 'mild-r', 'soup')
  expect(moved.meals.map((meal) => meal.recipeIds)).toEqual([['chili-r'], ['mild-r']])
  expect(reviews(moved)).toEqual(['unknown', 'unknown'])
  const loose = linkRecipe(moved, 'mild-r')
  expect(loose.meals[1]).not.toHaveProperty('recipeIds')
  expect(loose.recipes[1]).not.toHaveProperty('mealId')
})
