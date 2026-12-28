import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { AppStateV4 } from './state/schema'
import { APP_STATE_STORAGE_KEY, createEmptyAppState } from './state/storage'
import { addMeal, addRestriction, dinnersToCheck, fillRecipe, go, openDinner, openRecipe } from './test/screens'

const saved = (): AppStateV4 => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY)!)
function start(change: (state: AppStateV4) => void) {
  const state = createEmptyAppState()
  change(state)
  localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
  return render(<App />)
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const names = () => [...document.querySelectorAll('.recipe-list .dinner-title')].map((item) => item.textContent)
const number = (index: number) => String(index).padStart(3, '0')

/** As large as a real imported library. */
const library = (state: AppStateV4) => {
  for (let index = 1; index <= 548; index += 1) {
    const [id, name] = [`r${index}`, `Dish ${number(index)}`]
    if (index <= 100) state.meals.push({ id: `m${index}`, name, active: index !== 100, recipeIds: [id] })
    state.recipes.push({ id, title: index === 7 ? 'Smoky pepper stew' : name, ingredients: ['1 cup beans'], category: index % 2 ? 'Dinner / Beans' : 'Dinner', ...(index <= 100 && { mealId: `m${index}` }) })
  }
}
const planned = (state: AppStateV4) => {
  state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
  state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-r'], safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
  state.recipes.push({ id: 'tacos-r', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup beans'], prepMinutes: 20 })
  state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'one', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-r' }, { id: 'two', date: '2026-08-18', mealId: 'soup' }] })
}

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/') })

describe('recipe library', () => {
  it('shows a large library a page at a time, without a control for every recipe', () => {
    start(library)
    go('Recipes')
    expect(names()).toHaveLength(30)
    expect(screen.getByText('Showing 30 of 99.')).toBeInTheDocument()
    expect(document.querySelectorAll('main button, main input, main select').length).toBeLessThan(45)
    click('Show more')
    expect(names()).toHaveLength(60)
    expect(screen.getByRole('button', { name: 'Dish 031' })).toHaveFocus()
  })

  it('searches meal names and recipe titles, and says when there are matches outside the list', () => {
    start(library)
    go('Recipes')
    type('Search recipes', 'stew SMOKY')
    expect(names()).toEqual(['Dish 007'])
    type('Search recipes', 'dish 100')
    expect(names()).toEqual([])
    click('Show 1 more match outside this list')
    expect(names()).toEqual(['Dish 100'])
    type('Search recipes', 'nothing like it')
    expect(screen.getByText('Nothing here matches.')).toBeInTheDocument()
    click('Clear search')
    expect(names()).toHaveLength(30)
  })

  it('points to recipes that are not part of a meal when there are no meals', () => {
    start((state) => { state.recipes.push({ id: 'loose', title: 'Loose stew', ingredients: ['1 cup beans'] }) })
    go('Recipes')
    expect(screen.getByText('Nothing in this list.')).toBeInTheDocument()
    click('Show 1 other entry outside this list')
    expect(names()).toEqual(['Loose stew'])
    expect(screen.getByLabelText('Search recipes')).toHaveFocus()
  })

  it('filters by what needs doing and by category', () => {
    start(library)
    go('Recipes')
    type('Show', 'removed')
    expect(names()).toEqual(['Dish 100'])
    type('Show', 'loose')
    expect(screen.getByText('Showing 30 of 448.')).toBeInTheDocument()
    type('Show', 'category:Beans')
    expect(names()[1]).toBe('Dish 003')
    addRestriction('Nuts')
    go('Recipes')
    type('Show', 'check')
    expect(screen.getByText('Showing 30 of 99.')).toBeInTheDocument()
  })

  it('returns to the same place in the list, also with the browser’s Back', async () => {
    start(library)
    go('Recipes')
    type('Search recipes', 'dish 04')
    click('Dish 042')
    expect(screen.getByRole('heading', { name: 'Dish 042', level: 1 })).toHaveFocus()
    click('All recipes')
    expect(screen.getByLabelText('Search recipes')).toHaveValue('dish 04')
    expect(screen.getByRole('button', { name: 'Dish 042' })).toHaveFocus()
    click('Dish 043')
    act(() => window.history.back())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dish 043' })).toHaveFocus())
  })

  it('explains an empty library and an address that leads nowhere', () => {
    window.history.replaceState(null, '', '/#recipes/meal/gone')
    start(() => undefined)
    expect(screen.getByText('That recipe isn’t in your library now.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a meal' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Search recipes')).not.toBeInTheDocument()
    addMeal('Tacos')
    addMeal('tacos')
    expect(screen.getByText('Another meal already has that name.')).toBeInTheDocument()
    expect(screen.getByLabelText('Meal name')).toHaveValue('tacos')
    expect(saved().meals).toHaveLength(1)
  })
})

describe('one meal', () => {
  it('names the planned dinners an ingredient change affects, and leaves history alone', () => {
    start((state) => { planned(state); state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' }) })
    fillRecipe('Tacos', { 'Ingredients, one per line': '1 cup beans\n1 cup peanuts' })
    click('Save changes')
    expect(screen.getByText(/Check its compatibility before planning it\. These dinners are marked in Plan: Monday, August 17\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit meal and recipe' })).toHaveFocus()
    expect(dinnersToCheck()).toHaveLength(1)
    expect(saved().plans[0].slots[0]).toMatchObject({ mealId: 'tacos', recipeId: 'tacos-r' })
  })

  it('keeps the keyboard in place when a button takes itself away', () => {
    start((state) => { planned(state); state.meals[0].recoveryMealIds = ['soup'] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    openRecipe('Tacos')
    click('Stop offering Soup')
    expect(document.getElementById('recovery-summary')).toHaveFocus()
    for (const name of ['Remove this meal', 'Put this meal back', 'Remove from this meal']) {
      click(name)
      expect(document.getElementById('edit-recipe')).toHaveFocus()
    }
  })

  it('ends an edit when Back leads to another recipe of the meal', async () => {
    start((state) => { planned(state); state.meals[0].recipeIds!.push('mild'); state.recipes.push({ id: 'mild', title: 'Mild tacos', mealId: 'tacos', ingredients: ['1 cup beans'] }) })
    openRecipe('Tacos')
    type('Recipe', 'mild')
    click('Edit meal and recipe')
    expect(screen.getByLabelText('Recipe title')).toHaveValue('Mild tacos')
    act(() => window.history.back())
    await waitFor(() => expect(screen.queryByLabelText('Recipe title')).not.toBeInTheDocument())
  })

  it('keeps a refusal when a backup with other restrictions is imported', async () => {
    start((state) => { planned(state); state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' }) })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const backup = createEmptyAppState()
    planned(backup)
    backup.meals[0].safetyReview = 'rejected'
    go('Household')
    fireEvent.change(screen.getByLabelText('Import backup'), { target: { files: [{ text: async () => JSON.stringify(backup) }] } })
    await screen.findByText('Backup imported.')
    expect(saved().meals.map((meal) => meal.safetyReview)).toEqual(['rejected', 'unknown'])
  })

  it('cancels an edit without saving', () => {
    start(planned)
    fillRecipe('Tacos', { 'Meal name': 'Fish tacos' })
    click('Cancel')
    expect(screen.getByRole('heading', { name: 'Tacos', level: 1 })).toBeInTheDocument()
    expect(saved().meals[0].name).toBe('Tacos')
  })

  it('clears the tick when what is being confirmed changes', () => {
    start((state) => { planned(state); state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' }); state.meals[0].safetyReview = 'unknown' })
    openRecipe('Tacos')
    fireEvent.click(screen.getByLabelText(/^I have checked this meal/))
    expect(screen.getByRole('button', { name: 'Confirm compatibility' })).toBeEnabled()
    click('Not compatible')
    expect(screen.getByRole('heading', { name: 'You marked this meal not compatible' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^I have checked this meal/)).not.toBeChecked()
  })

  it('says which dinners a removal affects, and removes nothing when declined', () => {
    start(planned)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    openRecipe('Tacos')
    click('Remove this meal')
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('These dinners will need a look in Plan: Monday, August 17.'))
    expect(saved().meals[0].active).toBe(true)
    confirm.mockReturnValue(true)
    click('Remove this meal')
    expect(saved()).toMatchObject({ meals: [{ id: 'tacos', active: false }, {}], recipes: [{ id: 'tacos-r' }] })
    expect(dinnersToCheck()).toHaveLength(1)
  })

  it('shows the larger batch that shopping buys', () => {
    start((state) => { planned(state); Object.assign(state.recipes[0], { ingredients: ['1 cup beans', 'salt to taste'], leftoverQuantityMultiplier: 2 }) })
    openRecipe('Tacos')
    expect(within(screen.getByRole('region', { name: 'Recipe: Tacos' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['2 cups beans', 'salt to taste · adjust by hand'])
  })

  it('opens from the dinner that uses it, and leads back to Plan', () => {
    start(planned)
    openDinner('one')
    click('Open the full recipe')
    expect(screen.getByRole('heading', { name: 'Tacos', level: 1 })).toHaveFocus()
    click('Open Monday, August 17 in Plan')
    expect(screen.getByRole('button', { name: /^Change dinner for Monday, August 17/ })).toHaveFocus()
  })
})

describe('household', () => {
  it('lists the planned dinners a restriction affects and opens each meal', () => {
    start(planned)
    addRestriction('Nuts')
    const alert = within(screen.getByRole('region', { name: '2 planned dinners need a compatibility check' }))
    expect(alert.getByText('Monday, August 17')).toBeInTheDocument()
    fireEvent.click(alert.getByRole('button', { name: 'Check Soup' }))
    expect(screen.getByRole('heading', { name: 'Soup', level: 1 })).toHaveFocus()
    expect(screen.getByText(/Nuts \(everyone\)/)).toBeInTheDocument()
  })

  it('keeps at least one diner, and refuses a name that is taken', () => {
    start(planned)
    const confirm = vi.spyOn(window, 'confirm')
    go('Household')
    click('Remove Ava from dinners')
    expect(screen.getByText('A household needs at least one diner. Add someone else first.')).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    type('Diner name', 'ava')
    click('Add diner')
    expect(screen.getByLabelText('Diner name')).toHaveValue('ava')
    expect(saved().household.diners).toHaveLength(1)
  })

  it('returns focus to the row after an edit is cancelled', () => {
    start((state) => { planned(state); state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' }) })
    go('Household')
    click('Edit Nuts')
    expect(screen.getByLabelText('Restriction')).toHaveFocus()
    click('Cancel')
    expect(screen.getByRole('button', { name: 'Edit Nuts' })).toHaveFocus()
    expect(saved().meals[0].safetyReview).toBe('approved')
  })
})
