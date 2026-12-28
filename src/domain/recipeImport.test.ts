import { describe, expect, it } from 'vitest'
import type { RecipeKeeperCandidate } from '../import/recipeKeeper'
import { appStateV4Schema, type AppStateV4 } from '../state/schema'
import { createEmptyAppState } from '../state/storage'
import { addImported, importRows, isDinner } from './recipeImport'

const recipe = (externalId: string, title: string, courses = ['Main Dish'], more: Partial<RecipeKeeperCandidate> = {}): RecipeKeeperCandidate => ({ externalId, title, courses, ingredients: ['1 onion'], ...more })
const ids = () => { let next = 0; return () => `id${next++}` }
const add = (state: AppStateV4, candidates: RecipeKeeperCandidate[], checked = false) => addImported(state, candidates, { checked, newId: ids() })

describe('Recipe Keeper dinners', () => {
  it.each([
    [['Main Dish'], true], [['Brunch', 'main dish'], true], [['Dinner'], true], [['Main Course'], true], [['Entrée'], true],
    [['Side Dish'], false], [['Dinner rolls'], false], [[], false],
  ])('reads %j as a dinner: %s', (courses, expected) => expect(isDinner(recipe('a', 'Dinner soup', courses, { category: 'Dinner party' }))).toBe(expected))

  it('leaves out saved recipes and says why a name is a problem', () => {
    const state = createEmptyAppState()
    state.recipes.push({ id: 'saved', title: 'Saved', externalId: 'saved' })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true }, { id: 'old', name: 'Old stew', active: false })
    const rows = importRows(state, [
      recipe('side', 'Chili', ['Side Dish']), recipe('none', 'Mystery', []), recipe('saved', 'Saved'), recipe('one', 'Chili'), recipe('two', ' chili'),
      recipe('tacos', 'tacos'), recipe('old', 'Old stew'), recipe('long', 'Long', undefined, { ingredients: Array(20).fill('x'.repeat(2000)) }),
    ])
    expect(rows.map((row) => [row.candidate.externalId, row.group, row.note?.kind, row.canAdd])).toEqual([
      ['one', 'dinner', undefined, true], ['two', 'dinner', 'repeat', true], ['tacos', 'dinner', 'same-meal', true], ['old', 'dinner', 'removed-meal', false], ['long', 'dinner', 'too-long', false],
      ['side', 'other', 'repeat', true], ['none', 'unmarked', undefined, true],
    ])
  })

  it('adds one meal for each name, joins meals that exist, and keeps long titles', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    const title = `${'x'.repeat(158)}🍲 stew`
    const { state: next, recipeIds, mealIds } = add(state, [recipe('one', 'Chili'), recipe('two', 'chili'), recipe('three', 'tacos'), recipe('four', title)], true)
    expect(appStateV4Schema.safeParse(next).success).toBe(true)
    expect(next.meals.map(({ name, safetyReview, recipeIds: own }) => [name, safetyReview, own?.length])).toEqual([['Tacos', 'unknown', 1], ['Chili', 'approved', 2], [`${'x'.repeat(158)}…`, 'approved', 1]])
    expect(next.recipes.map((item) => item.title)).toContain(title)
    expect(next.recipes.every((item) => item.mealId && !('courses' in item))).toBe(true)
    expect([recipeIds.length, mealIds.length]).toEqual([4, 3])
  })

  it('never calls a meal compatible without being told', () => {
    expect(add(createEmptyAppState(), [recipe('one', 'Chili')]).state.meals[0].safetyReview).toBe('unknown')
  })
})
