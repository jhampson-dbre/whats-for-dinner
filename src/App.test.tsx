import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import recipeFixture from './import/recipeKeeper.fixture.html?raw'
import { CanEdit } from './ui/canEdit'
import App from './App'
import { mealLearning } from './domain/learning'
import { classifyRecovery } from './domain/outcomes'
import { APP_STATE_STORAGE_KEY, createEmptyAppState, importAppState } from './state/storage'
import { addDiner, addMeal, addRestriction, changeDinner, chooseWeek, confirmCompatible, dinnerChoice, dinnerRow, dinnersToCheck, editRecipe, go, moveRecipe, openDinner, openRecipe, pickDinner, reviewImport, saveDinner } from './test/screens'

function backup(mealId: string) {
  const state = createEmptyAppState()
  state.meals.push({ id: mealId, name: 'Tacos', active: true })
  return JSON.stringify(state)
}

function openPlanRepair(planId = 'plan') {
  changeDinner(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY)!).plans.find((plan: { id: string }) => plan.id === planId).slots[0].id)
}

function openShopping(planId = 'plan') {
  go('Shop')
  chooseWeek(planId)
}

function openFailedLeftover(multiplier?: 1.5 | 2, recipe = true) {
  const state = createEmptyAppState()
  state.meals.push({ id: 'chili', name: 'Chili', active: true, plannedLeftoverDinner: true, ...(recipe && { recipeIds: ['chili-recipe'] }) }, { id: 'soup', name: 'Soup', active: true, recipeIds: ['soup-recipe'] })
  if (recipe) state.recipes.push({ id: 'chili-recipe', title: 'Chili', mealId: 'chili', ingredients: ['1 cup beans', 'salt to taste'], ...(multiplier && { leftoverQuantityMultiplier: multiplier }) })
  state.recipes.push({ id: 'soup-recipe', title: 'Soup', mealId: 'soup', ingredients: ['1 cup tomatoes'] })
  state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'chili', ...(recipe && { recipeId: 'chili-recipe' }), cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z', feedbackEligibleAt: '2026-08-17T18:30:00.000Z' }, { id: 'middle', date: '2026-08-18', mealId: 'soup', recipeId: 'soup-recipe' }, { id: 'dependent', date: '2026-08-19', mealId: 'chili', ...(recipe && { recipeId: 'chili-recipe' }), leftoverFromSlotId: 'source' }], repairRevisions: [{ id: '00000000-0000-0000-0000-000000000001', createdAt: '2026-08-17T00:00:00.000Z', slotId: 'middle', kind: 'takeout', takeoutContext: 'planned' }] } as never)
  localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const view = render(<App />)
  openDinner('source')
  fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
  const coverage = screen.getByLabelText('Leftover coverage')
  fireEvent.change(coverage, { target: { value: 'none' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
  return view
}

describe('backup import', () => {
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('replaces the document after confirmation and shows an unsaved write failure', async () => {
    localStorage.setItem(APP_STATE_STORAGE_KEY, backup('old-meal'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const originalSetItem = Storage.prototype.setItem
    let failWrites = false
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (failWrites) throw new Error('quota exceeded')
      return originalSetItem.call(this, key, value)
    })

    const { container } = render(<App />)
    go('Household')
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [{ text: () => Promise.resolve(backup('new-meal')) }] } })

    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      meals: [{ id: 'new-meal' }],
    }))
    expect(screen.getByRole('status')).toHaveTextContent('Backup imported.')

    failWrites = true
    fireEvent.change(input, { target: { files: [{ text: () => Promise.resolve(backup('unsaved-meal')) }] } })

    await waitFor(() => expect(screen.getByText('Changes are not saved locally.')).toBeInTheDocument())
    expect(screen.getByRole('status')).toHaveTextContent('Loaded but not saved locally.')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      meals: [{ id: 'new-meal' }],
    })
  })

  it('shows an imported list that was confirmed before trips were kept', async () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] }, { id: 'soup', name: 'Soup', active: true })
    state.recipes.push({ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: true, skippedIncompleteMealIds: ['soup'], items: [{ id: 'tacos-slot:0', label: '1 cup tomatoes', sourceLines: ['1 cup tomatoes'], mealIds: ['tacos'], perishable: true, availability: 'available' }] } } as never)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { container } = render(<App />)

    go('Household')
    fireEvent.change(container.querySelector('input[accept="application/json"]')!, { target: { files: [{ text: () => Promise.resolve(JSON.stringify(state)) }] } })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Backup imported.'))
    openShopping()
    expect(screen.getByLabelText('1 cup tomatoes')).toBeChecked()
    expect(screen.getByLabelText('1 cup tomatoes spoils soon')).toBeChecked()
    expect(screen.getByText('Shopping history (1)')).toBeInTheDocument()
    expect(screen.getByText('No ingredient list then: Soup.')).toBeInTheDocument()
  })

  it('keeps the current backup when reading an import file fails', async () => {
    localStorage.setItem(APP_STATE_STORAGE_KEY, backup('old-meal'))
    const { container } = render(<App />)
    go('Household')
    const input = container.querySelector('input[type="file"]') as HTMLInputElement

    fireEvent.change(input, { target: { files: [{ text: () => Promise.reject(new Error('read failed')) }] } })

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('That file is not a valid backup.'))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      meals: [{ id: 'old-meal' }],
    })
  })

  it('shows migrated V1 data as unsaved when its startup write fails', () => {
    const v1 = { ...createEmptyAppState(), schemaVersion: 1, meals: [{ id: 'old-meal', name: 'Tacos', active: true, provisional: true }] }
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(v1))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota exceeded') })

    render(<App />)

    expect(screen.getByText('Changes are not saved locally.')).toBeInTheDocument()
    go('Recipes')
    expect(screen.getByRole('button', { name: 'Tacos' })).toBeInTheDocument()
    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(JSON.stringify(v1))
  })

  it('keeps recovery visible when resetting malformed data cannot be saved', () => {
    localStorage.setItem(APP_STATE_STORAGE_KEY, '{broken')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota exceeded') })

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset saved data' }))

    expect(screen.getByRole('heading', { name: 'Saved data needs recovery' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Could not reset saved data locally.')
  })
})

describe('household onboarding and meal library', () => {
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('keeps a removed diner’s restriction for everyone, and asks for new checks once they are added back', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true }, { id: 'ben', name: 'Ben', active: true })
    state.household.hardRestrictions.push({ id: 'peanuts', label: 'Peanuts', dinerId: 'ava' })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'history', date: '2026-08-16', mealId: 'tacos', cookingStartedAt: '2026-08-16T17:00:00.000Z', dinnerReadyAt: '2026-08-16T17:25:00.000Z', feedbackEligibleAt: '2020-01-01T00:00:00.000Z', expectedDinerIds: ['ava'] }, { id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    const view = render(<App />)
    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Rename Ava' }))
    fireEvent.change(screen.getByLabelText('New name for Ava'), { target: { value: 'Avery' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Avery from dinners' }))
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('Peanuts will apply to everyone.'))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household).toMatchObject({ diners: [{ id: 'ava', name: 'Avery', active: false }, { id: 'ben', active: true }], hardRestrictions: [{ id: 'peanuts', label: 'Peanuts' }] })
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household.hardRestrictions[0]).not.toHaveProperty('dinerId')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[0].expectedDinerIds).toEqual(['ava'])
    openDinner('history')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    expect(screen.getByLabelText('Feedback for Avery')).toBeInTheDocument()
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
    view.unmount(); const reloaded = render(<App />)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Add Avery back' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual([expect.objectContaining({ safetyReview: 'unknown' })])
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
    reloaded.unmount(); const restored = render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Remove restriction Peanuts' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household.hardRestrictions).toEqual([])
    restored.unmount(); render(<App />)
    expect(screen.queryByRole('button', { name: 'Remove restriction Peanuts' })).not.toBeInTheDocument()
  })

  it('keeps a plan blocked when the diner with a restriction is removed, until the restriction is removed too', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true }, { id: 'ben', name: 'Ben', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    addRestriction('Peanuts', 'ava')
    expect(dinnersToCheck()).toHaveLength(1)
    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ava from dinners' }))
    // Nothing names this diner, so nothing is kept.
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household).toMatchObject({ diners: [{ id: 'ben' }], hardRestrictions: [{ label: 'Peanuts' }] })
    expect(dinnersToCheck()).toHaveLength(1)
    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Remove restriction Peanuts' }))

    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
  })

  it('onboards a diner and a diner restriction', () => {
    render(<App />)

    addDiner('Ava')
    addRestriction('Peanuts', screen.getByRole('option', { name: 'Ava' }).getAttribute('value')!)

    const restrictions = within(screen.getByRole('region', { name: 'Hard restrictions' }))
    expect(restrictions.getByText('Peanuts')).toBeInTheDocument()
    expect(restrictions.getByText('Applies to Ava')).toBeInTheDocument()
  })

  it('keeps a name-only meal ineligible with a restriction until compatibility is confirmed, and persists the choice', () => {
    render(<App />)
    addRestriction('Peanuts')
    addMeal('Tacos')

    expect(screen.getByText('No recipe yet')).toBeInTheDocument()
    expect(screen.getByText('Needs a check')).toBeInTheDocument()
    openRecipe('Tacos')
    expect(screen.getByRole('button', { name: 'Confirm compatibility' })).toBeDisabled()
    confirmCompatible('Tacos')
    expect(screen.getByText('Your household confirmed it is compatible')).toBeInTheDocument()

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      meals: [{ name: 'Tacos', active: true, safetyReview: 'approved' }],
    })
  })

  it('requires a new safety review when a hard restriction changes', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    const review = () => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals[0].safetyReview
    addRestriction('Peanuts')
    expect(review()).toBe('unknown')
    confirmCompatible('Tacos')
    expect(review()).toBe('approved')

    go('Household')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Peanuts' }))
    fireEvent.change(screen.getByLabelText('Restriction'), { target: { value: 'All nuts' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save restriction' }))
    expect(review()).toBe('unknown')
    go('Recipes')
    expect(screen.getByText('Needs a check')).toBeInTheDocument()
  })

  it('guides a small library, and removes and restores a meal', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    go('Recipes')
    expect(screen.getByText('For a useful first week, add 8 to 12 dinners your household already likes.')).toBeInTheDocument()
    addMeal('Soup')
    expect(screen.getByText(/^You have 1 meal\. For a useful first week/)).toBeInTheDocument()
    editRecipe('Soup', { 'Meal name': 'Tomato soup' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove this meal' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual([expect.objectContaining({ name: 'Tomato soup', active: false })])
    go('Recipes')
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'meals' } })
    expect(screen.queryByRole('button', { name: 'Tomato soup' })).not.toBeInTheDocument()
    openRecipe('Tomato soup')
    fireEvent.click(screen.getByRole('button', { name: 'Put this meal back' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual([expect.objectContaining({ name: 'Tomato soup', active: true })])
  })

  it('persists whether a meal intentionally covers one leftover dinner', () => {
    render(<App />)
    addMeal('Chili')
    editRecipe('Chili', { 'Makes one extra dinner to plan as leftovers': true })
    const saved = () => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved()).toMatchObject({ meals: [{ name: 'Chili', plannedLeftoverDinner: true }], recipes: [] })
    editRecipe('Chili', { 'Makes one extra dinner to plan as leftovers': false })
    expect(saved().meals[0]).not.toHaveProperty('plannedLeftoverDinner')
  })

  it.each([['a blank', '', 'Enter a meal name.'], ['an overlong', 'x'.repeat(161), 'Use a shorter name, up to 160 characters.'], ['another meal’s', ' chili ', 'Another meal already has that name.']])('does not save %s meal name', (_kind, name, problem) => {
    render(<App />)
    addMeal('Chili')
    addMeal('Soup')
    editRecipe('Soup', { 'Meal name': name, 'Hands-on minutes': '20' })

    const field = screen.getByLabelText('Meal name')
    expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(problem)
    expect(screen.getByLabelText('Hands-on minutes')).toHaveValue('20')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({ meals: [{ name: 'Chili' }, { name: 'Soup' }], recipes: [] })
  })

  it('restores committed onboarding and name-only meals after reload', () => {
    const view = render(<App />)
    addDiner('Ava')
    addMeal('Tacos')
    view.unmount()

    render(<App />)
    go('Household')
    expect(within(screen.getByRole('region', { name: 'Expected diners' })).getByText('Ava')).toBeInTheDocument()
    go('Recipes')
    expect(screen.getByRole('button', { name: 'Tacos' })).toBeInTheDocument()
  })

  it('shows a linked recipe separately and warns when its ingredients are incomplete', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-1', name: 'Soup', active: true, recipeIds: ['recipe-1'] })
    state.recipes.push({ id: 'recipe-1', title: 'Weeknight soup', mealId: 'meal-1' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openRecipe('Soup')
    expect(screen.getByText('Recipe: Weeknight soup')).toBeInTheDocument()
    expect(screen.getByText('No ingredient list, so shopping can’t include this recipe.')).toBeInTheDocument()
  })

  it('shows ingredient lines for linked recipes without inventing missing ingredients', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-1', name: 'Soup', active: true, recipeIds: ['recipe-1', 'recipe-2'] })
    state.recipes.push(
      { id: 'recipe-1', title: 'Weeknight soup', mealId: 'meal-1', ingredients: ['1 onion', '2 cups broth'] },
      { id: 'recipe-2', title: 'Mystery soup', mealId: 'meal-1' },
    )
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)

    openRecipe('Soup')
    const recipe = () => within(screen.getByRole('region', { name: /^Recipe: / }))
    expect(recipe().getAllByRole('listitem').map((item) => item.textContent)).toEqual(['1 onion', '2 cups broth'])
    fireEvent.change(screen.getByLabelText('Recipe'), { target: { value: 'recipe-2' } })
    expect(recipe().queryByRole('listitem')).not.toBeInTheDocument()
    expect(recipe().getByText('No ingredient list, so shopping can’t include this recipe.')).toBeInTheDocument()
  })

  it('resets imported meal approvals when imported restrictions differ', async () => {
    const current = createEmptyAppState()
    current.household.hardRestrictions.push({ id: 'restriction-current', label: 'Peanuts' })
    current.meals.push({ id: 'meal-current', name: 'Tacos', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(current))
    const imported = createEmptyAppState()
    imported.household.hardRestrictions.push({ id: 'restriction-imported', label: 'Dairy' })
    imported.meals.push({ id: 'meal-imported', name: 'Pasta', active: true, safetyReview: 'approved' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const { container } = render(<App />)
    go('Household')
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [{ text: () => Promise.resolve(JSON.stringify(imported)) }] } })

    go('Recipes')
    await waitFor(() => expect(screen.getByText('Needs a check')).toBeInTheDocument())
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      household: { hardRestrictions: [{ id: 'restriction-imported', label: 'Dairy' }] },
      meals: [{ name: 'Pasta', safetyReview: 'unknown' }],
    })
  })
})

describe('weekly planning', () => {
  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('keeps the seven-day preview out of AppStateV1 until confirmation, then restores it', () => {
    const state = createEmptyAppState()
    state.meals.push(
      { id: 'meal-a', name: 'Soup', active: true, safetyReview: 'approved' },
      { id: 'meal-b', name: 'Pasta', active: true, safetyReview: 'approved' },
    )
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByRole('heading', { name: 'Weekly plan preview' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots).toHaveLength(7)
    view.unmount()

    render(<App />)
    expect(screen.getByRole('heading', { name: '7 dinners' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Soup on Monday, August 17' })).toBeInTheDocument()
  })

  it('keeps storage and rendered plans unchanged when confirmation fails V3 validation', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-a', name: 'Soup', active: true, safetyReview: 'approved' }, { id: 'meal-b', name: 'Pasta', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-0000-0000-000000000000')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toEqual([])
    expect(screen.queryByRole('heading', { name: '7 dinners' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Changes are invalid and were not applied.')
  })

  it('clears a weekly preview when a committed household change invalidates it', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-a', name: 'Soup', active: true, safetyReview: 'approved' }, { id: 'meal-b', name: 'Tacos', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    addRestriction('Peanuts')

    go('Plan')
    expect(screen.queryByRole('heading', { name: 'Weekly plan preview' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm weekly plan' })).not.toBeInTheDocument()
  })

  it('clears a weekly preview when its week-start date changes', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-a', name: 'Soup', active: true, safetyReview: 'approved' }, { id: 'meal-b', name: 'Tacos', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByRole('heading', { name: 'Weekly plan preview' })).toBeInTheDocument()
    const weekStarts = screen.getByLabelText('Week starts') as HTMLInputElement
    fireEvent.change(weekStarts, { target: { value: weekStarts.value === '2026-08-24' ? '2026-08-31' : '2026-08-24' } })

    expect(screen.queryByRole('heading', { name: 'Weekly plan preview' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm weekly plan' })).not.toBeInTheDocument()
  })

  it('does not preview a plan without a week-start date', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true }, { id: 'tacos', name: 'Tacos', active: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '' } })

    expect(screen.getByRole('button', { name: 'Preview weekly plan' })).toBeDisabled()
  })

  it('leads an empty household to its first week, one step at a time', () => {
    render(<App />)
    const step = () => document.querySelector('[aria-current="step"]')
    expect(screen.getByRole('heading', { name: 'Plan your first week' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Preview weekly plan' })).not.toBeInTheDocument()
    go('Today')
    fireEvent.click(screen.getByRole('button', { name: 'Plan your first week' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add people' }))
    addDiner('Ava')
    expect(screen.getByText('First week, next: add at least two dinners you already make.')).toBeInTheDocument()
    addMeal('Soup')
    fireEvent.click(screen.getByRole('button', { name: 'See all steps' }))
    expect(step()).toHaveTextContent('1 dinner so far.')
    expect(screen.queryByRole('button', { name: 'Preview weekly plan' })).not.toBeInTheDocument()
    addMeal('Tacos')
    fireEvent.click(screen.getByRole('button', { name: 'Plan the week' }))
    expect(step()).toHaveTextContent('Choose seven dinners')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    expect(screen.getByRole('heading', { name: '7 dinners' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Plan your first week' })).not.toBeInTheDocument()
  })

  it('asks a household with a restriction to check two dinners before its first week', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'soup', name: 'Soup', active: true }, { id: 'tacos', name: 'Tacos', active: true }, { id: 'new', name: 'New', active: true, provisional: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    expect(screen.getByRole('button', { name: 'Preview weekly plan' })).toBeInTheDocument()
    addRestriction('Peanuts')
    go('Plan')
    expect(screen.queryByRole('button', { name: 'Preview weekly plan' })).not.toBeInTheDocument()
    expect(screen.getByText('0 of 2 dinners can be planned. At least two are needed.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Check dinners' }))
    expect(screen.getByLabelText('Show')).toHaveValue('check')
    confirmCompatible('Soup')
    confirmCompatible('Tacos')
    go('Plan')
    expect(screen.getByRole('button', { name: 'Preview weekly plan' })).toBeInTheDocument()
  })

  it('keeps the fallback selected when an optional meal cannot fit the first cooking night', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'late', date: '2026-08-17', constrained: true })
    state.meals.push(
      { id: 'fallback', name: 'Fallback', active: true, safetyReview: 'approved' },
      { id: 'backup', name: 'Backup', active: true, safetyReview: 'approved' },
      { id: 'new', name: 'New', active: true, provisional: true, safetyReview: 'approved' },
    )
    state.outcomes.push({ id: 'fallback-outcome', mealId: 'fallback', acceptance: 'accepted' })
    state.recipes.push({ id: 'fallback-recipe', title: 'Fallback', mealId: 'fallback', prepMinutes: 10, cookMinutes: 10 }, { id: 'backup-recipe', title: 'Backup', mealId: 'backup', prepMinutes: 10, cookMinutes: 10 }, { id: 'new-recipe', title: 'New', mealId: 'new', prepMinutes: 20, cookMinutes: 30 })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use this meal' }))

    expect(screen.getByText('Your chosen unfamiliar meal is in this preview.')).toBeInTheDocument()
  })

  it('shows and persists the actual scored fallback when IDs sort differently', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'late', date: '2026-08-17', constrained: true })
    state.meals.push({ id: 'a-slow', name: 'A slow', active: true, safetyReview: 'approved' }, { id: 'z-quick', name: 'Z quick', active: true, safetyReview: 'approved' }, { id: 'new', name: 'New', active: true, provisional: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'a-recipe', title: 'A slow', mealId: 'a-slow', prepMinutes: 20, cookMinutes: 30 }, { id: 'z-recipe', title: 'Z quick', mealId: 'z-quick', prepMinutes: 10, cookMinutes: 10 }, { id: 'new-recipe', title: 'New', mealId: 'new', prepMinutes: 20, cookMinutes: 30 })
    state.outcomes.push({ id: 'accepted', mealId: 'a-slow', acceptance: 'accepted' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByText(/No action keeps familiar fallback A slow/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Not for us' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].variants).toEqual([expect.objectContaining({ mealId: 'a-slow', label: 'Familiar fallback for optional unfamiliar meal' })])
  })

  it('makes a rejected provisional meal inactive when the weekly plan is confirmed', () => {
    const state = createEmptyAppState()
    state.meals.push(
      { id: 'fallback', name: 'Fallback', active: true, safetyReview: 'approved' },
      { id: 'backup', name: 'Backup', active: true, safetyReview: 'approved' },
      { id: 'new', name: 'New', active: true, provisional: true, safetyReview: 'approved' },
    )
    state.outcomes.push({ id: 'fallback-outcome', mealId: 'fallback', acceptance: 'accepted' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Not for us' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({ meals: expect.arrayContaining([expect.objectContaining({ id: 'new', active: false })]) })
  })

  it('records user-selected planned takeout as a takeout revision, not a planner meal', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'meal-a', name: 'Soup', active: true, safetyReview: 'approved' }, { id: 'meal-b', name: 'Pasta', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Plan takeout for Monday, August 17' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    const plan = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    expect(plan.slots).toContainEqual(expect.not.objectContaining({ mealId: expect.anything() }))
    expect(plan.repairRevisions).toEqual([expect.objectContaining({ kind: 'takeout', takeoutContext: 'planned' })])
  })

  it('keeps multiple user-selected takeout dates in an initial plan', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Plan takeout for Monday, August 17' }))
    fireEvent.click(screen.getByRole('button', { name: 'Plan takeout for Tuesday, August 18' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].repairRevisions).toEqual([
      expect.objectContaining({ kind: 'takeout', takeoutContext: 'planned' }),
      expect.objectContaining({ kind: 'takeout', takeoutContext: 'planned' }),
    ])
  })

  it('replaces an untouched overlapping week after confirmation', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos' })) } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(confirm).toHaveBeenCalledWith('Replace the existing untouched weekly plan(s)?')
    expect(saved.plans).toHaveLength(1)
    expect(saved.plans[0].slots.map((slot: { date: string }) => slot.date)).not.toContain('2026-08-23')
    expect(saved.plans[0].slots.map((slot: { date: string }) => slot.date)).toContain('2026-08-30')
  })

  it('replaces an untouched overlapping week with planned takeout configuration', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, ...(day !== '29' && { mealId: 'tacos' }) })), repairRevisions: [{ id: 'planned-takeout', createdAt: '2026-08-23T12:00:00.000Z', slotId: 'legacy-29', kind: 'takeout', takeoutContext: 'planned' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(confirm).toHaveBeenCalledWith('Replace the existing untouched weekly plan(s)? Planned takeout choices will also be replaced.')
    expect(saved.plans).toHaveLength(1)
    expect(saved.plans[0]).not.toMatchObject({ id: 'legacy' })
    expect(saved.plans[0].slots.map((slot: { date: string }) => slot.date)).toContain('2026-08-30')
  })

  it('keeps an overlapping week with a non-planned repair revision on the repair path', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos' })), repairRevisions: [{ id: 'repair', createdAt: '2026-08-23T12:00:00.000Z', slotId: 'legacy-23', kind: 'recovery' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(confirm).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toEqual([expect.objectContaining({ id: 'legacy' })])
  })

  it.each(['leftoverLotIds', 'leftoverDependencyIds'] as const)('keeps an overlapping week with slot %s evidence on the repair path', (field) => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.leftoverLots.push({ id: 'reserved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos', ...(day === '24' && { [field]: ['reserved'] }) })) } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(confirm).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toEqual([expect.objectContaining({ id: 'legacy' })])
  })

  it.each([false, true])('keeps the 100-plan limit when an overlap is %sprotected', (protectedPlan) => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos' })), ...(protectedPlan && { shopping: { confirmedAt: '2026-08-23T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [] } }) } as never, ...Array.from({ length: 99 }, (_, index) => ({ id: `other-${index}`, confirmed: true, slots: [{ id: `other-slot-${index}`, date: '2026-07-01', mealId: 'soup' }] })) as never[])
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.plans).toHaveLength(100)
    expect(saved.plans.some((plan: { id: string }) => plan.id === 'legacy')).toBe(protectedPlan)
    expect(confirm).toHaveBeenCalledTimes(protectedPlan ? 0 : 1)
  })

  it('keeps an untouched overlapping week and preview when replacement is cancelled', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos' })) } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toEqual([expect.objectContaining({ id: 'legacy' })])
    expect(screen.getByRole('heading', { name: 'Weekly plan preview' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Weekly plan replacement was cancelled.')
  })

  it('keeps an overlapping week with cooking or durable repair evidence on the repair path', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'legacy', confirmed: true, slots: ['23', '24', '25', '26', '27', '28', '29'].map((day) => ({ id: `legacy-${day}`, date: `2026-08-${day}`, mealId: 'tacos', ...(day === '23' && { cookingStartedAt: '2026-08-23T17:00:00.000Z' }) })), repairRevisions: [{ id: 'legacy-repair', createdAt: '2026-08-24T17:00:00.000Z', slotId: 'legacy-24', kind: 'takeout', takeoutContext: 'planned' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(confirm).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans).toEqual([expect.objectContaining({ id: 'legacy' })])
    expect(screen.getByRole('status')).toHaveTextContent('Some of these dates already have a confirmed dinner, so nothing was confirmed.')
  })

  it('requires explicit selection when an overlapping confirmed plan is protected', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'first', confirmed: true, slots: [{ id: 'first-slot', date: '2026-08-17', mealId: 'tacos' }] }, { id: 'second', confirmed: true, slots: [{ id: 'second-slot', date: '2026-08-17', mealId: 'soup' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [] } } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(screen.getByRole('status')).toHaveTextContent('Some of these dates already have a confirmed dinner, so nothing was confirmed.')
    expect(screen.getByRole('button', { name: 'Open Tacos on Monday, August 17' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save this change' })).not.toBeInTheDocument()
  })

  it('marks review only after a planning-relevant change, not cooking', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Tacos' }))
    expect(dinnersToCheck()).toHaveLength(0)
    addRestriction('Peanuts')
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeDisabled()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeDisabled()
  })

  it.each([
    ['unknown', undefined],
    ['slow', 31],
  ] as const)('persists constrained-night review when hands-on effort is %s', (_label, prepMinutes) => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'late', date: '2026-08-17', constrained: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos', prepMinutes })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
  })

  it('does not review a valid meal-linked recipe fallback', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
  })

  it('uses a meal recipeIds fallback after reload', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved', recipeIds: ['recipe'] })
    state.recipes.push({ id: 'recipe', title: 'Tacos' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
  })

  it('persists unavailable-shopping review using a meal-linked recipe fallback', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ label: '1 cup tomatoes', sourceLines: ['1 cup tomatoes'], mealIds: ['tacos'], perishable: false, availability: 'unavailable' }] } } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
  })

  it('keeps a slow planned-leftover target ready-capable on a constrained night after reload', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'late', date: '2026-08-18', constrained: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos', prepMinutes: 31 })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'tacos', recipeId: 'recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' }, { id: 'target', date: '2026-08-18', mealId: 'tacos', recipeId: 'recipe', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeEnabled()
    view.unmount(); render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeEnabled()
  })

  it('keeps a planned-leftover target ready-capable when its source ingredient is unavailable', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'tacos', recipeId: 'recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' }, { id: 'target', date: '2026-08-18', mealId: 'tacos', recipeId: 'recipe', leftoverFromSlotId: 'source' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ label: '1 cup tomatoes', sourceLines: ['1 cup tomatoes'], mealIds: ['tacos'], perishable: false, availability: 'unavailable' }] } } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeEnabled()
    view.unmount(); render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeEnabled()
  })

  it('continues to block a planned-leftover target when its meal is unsafe', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'rejected' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'tacos' }, { id: 'target', date: '2026-08-18', mealId: 'tacos', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeDisabled()
    view.unmount(); render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeDisabled()
  })

  it.each([
    ['unforeseeable-disruption', 'accepted', 'successful'],
    ['predictable-planning-or-acceptance-failure', 'accepted', 'unsuccessful'],
    ['planned', 'rejected', 'unsuccessful'],
  ] as const)('classifies repair takeout with %s and %s feedback as %s', (takeoutContext, acceptance, result) => {
    expect(classifyRecovery({ repairKind: 'takeout', takeoutContext, acceptance })).toBe(result)
  })

  it('does not mark an unrelated confirmed plan after a name-only meal edit', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'tacos-plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }] }, { id: 'soup-plan', confirmed: true, slots: [{ id: 'soup-slot', date: '2026-08-18', mealId: 'soup' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    editRecipe('Tacos', { 'Meal name': 'Tuesday tacos' })

    expect(dinnersToCheck()).toHaveLength(0)
  })

  it('does not mark an existing plan for review when confirming a non-overlapping plan', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'old', confirmed: true, slots: [{ id: 'old-slot', date: '2026-08-10', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(dinnersToCheck()).toHaveLength(0)
  })

  it('lets either end of a planned leftover link become takeout', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'mon', date: '2026-08-17', constrained: true }, { id: 'wed', date: '2026-08-19', constrained: true })
    state.meals.push({ id: 'crockpot', name: 'Crockpot', active: true, safetyReview: 'approved', plannedLeftoverDinner: true }, { id: 'regular', name: 'Regular', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'crockpot-r', title: 'Crockpot', mealId: 'crockpot', prepMinutes: 30, cookMinutes: 600 })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    const source = screen.getByRole('button', { name: 'Plan takeout for Monday, August 17' })
    const target = screen.getByRole('button', { name: 'Plan takeout for Wednesday, August 19' })
    expect(source).toBeEnabled()
    expect(target).toBeEnabled()
    fireEvent.click(source)
    expect(screen.getByRole('button', { name: /^Use planned meal/ })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /^Use planned meal/ }))
    fireEvent.click(target)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    const slots = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots
    const takeout = slots.find((slot: { date: string }) => slot.date === '2026-08-19')
    expect(takeout.mealId).toBeUndefined()
    expect(slots.some((slot: { leftoverFromSlotId?: string }) => slot.leftoverFromSlotId === takeout.id)).toBe(false)
  })

  it('records dependent leftover recovery separately from a source takeout repair', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-08-17T17:00:00.000Z') })
    const state = createEmptyAppState()
    state.meals.push({ id: 'source', name: 'Source', active: true, safetyReview: 'approved' }, { id: 'replacement', name: 'Replacement', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'source', cookingStartedAt: '2026-08-17T17:00:00.000Z' }, { id: 'dependent', date: '2026-08-18', mealId: 'source', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('source')
    pickDinner('Takeout')
    saveDinner()

    const plan = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    expect(plan.slots.find((slot: { id: string }) => slot.id === 'source')).not.toHaveProperty('cookingStartedAt')
    expect(plan.slots.find((slot: { id: string }) => slot.id === 'dependent').leftoverFromSlotId).toBeUndefined()
    expect(plan.repairRevisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ slotId: 'source', kind: 'takeout' }),
      expect.objectContaining({ slotId: 'dependent', kind: 'recovery', reason: 'replan' }),
    ]))
  })

  it('starts a new week with its own shopping list', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' }, { id: 'pasta', name: 'Pasta', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'old', confirmed: true, slots: [{ id: 'old-slot', date: '2026-08-10', mealId: 'soup' }], shopping: { confirmedAt: '2026-08-10T00:00:00.000Z', partial: true, skippedIncompleteMealIds: ['soup'], items: [] } } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    go('Shop')
    expect(screen.getByText('Some meals have no ingredient list')).toBeInTheDocument()
    expect(screen.queryByText(/Shopping history/)).not.toBeInTheDocument()
    chooseWeek('old')
    expect(screen.getByText('Shopping history (1)')).toBeInTheDocument()
  })

})

describe('shopping and repair', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers() })

  it('shows incomplete groceries, records an unavailable item, and applies a selected repair only after confirmation', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] }, { id: 'soup', name: 'Soup', active: true, recipeIds: ['soup-recipe'] })
    state.recipes.push({ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] }, { id: 'soup-recipe', title: 'Soup', mealId: 'soup' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup', recipeId: 'soup-recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    openShopping()
    expect(screen.getByText(/Tuesday: Soup\. Check what these need yourself/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mark 1 cup tomatoes unavailable' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    const { shopping } = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    expect(shopping.items).toEqual([expect.objectContaining({ label: '1 cup tomatoes', sourceSlotIds: ['tacos-slot'], mealIds: ['tacos'], availability: 'unavailable' })])
    expect(shopping.trips).toEqual([expect.objectContaining({ incompleteMealIds: ['soup'], unavailableItemIds: [shopping.items[0].id] })])
    expect(screen.getByRole('status')).toHaveTextContent('Shopping trip recorded.')
    openPlanRepair()
    pickDinner(/^Soup/)
    expect(screen.getByText('Monday, August 17: Tacos → Soup')).toBeInTheDocument()
    saveDinner()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[0].mealId).toBe('soup')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[1].mealId).toBe('soup')
  })

  it('uses the explicitly selected plan for shopping and invalidates a repair preview on local availability changes', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-r'] }, { id: 'soup', name: 'Soup', active: true, recipeIds: ['soup-r'] })
    state.recipes.push({ id: 'tacos-r', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] }, { id: 'soup-r', title: 'Soup', mealId: 'soup', ingredients: ['1 cup beans'] })
    state.plans.push({ id: 'old', confirmed: true, slots: [{ id: 'old-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-r' }] }, { id: 'new', confirmed: true, slots: [{ id: 'new-slot', date: '2026-08-18', mealId: 'soup', recipeId: 'soup-r' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    openShopping('old')
    fireEvent.click(screen.getByRole('button', { name: 'Mark 1 cup tomatoes unavailable' }))
    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'old').shopping.items[0].availability).toBe('unavailable')
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'new').shopping).toBeUndefined()

    openPlanRepair('new')
    pickDinner('Takeout')
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeEnabled()
    openShopping('old')
    fireEvent.click(screen.getByRole('button', { name: 'Undo unavailable for 1 cup tomatoes' }))
    dinnerRow('new-slot')
    go('Plan')
    expect(screen.queryByRole('button', { name: 'Save this change' })).not.toBeInTheDocument()
  })

  it('keeps a trip recorded after its dinner was cooked', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['recipe'] })
    state.recipes.push({ id: 'recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state)); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />); openShopping()
    fireEvent.click(screen.getByLabelText('1 cup tomatoes'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    const { shopping } = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Tacos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Tacos' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].shopping).toEqual(shopping)
    openShopping()
    expect(screen.getByText('Shopping history (1)')).toBeInTheDocument()
  })

  it('routes an aligned shared unavailable item to all affected slots for review', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'a', name: 'A', active: true, recipeIds: ['ra'] }, { id: 'b', name: 'B', active: true, recipeIds: ['rb'] })
    state.recipes.push({ id: 'ra', title: 'A', mealId: 'a', ingredients: ['1 cup tomatoes'] }, { id: 'rb', title: 'B', mealId: 'b', ingredients: ['1 cups tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'a-slot', date: '2026-08-17', mealId: 'a', recipeId: 'ra' }, { id: 'b-slot', date: '2026-08-18', mealId: 'b', recipeId: 'rb' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state)); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />); openShopping(); fireEvent.click(screen.getByRole('button', { name: 'Mark 2 cups tomatoes unavailable' }))
    expect(screen.getAllByRole('button', { name: /^Change dinner for/ })).toHaveLength(2)
    expect(dinnersToCheck()).toHaveLength(2)
  })

  it('links a distinct recovery meal and exposes it to plan repair', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true }, { id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openRecipe('Tacos')
    fireEvent.change(screen.getByLabelText('Recovery meal'), { target: { value: 'soup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add recovery meal' }))
    openPlanRepair()
    expect(dinnerChoice('Soup')?.closest('optgroup')).toHaveAttribute('label', 'Backup meals')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals.find((meal: { id: string }) => meal.id === 'tacos').recoveryMealIds).toEqual(['soup'])
  })

  it('saves a selected shared adaptation recipe and exposes it for repair', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-normal', 'tacos-simple'] }, { id: 'soup', name: 'Soup', active: true })
    state.recipes.push({ id: 'tacos-normal', title: 'Tacos', mealId: 'tacos' }, { id: 'tacos-simple', title: 'Simple tacos', mealId: 'tacos' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-normal' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openRecipe('Tacos')
    fireEvent.change(screen.getByLabelText('Adaptation recipe'), { target: { value: 'tacos-simple' } })
    fireEvent.change(screen.getByLabelText('Diner'), { target: { value: 'ava' } })
    fireEvent.change(screen.getByLabelText('Issue'), { target: { value: 'Too spicy' } })
    fireEvent.change(screen.getByLabelText('Name for this version'), { target: { value: 'Mild version' } })
    ;['Solves the issue', 'One coordinated cooking session', 'No second entree', 'No unplanned non-staple protein', 'No separate timeline', 'No needless extra effort'].forEach((label) => fireEvent.click(screen.getByLabelText(label)))
    fireEvent.click(screen.getByRole('button', { name: 'Add shared adaptation' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals.find((meal: { id: string }) => meal.id === 'tacos').adaptations).toEqual([expect.objectContaining({ recipeId: 'tacos-simple' })])
    openPlanRepair()
    expect(dinnerChoice('Mild version')?.closest('optgroup')).toHaveAttribute('label', 'A simpler version')
  })

  it('plans and confirms the selected adaptation recipe for an optional meal', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'fallback', name: 'Fallback', active: true, safetyReview: 'approved' }, { id: 'other', name: 'Other', active: true, safetyReview: 'approved' }, { id: 'new', name: 'New', active: true, provisional: true, safetyReview: 'approved', recipeIds: ['new-normal', 'new-adapted'] })
    state.recipes.push({ id: 'new-normal', title: 'New normal', mealId: 'new' }, { id: 'new-adapted', title: 'New adapted', mealId: 'new' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openRecipe('New')
    fireEvent.change(screen.getByLabelText('Adaptation recipe'), { target: { value: 'new-adapted' } })
    fireEvent.change(screen.getByLabelText('Diner'), { target: { value: 'ava' } })
    fireEvent.change(screen.getByLabelText('Issue'), { target: { value: 'Too spicy' } })
    fireEvent.change(screen.getByLabelText('Name for this version'), { target: { value: 'Mild version' } })
    ;['Solves the issue', 'One coordinated cooking session', 'No second entree', 'No unplanned non-staple protein', 'No separate timeline', 'No needless extra effort'].forEach((label) => fireEvent.click(screen.getByLabelText(label)))
    fireEvent.click(screen.getByRole('button', { name: 'Add shared adaptation' }))
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Make it work for us' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[0]).toMatchObject({ mealId: 'new', recipeId: 'new-adapted', scoreReasons: expect.arrayContaining(['Uses shared adaptation with New adapted.']) })
    openRecipe('New')
    expect(screen.getByText('Mild version: Too spicy (Ava)')).toBeInTheDocument()
  })

  it('does not add recovery links beyond the meal limit', () => {
    const state = createEmptyAppState()
    const recoveryMealIds = Array.from({ length: 50 }, (_, index) => `recovery-${index}`)
    state.meals.push(
      { id: 'tacos', name: 'Tacos', active: true, recoveryMealIds },
      { id: 'soup', name: 'Soup', active: true },
      ...recoveryMealIds.map((id) => ({ id, name: id, active: true })),
    )
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openRecipe('Tacos')
    expect(screen.getByText('That is the most there can be.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Recovery meal')).not.toBeInTheDocument()

    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals.find((meal: { id: string }) => meal.id === 'tacos').recoveryMealIds).toEqual(recoveryMealIds)
  })

  it('keeps the list open after a trip, across a reload', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] })
    state.recipes.push({ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes', '2 cups beans'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const first = render(<App />)
    openShopping()
    fireEvent.click(screen.getByLabelText('1 cup tomatoes'))
    fireEvent.click(screen.getByLabelText('1 cup tomatoes spoils soon'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    first.unmount()
    render(<App />)
    expect(screen.getByLabelText('1 cup tomatoes')).toBeChecked()
    expect(screen.getByLabelText('1 cup tomatoes spoils soon')).toBeChecked()
    expect(screen.getByText('Trip 1 is recorded. 1 item is still to get.')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('2 cups beans'))
    expect(screen.getByText('Your list has changed since the last trip. Confirm again when this trip is done.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm this trip too' }))
    expect(screen.getByText('Shopping history (2)')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].shopping.trips).toHaveLength(2)
  })

  it('does not record a trip that is not confirmed', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] })
    state.recipes.push({ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<App />)
    openShopping()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].shopping).toBeUndefined()
  })

  it('requires acknowledgement before replacing a meal with confirmed perishables', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'], recoveryMealIds: ['soup'] }, { id: 'soup', name: 'Soup', active: true })
    state.recipes.push({ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }], shopping: { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'tacos-slot:0', label: '1 cup tomatoes', sourceLines: ['1 cup tomatoes'], mealIds: ['tacos'], perishable: true, availability: 'available' }] } } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openPlanRepair()
    pickDinner('Soup')
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/fresh food you already bought may not be used/))
    saveDinner()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].repairRevisions[0]).toMatchObject({ kind: 'recovery', perishableDisposition: 'acknowledged-preservation-risk' })
  })

  it('omits swaps when either unfinished slot participates in planned leftovers', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true }, { id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup', leftoverFromSlotId: 'tacos-slot' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openPlanRepair()
    expect(dinnerChoice(/^Swap/)).toBeNull()
  })

  const relyOnMonday = (change: (state: ReturnType<typeof createEmptyAppState>) => void = () => {}) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-08-17T15:00:00.000Z') })
    const state = createEmptyAppState()
    for (const [id, name] of [['tacos', 'Tacos'], ['soup', 'Soup'], ['pasta', 'Pasta'], ['chili', 'Chili']]) {
      state.meals.push({ id, name, active: true, recipeIds: [`${id}-recipe`], ...(id === 'chili' && { plannedLeftoverDinner: true }) })
      state.recipes.push({ id: `${id}-recipe`, title: name, mealId: id, prepMinutes: 20, ingredients: [`1 cup ${id} base`] })
    }
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'mon', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe' }, { id: 'tue', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'mon' }, { id: 'wed', date: '2026-08-19', mealId: 'soup', recipeId: 'soup-recipe' }] })
    change(state)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    changeDinner('mon')
  }
  const tuesday = () => screen.getByLabelText<HTMLSelectElement>('New dinner for Tuesday, August 18')

  it('lets the household choose what replaces lost leftovers before anything is saved', () => {
    relyOnMonday()
    expect(screen.queryByLabelText('New dinner for Tuesday, August 18')).not.toBeInTheDocument()
    pickDinner('Tacos')
    expect(screen.getByRole('group', { name: 'A night that relied on this dinner’s leftovers' })).toContainElement(tuesday())
    expect([...tuesday().options].map((option) => option.text)).toEqual(['Choose a dinner', 'Cook Chili', 'Pasta', 'Tacos (also Monday)', 'Soup (also Wednesday)', 'Takeout'])
    expect(screen.getByText('Tuesday, August 18: Chili leftovers → Cook Chili')).toBeInTheDocument()

    fireEvent.change(tuesday(), { target: { value: 'meal:pasta' } })
    expect(screen.getByText('Tuesday, August 18: Chili leftovers → Pasta')).toBeInTheDocument()
    expect(screen.getByText('Add 1 cup pasta base')).toBeInTheDocument()
    // The pick stays when Monday's dinner is chosen again.
    pickDinner('Takeout')
    expect(tuesday()).toHaveValue('meal:pasta')
    const reason = screen.getByLabelText<HTMLSelectElement>('What led to takeout? (optional)')
    expect([...reason.options].map((option) => option.text)).toEqual(['Not sure', 'We planned it', 'Something unexpected came up', 'The plan didn’t fit the time, effort, or people'])
    fireEvent.change(reason, { target: { value: 'planned' } })
    expect(tuesday()).toHaveValue('meal:pasta')
    expect(screen.queryByText('Add 1 cup tacos base')).not.toBeInTheDocument()
    saveDinner()

    const [plan] = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans
    expect(plan.slots.map((slot: { mealId?: string }) => slot.mealId)).toEqual([undefined, 'pasta', 'soup'])
    expect(plan.slots[1]).not.toHaveProperty('leftoverFromSlotId')
    expect(plan.repairRevisions).toEqual([expect.objectContaining({ slotId: 'mon', kind: 'takeout', takeoutContext: 'planned' }), expect.objectContaining({ slotId: 'tue', kind: 'recovery', reason: 'replan' })])
    expect(screen.getByRole('status')).toHaveTextContent('Dinner changed.')
  })

  it('waits for an answer when nothing suitable can be chosen for the household', () => {
    relyOnMonday((state) => { state.household.scheduleExceptions.push({ id: 'tuesday', date: '2026-08-18', handsOff: true }) })
    pickDinner('Tacos')
    expect(tuesday()).toHaveValue('')
    expect(screen.getByText(/^None of your meals fit Tuesday\. Choose takeout/)).toBeInTheDocument()
    expect(screen.getByText('Choose a dinner for Tuesday to see what will change.')).toBeInTheDocument()
    expect(screen.queryByText('What will change')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeDisabled()
    fireEvent.change(tuesday(), { target: { value: 'takeout' } })
    expect(screen.queryByLabelText(/^What led to takeout/)).not.toBeInTheDocument()
    saveDinner()
    const [plan] = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans
    expect(plan.slots[1]).not.toHaveProperty('mealId')
    expect(plan.repairRevisions[1]).toMatchObject({ slotId: 'tue', kind: 'takeout', takeoutContext: 'planned' })
  })

  it('asks again about bought fresh food when the other night’s dinner is changed', () => {
    relyOnMonday((state) => { state.plans[0].shopping = { confirmedAt: '2026-08-16T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'mon:0', label: '1 cup chili base', sourceLines: ['1 cup chili base'], sourceSlotIds: ['mon'], mealIds: ['chili'], perishable: true, availability: 'available' }] } })
    pickDinner('Tacos')
    // Chili moves to Tuesday, so what was bought for it is still used.
    const fresh = () => screen.queryByLabelText(/fresh food you already bought may not be used/)
    expect(fresh()).not.toBeInTheDocument()
    fireEvent.change(tuesday(), { target: { value: 'meal:pasta' } })
    fireEvent.click(fresh()!)
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeEnabled()
    fireEvent.change(tuesday(), { target: { value: 'takeout' } })
    expect(fresh()).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeDisabled()
  })

  const savedState = () => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
  const byId = (items: Array<{ id: string }>, id: string) => items.find((item) => item.id === id) as Record<string, unknown>
  const failedReview = () => within(screen.getByRole('region', { name: 'Replace Wednesday’s leftovers' }))

  it('moves from a shortfall report to an explained review and saves both choices together', () => {
    openFailedLeftover()
    expect(screen.getByRole('heading', { name: 'Replace Wednesday’s leftovers' })).toHaveFocus()
    const review = failedReview()
    expect(review.getByText(/Monday’s Chili didn’t make the extra dinner planned for Wednesday, August 19/)).toBeInTheDocument()
    expect([...(review.getByLabelText('New dinner for Wednesday') as HTMLSelectElement).options].map((option) => option.text)).toEqual(['Choose a dinner', 'Soup (also Tuesday)', 'Takeout'])
    expect(review.getByLabelText('New dinner for Wednesday')).toHaveValue('')
    expect(review.getByRole('button', { name: 'Save both choices' })).toBeDisabled()
    fireEvent.change(review.getByLabelText('New dinner for Wednesday'), { target: { value: 'meal:soup' } })
    expect(review.getByRole('button', { name: 'Save both choices' })).toBeDisabled()
    fireEvent.click(review.getByLabelText(/Cook 1.5x the recipe/))
    expect(review.getByText('Wednesday, August 19: Chili leftovers → Soup')).toBeInTheDocument()
    expect(review.getByText('1 cup beans → 1.5 cups beans')).toBeInTheDocument()
    expect(review.getByText('salt to taste (adjust by hand)')).toBeInTheDocument()
    expect(review.getByText('Change 1 cup tomatoes to 2 cups tomatoes')).toBeInTheDocument()
    expect(savedState().recipes[0]).not.toHaveProperty('leftoverQuantityMultiplier')

    fireEvent.click(review.getByRole('button', { name: 'Save both choices' }))
    const saved = savedState()
    expect(byId(saved.recipes, 'chili-recipe').leftoverQuantityMultiplier).toBe(1.5)
    expect(byId(saved.meals, 'chili').plannedLeftoverDinner).toBe(true)
    expect(byId(saved.plans[0].slots, 'dependent')).toMatchObject({ mealId: 'soup', recipeId: 'soup-recipe' })
    expect(byId(saved.plans[0].slots, 'dependent')).not.toHaveProperty('leftoverFromSlotId')
    expect(byId(saved.plans[0].slots, 'source')).toMatchObject({ mealId: 'chili', dinnerReadyAt: '2026-08-17T18:00:00.000Z' })
    expect(saved.outcomes).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Both choices saved.')
    expect(screen.queryByRole('heading', { name: /Replace Wednesday/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Replace missing leftovers' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change dinner for Wednesday, August 19' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-09-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(document.querySelector('.weekly-plan-preview')).toHaveTextContent('leftovers')
  })

  it.each([[1.5, true, ['Stop planning leftovers from it', 'Cook 2x the recipe and keep planning leftovers']], [2, true, ['Stop planning leftovers from it']], [undefined, false, ['Stop planning leftovers from it']]] as const)('offers only permitted future batches for multiplier %s', (multiplier, recipe, choices) => {
    openFailedLeftover(multiplier, recipe)
    expect(failedReview().getAllByRole('radio').map((radio) => radio.parentElement?.textContent?.trim())).toEqual(choices)
  })

  it('lets the household decide later without stranding the dinner, then reopens the same review', () => {
    openFailedLeftover()
    const before = localStorage.getItem(APP_STATE_STORAGE_KEY)
    fireEvent.click(failedReview().getByRole('button', { name: 'Decide later' }))
    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(before)
    expect(screen.queryByRole('heading', { name: /Replace Wednesday/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change dinner for Wednesday, August 19' })).toHaveFocus()
    expect(within(dinnerRow('dependent')).getByText('The dinner before this didn’t leave enough. Choose another dinner.')).toBeInTheDocument()
    openDinner('dependent')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Chili' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Plans changed? Show me options' }))
    expect(screen.getByRole('heading', { name: 'Replace Wednesday’s leftovers' })).toHaveFocus()

    fireEvent.click(failedReview().getByRole('button', { name: 'Decide later' }))
    changeDinner('dependent')
    expect(failedReview().getByRole('button', { name: 'Save both choices' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save this change' })).not.toBeInTheDocument()
  })

  it('saves takeout with its optional reason and stops leftover planning', () => {
    openFailedLeftover(1.5)
    const review = failedReview()
    fireEvent.change(review.getByLabelText('New dinner for Wednesday'), { target: { value: 'takeout' } })
    fireEvent.click(review.getByLabelText('Stop planning leftovers from it'))
    fireEvent.change(review.getByLabelText('What led to takeout? (optional)'), { target: { value: 'unforeseeable-disruption' } })
    fireEvent.click(review.getByRole('button', { name: 'Save both choices' }))
    const saved = savedState()
    expect(byId(saved.meals, 'chili')).not.toHaveProperty('plannedLeftoverDinner')
    expect(byId(saved.recipes, 'chili-recipe')).not.toHaveProperty('leftoverQuantityMultiplier')
    expect(byId(saved.plans[0].slots, 'dependent')).not.toHaveProperty('mealId')
    expect(saved.plans[0].repairRevisions.at(-1)).toMatchObject({ slotId: 'dependent', kind: 'takeout', takeoutContext: 'unforeseeable-disruption' })
  })

  it('returns to the feedback when there were enough leftovers after all', () => {
    openFailedLeftover()
    fireEvent.click(failedReview().getByRole('button', { name: 'There were enough leftovers' }))
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(screen.queryByRole('heading', { name: /Replace Wednesday/ })).not.toBeInTheDocument()
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('dependent')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Chili' })).toBeEnabled()
  })

  it('unblocks the dinner when a shortfall is corrected after reload', () => {
    openFailedLeftover().unmount()
    render(<App />)
    fireEvent.click(failedReview().getByRole('button', { name: 'There were enough leftovers' }))
    expect(screen.getByRole('heading', { name: 'Dinner feedback' })).toHaveFocus()
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('dependent')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Chili' })).toBeEnabled()
  })

  it('explains malformed leftover links instead of crashing', () => {
    openFailedLeftover(undefined, false).unmount()
    const state = savedState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans[0].slots.push({ id: 'second', date: '2026-08-20', mealId: 'chili', leftoverFromSlotId: 'source' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    expect(failedReview().getByText('Repair malformed leftover links before replanning.')).toBeInTheDocument()
    expect(failedReview().getByRole('button', { name: 'Save all choices' })).toBeDisabled()
  })

  it('does not claim the choices were saved when storage fails', () => {
    openFailedLeftover(2)
    fireEvent.change(failedReview().getByLabelText('New dinner for Wednesday'), { target: { value: 'takeout' } })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    fireEvent.click(failedReview().getByRole('button', { name: 'Save both choices' }))
    expect(screen.getByRole('status')).toHaveTextContent('Both choices applied but not saved locally.')
  })

  it('asks about bought fresh food, and replaces other dinners that relied on the meal in the same save', () => {
    openFailedLeftover(1.5).unmount()
    const state = savedState()
    state.plans[0].slots.push({ id: 'thu', date: '2026-08-20', mealId: 'chili', recipeId: 'chili-recipe' }, { id: 'fri', date: '2026-08-21', mealId: 'chili', recipeId: 'chili-recipe', leftoverFromSlotId: 'thu' })
    state.plans[0].shopping = { confirmedAt: '2026-08-17T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'thu:0', label: '1.5 cups beans', sourceLines: ['1 cup beans'], sourceSlotIds: ['thu'], mealIds: ['chili'], perishable: true, availability: 'available' }] }
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    fireEvent.change(failedReview().getByLabelText('New dinner for Wednesday'), { target: { value: 'takeout' } })
    fireEvent.click(failedReview().getByLabelText('Stop planning leftovers from it'))
    const friday = failedReview().getByLabelText('What happened on Friday, August 21? It wasn’t recorded')
    expect(friday).toHaveValue('takeout')
    fireEvent.change(failedReview().getByLabelText('What led to takeout on Friday, August 21? (optional)'), { target: { value: 'unforeseeable-disruption' } })
    expect(failedReview().getByLabelText('What led to takeout on Friday, August 21? (optional)')).toHaveValue('unforeseeable-disruption')
    fireEvent.change(friday, { target: { value: 'meal:soup' } })
    expect(failedReview().getByText('Friday, August 21: Chili leftovers → Soup')).toBeInTheDocument()
    expect(failedReview().getByRole('button', { name: 'Save all choices' })).toBeDisabled()
    fireEvent.click(failedReview().getByLabelText(/Some fresh food you already bought may not be used: 1.5 cups beans/))
    fireEvent.click(failedReview().getByRole('button', { name: 'Save all choices' }))

    expect(screen.getByRole('status')).toHaveTextContent('All choices saved. The dinners are replaced.')
    const saved = savedState()
    expect(byId(saved.meals, 'chili')).not.toHaveProperty('plannedLeftoverDinner')
    expect(byId(saved.plans[0].slots, 'fri')).toMatchObject({ mealId: 'soup' })
    expect(byId(saved.plans[0].slots, 'fri')).not.toHaveProperty('leftoverFromSlotId')
    expect(screen.queryByRole('button', { name: 'Review needed' })).not.toBeInTheDocument()
  })

  it('keeps the review and storage unchanged when the complete candidate is invalid', () => {
    openFailedLeftover()
    fireEvent.change(failedReview().getByLabelText('New dinner for Wednesday'), { target: { value: 'takeout' } })
    fireEvent.click(failedReview().getByLabelText(/Cook 1.5x the recipe/))
    const savedBefore = localStorage.getItem(APP_STATE_STORAGE_KEY)
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-0000-0000-000000000001')
    fireEvent.click(failedReview().getByRole('button', { name: 'Save both choices' }))
    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(savedBefore)
    expect(failedReview().getByLabelText(/Cook 1.5x the recipe/)).toBeChecked()
    expect(screen.getByRole('status')).toHaveTextContent('Changes are invalid and were not applied.')
  })

  it('clears the choices when the household changes under an open review', () => {
    openFailedLeftover()
    fireEvent.change(failedReview().getByLabelText('New dinner for Wednesday'), { target: { value: 'meal:soup' } })
    fireEvent.click(failedReview().getByLabelText(/Cook 2x the recipe/))
    openRecipe('Soup')
    fireEvent.click(screen.getByRole('button', { name: 'Remove this meal' }))
    go('Plan')
    expect(failedReview().getByLabelText('New dinner for Wednesday')).toHaveValue('')
    expect(failedReview().getByText(/No household dinner fits Wednesday/)).toBeInTheDocument()
    expect(failedReview().getByRole('button', { name: 'Save both choices' })).toBeDisabled()
  })

  it('reopens an unfinished repair after reload and suppresses only its future reservation', () => {
    const first = openFailedLeftover()
    first.unmount()
    render(<App />)
    expect(failedReview().getByRole('button', { name: 'Save both choices' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Replace Wednesday’s leftovers' })).not.toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-09-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(document.querySelector('.weekly-plan-preview')).not.toHaveTextContent('leftovers')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    expect(savedState().plans.at(-1).slots.every((slot: { leftoverFromSlotId?: string }) => slot.leftoverFromSlotId === undefined)).toBe(true)
  })

  it('suppresses every unresolved source and advances to the older prompt after resolving the latest', () => {
    const first = openFailedLeftover()
    first.unmount()
    const state = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    state.meals.push({ id: 'other', name: 'Other', active: true, plannedLeftoverDinner: true })
    state.plans.push({ id: 'other-plan', confirmed: true, slots: [{ id: 'other-source', date: '2026-08-20', mealId: 'other', cookingStartedAt: '2026-08-20T17:00:00.000Z', dinnerReadyAt: '2026-08-20T18:00:00.000Z' }, { id: 'other-dependent', date: '2026-08-21', mealId: 'other', leftoverFromSlotId: 'other-source' }] })
    state.outcomes.push({ id: '00000000-0000-0000-0000-000000000099', planId: 'other-plan', planSlotId: 'other-source', mealId: 'other', recordedAt: '2026-08-20T19:00:00.000Z', acceptance: 'unknown', personFeedback: [], leftoverCoverage: 'none', recoveryClassification: 'none' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state)); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    const friday = within(screen.getByRole('region', { name: 'Replace Friday’s leftovers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Plan another week' }))
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-09-01' } }); fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(document.querySelector('.weekly-plan-preview')).not.toHaveTextContent('leftovers')
    fireEvent.change(friday.getByLabelText('New dinner for Friday'), { target: { value: 'takeout' } })
    fireEvent.click(friday.getByRole('button', { name: 'Save both choices' }))
    expect(screen.getByRole('heading', { name: 'Replace Wednesday’s leftovers' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Another dinner is missing its leftovers.')
  })

  it('clears a repair preview after another persisted change', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true }, { id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openPlanRepair()
    pickDinner('Swap with Tuesday’s Soup')
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeEnabled()
    editRecipe('Tacos', { 'Meal name': 'Tacos tonight' })
    go('Plan')
    expect(screen.queryByText('What will change')).not.toBeInTheDocument()
  })

  it('allows a valid swap after compatibility is reconfirmed', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    addRestriction('Peanuts')
    expect(dinnersToCheck()).toHaveLength(2)
    confirmCompatible('Tacos')
    confirmCompatible('Soup')
    openPlanRepair()
    pickDinner('Swap with Tuesday’s Soup')
    saveDinner()

    expect(dinnersToCheck()).toHaveLength(0)
  })

  it('keeps a repair preview, notices, storage, and rendered plan unchanged when repair confirmation fails V3 validation', () => {
    const duplicateId = '00000000-0000-0000-0000-000000000001'
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, safetyReview: 'approved' }, { id: 'soup', name: 'Soup', active: true, safetyReview: 'approved' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }, { id: 'soup-slot', date: '2026-08-18', mealId: 'soup' }], repairRevisions: [{ id: duplicateId, createdAt: '2026-08-17T00:00:00.000Z', slotId: 'tacos-slot', kind: 'swap' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    addRestriction('Peanuts')
    confirmCompatible('Tacos')
    confirmCompatible('Soup')
    const savedBeforeRepair = localStorage.getItem(APP_STATE_STORAGE_KEY)
    openPlanRepair()
    pickDinner('Swap with Tuesday’s Soup')
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(duplicateId)
    saveDinner()

    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(savedBeforeRepair)
    expect(screen.getByRole('button', { name: 'Open Tacos on Monday, August 17' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save this change' })).toBeEnabled()
    expect(document.querySelector('.row-issue')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Changes are invalid and were not applied.')
    expect(screen.getByRole('status')).not.toHaveTextContent('Dinner changed.')
  })

  it('reserves a one-dinner leftover lot only when its repair is confirmed', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'earlier', confirmed: true, slots: [{ id: 'cooked', date: '2026-08-15', mealId: 'tacos', dinnerReadyAt: '2026-08-15T18:00:00.000Z' }] } as never, { id: 'plan', confirmed: true, slots: [{ id: 'tacos-slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    state.leftoverLots.push({ id: 'lot', sourcePlanId: 'earlier', sourceSlotId: 'cooked', sourceMealId: 'tacos', dinnerCoverage: 'one', active: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    openPlanRepair()
    pickDinner('Tacos from Saturday, August 15')
    expect(screen.getByText('Monday, August 17: Tacos → Tacos leftovers')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').leftoverLots[0]).toMatchObject({ active: true })
    saveDinner()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').leftoverLots[0]).toMatchObject({ active: true })
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('tacos-slot')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeEnabled()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[1].repairRevisions).toHaveLength(1)
    openPlanRepair()
    expect(dinnerChoice(/from Saturday, August 15/)).toBeNull()
  })
})

describe('Recipe Keeper import', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

  it('keeps state unchanged until confirmation, then saves a new meal with unknown safety', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    localStorage.setItem(APP_STATE_STORAGE_KEY, backup('old-meal'))
    render(<App />)
    await reviewImport(zipSync({ 'recipes.html': strToU8(recipeFixture), 'images/ignored.jpg': strToU8('image') }), 'Weeknight Soup')

    expect(screen.getByText(/^Dinner \/ Soup · .*2 ingredients$/)).toBeInTheDocument()
    expect(screen.getByLabelText('New to our household')).not.toBeChecked()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({ meals: [{ id: 'old-meal' }], recipes: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))

    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({
      meals: expect.arrayContaining([expect.objectContaining({ name: 'Weeknight Soup', safetyReview: 'unknown' })]),
      recipes: expect.arrayContaining([expect.objectContaining({ title: 'Weeknight Soup', externalId: 'rk-1', source: { provider: 'Recipe Keeper', reference: 'Family notes' } })]),
    }))
  })

  it('marks an opted-in new meal unfamiliar and preserves an existing meal familiarity for recipe versions', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = createEmptyAppState()
    state.meals.push({ id: 'familiar', name: 'Existing dinner', active: true, provisional: false })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    const bytes = zipSync({ 'recipes.html': strToU8(recipeFixture) })
    const secondBytes = zipSync({ 'recipes.html': strToU8(recipeFixture.replace('rk-1', 'rk-2')) })
    await reviewImport(secondBytes, 'Weeknight Soup')
    fireEvent.click(screen.getByLabelText('New to our household'))
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Weeknight Soup', provisional: true })])))

    await reviewImport(bytes, 'Weeknight Soup')
    fireEvent.click(screen.getByLabelText('Add as a version of an existing meal'))
    fireEvent.change(screen.getByLabelText('Existing meal'), { target: { value: 'familiar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'familiar', provisional: false, safetyReview: 'unknown' })])))
  })

  it('does not carry the unfamiliar opt-in from one candidate to another', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    const second = recipeFixture.replace('rk-1', 'rk-2').replace('Weeknight Soup', 'Quick Pasta')
    const bytes = zipSync({ 'recipes.html': strToU8(recipeFixture.replace('</body>', `${second}</body>`)) })
    await reviewImport(bytes, 'Weeknight Soup')
    fireEvent.click(screen.getByLabelText('New to our household'))
    fireEvent.click(screen.getByRole('button', { name: 'Back to the file' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review Quick Pasta' }))
    expect(screen.getByLabelText('New to our household')).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Quick Pasta' })])))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').meals.find((meal: { name: string }) => meal.name === 'Quick Pasta')).not.toHaveProperty('provisional')
  })

  it('lists only the recipes that are not saved yet, and searches them', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<App />)
    const secondRecipe = recipeFixture
      .replace('rk-1', 'rk-2')
      .replace('Weeknight Soup', 'Hidden Salad')
    const thirdRecipe = recipeFixture
      .replace('rk-1', 'rk-3')
      .replace('Weeknight Soup', 'Quick Pasta')
    const bytes = zipSync({ 'recipes.html': strToU8(recipeFixture.replace('</body>', `${secondRecipe}${thirdRecipe}</body>`)) })
    await reviewImport(bytes, 'Weeknight Soup')
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    expect(screen.queryByRole('button', { name: 'Review Weeknight Soup' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search this file'), { target: { value: 'pasta' } })
    expect(screen.queryByRole('button', { name: 'Review Hidden Salad' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Review Quick Pasta' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').recipes).toEqual([
      expect.objectContaining({ title: 'Weeknight Soup', externalId: 'rk-1' }),
      expect.objectContaining({ title: 'Quick Pasta', externalId: 'rk-3' }),
    ]))
  })

  const course = (id: string, title: string, courses: string, rest = '') => recipeFixture.slice(recipeFixture.indexOf('<article'), recipeFixture.indexOf('</article>') + 10)
    .replace('rk-1', id).replace('Weeknight Soup', title).replace('<span itemprop="recipeCourse">Dinner</span>', courses ? `<span itemprop="recipeCourse">${courses}</span>${rest}` : '')
  const file = (...recipes: string[]) => zipSync({ 'recipes.html': strToU8(`<html><body>${recipes.join('')}</body></html>`) })
  const choose = async (bytes: Uint8Array) => {
    go('Recipes')
    fireEvent.change(screen.getByLabelText('Recipe Keeper ZIP'), { target: { files: [{ size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.buffer) }] } })
    await screen.findByText(/^Found /)
  }
  const stored = () => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? JSON.stringify(createEmptyAppState())) as ReturnType<typeof createEmptyAppState>
  const dinners = () => file(course('a', 'Chili', 'Main Dish'), course('b', 'Tacos', 'Brunch', '<meta itemprop="recipeCourse" content="Main Dish">'), course('c', 'Chili', 'Main Dish'), course('d', 'Brownies', 'Dessert'), course('e', 'Mystery', ''))

  it('ticks the dinners, and one press adds them as meals', async () => {
    render(<App />)
    await choose(dinners())
    expect(screen.getByRole('checkbox', { name: /^Tacos/ })).toBeChecked()
    expect(screen.getAllByRole('checkbox', { name: /^Chili/ }).map((box) => (box as HTMLInputElement).checked)).toEqual([false, true])
    expect(screen.queryByRole('checkbox', { name: /^Brownies/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 recipes as meals' }))

    expect(stored().meals.map((meal) => meal.name).sort()).toEqual(['Chili', 'Tacos'])
    expect(stored().recipes).toHaveLength(2)
    expect(screen.getByText('All 2 recipes are saved.')).toBeInTheDocument()
    expect(screen.getByText(/^You already have Chili/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nothing is ticked' })).toBeDisabled()
  })

  it('keeps what was unticked or found elsewhere in the file, even after a look at another screen', async () => {
    render(<App />)
    await choose(dinners())
    fireEvent.click(screen.getByRole('checkbox', { name: /^Tacos/ }))
    fireEvent.change(screen.getByLabelText('From this file'), { target: { value: 'unmarked' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /^Mystery/ }))
    go('Household'); go('Recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 recipes as meals' }))
    expect(stored().meals.map((meal) => meal.name).sort()).toEqual(['Chili', 'Mystery'])
  })

  it('marks imported meals compatible only when told, and asks again once a tick changes', async () => {
    const state = createEmptyAppState()
    state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    await choose(dinners())
    const check = () => screen.getByRole('checkbox', { name: /^I have checked every ticked recipe.*Nuts \(everyone\)/ })
    fireEvent.click(check())
    expect(check()).toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: /^Tacos/ }))
    expect(check()).not.toBeChecked()
    fireEvent.click(check())
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 recipe as a meal' }))
    expect(stored().meals).toEqual([expect.objectContaining({ name: 'Chili', safetyReview: 'approved' })])
  })

  it('checks a single meal the same way, and does not say that unsaved recipes are saved', async () => {
    const state = createEmptyAppState()
    state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    await choose(file(course('a', 'Chili', 'Main Dish')))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 recipe as a meal' }))
    expect(screen.getByText('Saved so far: 0 of 1 recipe. The rest is not saved.')).toBeInTheDocument()
    expect(screen.queryByText('Every recipe in this file is saved.')).not.toBeInTheDocument()
    full.mockRestore()
    openRecipe('Chili'); go('Recipes')
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'check' } })
    expect(screen.getByRole('heading', { name: 'Likely fine (1)' })).toBeInTheDocument()
  })

  it('checks several meals together after an import, sorted, with likely ones ticked', async () => {
    const state = createEmptyAppState()
    state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' })
    state.meals.push({ id: 'pie', name: 'Pie', active: true, safetyReview: 'rejected' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    await choose(dinners())
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 recipes as meals' }))
    expect(stored().meals.filter((meal) => meal.safetyReview === 'unknown')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Check them together' }))
    const panel = within(screen.getByRole('region', { name: 'Check meals together' }))
    expect(panel.queryByText('Pie')).not.toBeInTheDocument()
    expect(panel.getByRole('button', { name: 'Confirm 2 meals' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Search recipes'), { target: { value: 'chili' } })
    fireEvent.click(panel.getByLabelText(/^I have looked over every ticked meal/))
    expect(panel.getByRole('button', { name: 'Confirm 1 meal' })).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Search recipes'), { target: { value: '' } })
    expect(panel.getByRole('button', { name: 'Confirm 2 meals' })).toBeDisabled()
    expect(within(panel.getAllByRole('listitem')[0]).getByText('1 onion')).toBeInTheDocument()
    fireEvent.click(panel.getByLabelText(/^I have looked over every ticked meal/))
    fireEvent.click(panel.getByRole('checkbox', { name: 'Tacos' }))
    expect(panel.getByRole('button', { name: 'Confirm 1 meal' })).toBeDisabled()
    fireEvent.click(panel.getByLabelText(/^I have looked over every ticked meal/))
    fireEvent.click(panel.getByRole('button', { name: 'Confirm 1 meal' }))
    expect(Object.fromEntries(stored().meals.map((meal) => [meal.name, meal.safetyReview]))).toEqual({ Pie: 'rejected', Chili: 'approved', Tacos: 'unknown' })
  })

  it('sorts meals by their ingredients, and saves only what a person answers', () => {
    const state = createEmptyAppState()
    state.household.hardRestrictions.push({ id: 'dairy', label: 'Dairy' })
    const add = (id: string, ...ingredients: string[]) => { state.meals.push({ id, name: id, active: true }); state.recipes.push({ id: `${id}-r`, mealId: id, title: id, ingredients }) }
    add('Rice', '1 cup rice'); add('Soup', '1 cup vegetable broth'); add('Stew', '2 cups vegetable broth', '1 carrot'); add('Alfredo', '1 cup heavy cream'); add('Gratin', '1 cup milk'); add('Odd', '1 cup zorbo')
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    go('Recipes')
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'check' } })
    const group = (name: string) => within(screen.getByRole('region', { name }))
    expect(group('Likely fine (1)').getByRole('checkbox', { name: 'Rice' })).toBeChecked()
    expect(group('Not sure (3)').getByRole('checkbox', { name: 'Soup' })).not.toBeChecked()
    expect(group('Not sure (3)').getByText('“1 cup zorbo”')).toBeInTheDocument()
    expect(group('Not sure (3)').getByRole('button', { name: 'Nothing is ticked' })).toBeDisabled()
    fireEvent.click(group('Likely fine (1)').getByLabelText(/^I have looked over/))
    fireEvent.click(screen.getByRole('button', { name: 'vegetable broth is fine for us' }))
    expect(stored().meals.every((meal) => !meal.safetyReview)).toBe(true)
    expect(group('Likely fine (3)').getByLabelText(/^I have looked over/)).not.toBeChecked()
    fireEvent.click(group('Likely fine (3)').getByLabelText(/^I have looked over/))
    fireEvent.click(group('Likely fine (3)').getByRole('button', { name: 'Confirm 3 meals' }))
    fireEvent.click(group('Likely not compatible (2)').getByRole('checkbox', { name: 'Gratin' }))
    fireEvent.click(group('Likely not compatible (2)').getByRole('button', { name: 'Mark 1 meal as not compatible' }))
    const reviews = () => Object.fromEntries(stored().meals.map((meal) => [meal.name, meal.safetyReview]))
    expect(reviews()).toEqual({ Rice: 'approved', Soup: 'approved', Stew: 'approved', Alfredo: 'rejected' })
    fireEvent.click(group('Not sure (1)').getByRole('checkbox', { name: 'Odd' }))
    fireEvent.click(group('Not sure (1)').getByRole('button', { name: 'Mark 1 meal as not compatible' }))
    expect(reviews()).toMatchObject({ Odd: 'rejected', Gratin: undefined })
  })

  it('keeps an untick that a search hides, and hides checking from someone who may only look', () => {
    const state = createEmptyAppState()
    state.household.hardRestrictions.push({ id: 'dairy', label: 'Dairy' })
    for (const name of ['Rice', 'Soup']) { state.meals.push({ id: name, name, active: true }); state.recipes.push({ id: `${name}-r`, mealId: name, title: name, ingredients: ['1 onion'] }) }
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const { unmount } = render(<App />)
    const open = () => { go('Recipes'); fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'check' } }) }
    const search = (value: string) => fireEvent.change(screen.getByLabelText('Search recipes'), { target: { value } })
    open()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rice' }))
    search('soup')
    fireEvent.click(screen.getByRole('button', { name: 'Untick all' }))
    search('')
    expect(screen.getByRole('checkbox', { name: 'Rice' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Soup' })).not.toBeChecked()
    unmount()
    render(<CanEdit value={false}><App /></CanEdit>)
    open()
    expect(screen.getByRole('button', { name: 'Rice' })).toBeInTheDocument()
    expect(screen.queryByText('Check meals together')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Recipe Keeper ZIP')).not.toBeInTheDocument()
  })

  it('does not turn an overlong imported title into an invalid new meal', async () => {
    render(<App />)
    await reviewImport(zipSync({ 'recipes.html': strToU8(recipeFixture.replace('Weeknight Soup', 'x'.repeat(161))) }), 'x'.repeat(161))
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))

    expect(screen.getByText('Save recipe only or choose an existing meal; this title is too long for a new meal.')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? JSON.stringify(createEmptyAppState())).recipes).toEqual([])
  })

  it('keeps save-only recipes available for reassignment and marks affected plans for review', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = createEmptyAppState()
    state.meals.push(
      { id: 'old', name: 'Old meal', active: true, safetyReview: 'approved', recipeIds: ['saved-recipe'] },
      { id: 'new', name: 'New meal', active: true, safetyReview: 'approved' },
    )
    state.recipes.push({ id: 'saved-recipe', title: 'Saved recipe', mealId: 'old', ingredients: ['1 cup beans'] })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'old', recipeId: 'saved-recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const view = render(<App />)

    openRecipe('Old meal')
    moveRecipe('new')
    const reassigned = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(reassigned).toMatchObject({
      recipes: [expect.objectContaining({ id: 'saved-recipe', mealId: 'new' })],
      meals: [expect.objectContaining({ id: 'old', safetyReview: 'unknown' }), expect.objectContaining({ id: 'new', recipeIds: ['saved-recipe'], safetyReview: 'unknown' })],
    })
    expect(reassigned.meals.find((meal: { id: string }) => meal.id === 'old').recipeIds ?? []).not.toContain('saved-recipe')
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Old meal' })).toBeDisabled()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openRecipe('New meal')
    expect(screen.getByRole('region', { name: 'Recipe: Saved recipe' })).toHaveTextContent('1 cup beans')

    moveRecipe('')
    const unlinked = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(unlinked.recipes[0]).not.toHaveProperty('mealId')
    expect(unlinked.meals.find((meal: { id: string }) => meal.id === 'new').recipeIds ?? []).not.toContain('saved-recipe')
  })

  it('associates a reloaded save-only import with an existing meal', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const first = render(<App />)
    await reviewImport(zipSync({ 'recipes.html': strToU8(recipeFixture) }), 'Weeknight Soup')
    fireEvent.click(screen.getByLabelText('Save recipe only'))
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    await screen.findByText('Recipe added without a meal.')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').recipes[0]).not.toHaveProperty('mealId')

    first.unmount(); render(<App />)
    openRecipe('Weeknight Soup')
    fireEvent.change(screen.getByLabelText('Existing meal'), { target: { value: 'soup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to this meal' }))
    expect(screen.getByRole('heading', { name: 'Soup', level: 1 })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Recipe: Weeknight Soup' })).getAllByRole('listitem').length).toBeGreaterThan(0)
  })

  it('preserves completed recipe attribution after reassignment', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'old', name: 'Old meal', active: true, recipeIds: ['recipe'] }, { id: 'new', name: 'New meal', active: true })
    state.recipes.push({ id: 'recipe', title: 'Saved recipe', mealId: 'old' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'old', recipeId: 'recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const view = render(<App />)

    openRecipe('Old meal')
    moveRecipe('new')
    const persisted = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(persisted.recipes[0]).toMatchObject({ mealId: 'new' })
    expect(persisted.plans[0].slots[0]).toMatchObject({ id: 'slot', mealId: 'old', recipeId: 'recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z' })
    expect(() => importAppState(JSON.stringify(persisted))).not.toThrow()
    view.unmount(); render(<App />)
    expect(dinnersToCheck()).toHaveLength(0)
  })

  it('repairs an unfinished reassigned recipe to a cookable associated meal', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = createEmptyAppState()
    state.meals.push({ id: 'old', name: 'Old meal', active: false, recipeIds: ['recipe'] }, { id: 'new', name: 'New meal', active: true })
    state.recipes.push({ id: 'recipe', title: 'Saved recipe', mealId: 'old' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'old', recipeId: 'recipe' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)

    openRecipe('Old meal')
    moveRecipe('new')
    expect(dinnersToCheck()).toHaveLength(1)
    openPlanRepair()
    pickDinner(/New meal/)
    saveDinner()
    const persisted = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(persisted.plans[0].slots[0]).toMatchObject({ mealId: 'new', recipeId: 'recipe' })
    expect(() => importAppState(JSON.stringify(persisted))).not.toThrow()
    expect(dinnersToCheck()).toHaveLength(0)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking New meal' })).toBeEnabled()
  })

  it('clears candidates and preserves saved state after an importer failure', async () => {
    localStorage.setItem(APP_STATE_STORAGE_KEY, backup('old-meal'))
    render(<App />)
    go('Recipes')
    const input = screen.getByLabelText('Recipe Keeper ZIP')
    fireEvent.change(input, { target: { files: [{ size: 1, arrayBuffer: () => Promise.resolve(zipSync({ 'recipes.html': strToU8(recipeFixture) }).buffer) }] } })
    await screen.findByRole('button', { name: 'Review Weeknight Soup' })
    fireEvent.change(input, { target: { files: [{ size: 1, arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer) }] } })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Review Weeknight Soup' })).not.toBeInTheDocument())
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({ meals: [{ id: 'old-meal' }], recipes: [] })
  })

  it('does not read oversized files, and saves nothing until a recipe is chosen', async () => {
    const read = vi.fn(); localStorage.setItem(APP_STATE_STORAGE_KEY, backup('old-meal'))
    render(<App />)
    go('Recipes')
    fireEvent.change(screen.getByLabelText('Recipe Keeper ZIP'), { target: { files: [{ size: 32 * 1024 * 1024 + 1, arrayBuffer: read }] } })
    expect(read).not.toHaveBeenCalled()
    expect(screen.getByText('The ZIP file exceeds 32 MiB.')).toBeInTheDocument()
    await reviewImport(zipSync({ 'recipes.html': strToU8(recipeFixture) }), 'Weeknight Soup')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the file' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toMatchObject({ meals: [{ id: 'old-meal' }], recipes: [] })
  })

  it.each([
    ['recipe storage', (state: ReturnType<typeof createEmptyAppState>) => { state.recipes.push(...Array.from({ length: 1000 }, (_, index) => ({ id: `recipe-${index}`, title: 'Saved' }))) }, 'Recipe storage is full'],
    ['meal storage', (state: ReturnType<typeof createEmptyAppState>) => { state.meals.push(...Array.from({ length: 500 }, (_, index) => ({ id: `meal-${index}`, name: 'Saved', active: true }))) }, 'Meal storage is full'],
    ['meal recipe links', (state: ReturnType<typeof createEmptyAppState>) => { const recipeIds = Array.from({ length: 50 }, (_, index) => `recipe-${index}`); state.recipes.push(...recipeIds.map((id) => ({ id, title: 'Saved' }))); state.meals.push({ id: 'meal-1', name: 'Saved', active: true, recipeIds }) }, 'maximum number of recipes'],
  ])('does not dispatch when %s is at capacity', async (_name, prepare, message) => {
    const state = createEmptyAppState(); prepare(state); localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    await reviewImport(zipSync({ 'recipes.html': strToU8(recipeFixture) }), 'Weeknight Soup')
    if (message === 'maximum number of recipes') {
      fireEvent.click(screen.getByLabelText('Add as a version of an existing meal'))
      fireEvent.change(screen.getByLabelText('Existing meal'), { target: { value: 'meal-1' } })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save this recipe' }))
    expect(screen.getByText(new RegExp(message))).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')).toEqual(state)
  }, 10_000)
})

describe('cooking outcomes', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers() })

  it('carries a linked recovery through confirmed repair, completion, and household learning', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recoveryMealIds: ['soup'] }, { id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', expectedDinerIds: ['ava'] }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const view = render(<App />)
    changeDinner('slot')
    pickDinner('Soup')
    saveDinner()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].repairRevisions).toEqual([expect.objectContaining({ slotId: 'slot', kind: 'recovery' })])

    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Soup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Soup' }))
    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    saved.plans[0].slots[0].feedbackEligibleAt = '2020-01-01T00:00:00.000Z'
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(saved))
    view.unmount()
    render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Feedback for Ava'), { target: { value: 'accepted' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))

    const outcomes = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes
    expect(outcomes).toEqual([expect.objectContaining({ mealId: 'soup', acceptance: 'accepted', recoveryClassification: 'successful' })])
    expect(mealLearning(outcomes, 'soup')).toMatchObject({ confidence: 'Learning', relevant: 1 })
  })

  it('persists cooking timestamps and offers user-invoked feedback immediately', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-17T17:00:00.000Z'))
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const first = render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Tacos' }))
    vi.setSystemTime(new Date('2026-08-17T17:25:00.000Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Tacos' }))
    expect(screen.queryByRole('heading', { name: 'Dinner feedback' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Dinner recorded. Add feedback when you’re ready.')
    expect(screen.getByRole('button', { name: 'Add feedback' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[0]).toMatchObject({ cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z', feedbackEligibleAt: '2026-08-17T17:25:00.000Z', expectedDinerIds: ['ava'] })
    first.unmount()
    vi.setSystemTime(new Date('2026-08-17T17:56:00.000Z'))

    render(<App />)
    openDinner('slot')
    expect(screen.queryByRole('heading', { name: 'Dinner feedback' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Feedback for Ava'), { target: { value: 'rejected' } })
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'some' } })
    fireEvent.change(screen.getByLabelText('Active effort minutes'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes).toEqual([expect.objectContaining({ acceptance: 'rejected', personFeedback: [{ dinerId: 'ava', acceptance: 'rejected' }], activeEffortMinutes: 12, leftoverCoverage: 'some', recoveryClassification: 'none' })])
    fireEvent.click(screen.getByRole('button', { name: 'Correct feedback' }))
    expect(screen.getByLabelText('Active effort minutes')).toHaveValue(12)
    expect(screen.getByLabelText('Leftover coverage')).toHaveValue('some')
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes).toEqual([expect.any(Object), expect.objectContaining({ correctionOfOutcomeId: expect.any(String), activeEffortMinutes: 12, leftoverCoverage: 'some' })])
  })

  it.each(['none', 'some'] as const)('records a cooked dinner without timing, immediately offers feedback, and repairs an uncovered planned leftover after %s feedback', (leftoverCoverage) => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-17T18:00:00.000Z'))
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'soup' }, { id: 'dependent', date: '2026-08-18', mealId: 'soup', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('source')
    fireEvent.click(screen.getByRole('button', { name: 'Record dinner without timing Soup' }))
    expect(screen.getByRole('status')).toHaveTextContent('Dinner recorded without timing. Add feedback when you’re ready.')
    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.plans[0].slots[0]).toMatchObject({ dinnerReadyAt: '2026-08-17T18:00:00.000Z', feedbackEligibleAt: '2026-08-17T18:00:00.000Z', expectedDinerIds: ['ava'] })
    expect(saved.plans[0].slots[0]).not.toHaveProperty('cookingStartedAt')
    openDinner('dependent')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Soup' })).toBeEnabled()
    openDinner('source')

    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Feedback for Ava'), { target: { value: 'accepted' } })
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: leftoverCoverage } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    const outcome = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[0]
    expect(outcome).toMatchObject({ leftoverCoverage })
    expect(outcome).not.toHaveProperty('cookingStartedAt')
    expect(outcome).not.toHaveProperty('dinnerReadyAt')
    expect(screen.getByRole('status')).toHaveTextContent('A later dinner needs a replacement for its leftovers.')
    expect(screen.getByRole('heading', { name: 'Replace Tuesday’s leftovers' })).toHaveFocus()
  })

  it('uses the device-local date to limit timing-unknown recovery', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-18T01:00:00.000Z'))
    const state = createEmptyAppState()
    state.meals.push({ id: 'today', name: 'Today soup', active: true }, { id: 'future', name: 'Tomorrow soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'today', date: '2026-08-17', mealId: 'today' }, { id: 'future', date: '2026-08-18', mealId: 'future' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('today')
    expect(screen.getByRole('button', { name: 'Record dinner without timing Today soup' })).toBeInTheDocument()
    openDinner('future')
    expect(screen.queryByRole('button', { name: 'Record dinner without timing Tomorrow soup' })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[1]).not.toHaveProperty('dinnerReadyAt')
  })

  it('does not save dinner-covering feedback when leftover history is full', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z', feedbackEligibleAt: '2020-01-01T17:55:00.000Z', expectedDinerIds: ['ava'] }] } as never)
    state.leftoverLots.push(...Array.from({ length: 500 }, (_, index) => ({ id: `lot-${index}`, sourcePlanId: 'plan', sourceSlotId: 'slot', sourceMealId: 'tacos', dinnerCoverage: 'one' as const, active: false })))
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))

    expect(screen.getByRole('status')).toHaveTextContent('Leftover storage is full.')
    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.outcomes).toEqual([])
    expect(saved.leftoverLots).toHaveLength(500)
  })

  it('reopens dismissed feedback with the dinner-time diner snapshot and preserves the neutral reason', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: false })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z', feedbackEligibleAt: '2020-01-01T17:55:00.000Z', feedbackDismissed: true, expectedDinerIds: ['ava'] }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Feedback for Ava'), { target: { value: 'not-hungry' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes).toEqual([expect.objectContaining({ acceptance: 'neutral', personFeedback: [{ dinerId: 'ava', acceptance: 'neutral', neutralReason: 'not-hungry' }] })])
  })

  it('offers feedback for a recorded dinner despite a future legacy eligibility timestamp', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-17T17:30:00.000Z'))
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:20:00.000Z', feedbackEligibleAt: '2026-08-17T18:00:00.000Z', feedbackDismissed: true, expectedDinerIds: ['ava'] }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[0]).not.toHaveProperty('activeEffortMinutes')
  })

  it('records a linked leftover dinner without cooking or effort', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-19T18:00:00.000Z'))
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'soup', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' }, { id: 'normal', date: '2026-08-18', mealId: 'soup' }, { id: 'target', date: '2026-08-19', mealId: 'soup', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('target')
    expect(screen.queryByRole('button', { name: 'Start cooking Soup' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Soup' }))
    expect(screen.getByRole('status')).toHaveTextContent('Dinner recorded')
    vi.setSystemTime(new Date('2026-08-19T18:31:00.000Z'))
    view.unmount()
    render(<App />)
    openDinner('target')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    expect(screen.queryByLabelText('Active effort minutes')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    const outcome = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[0]
    expect(outcome).not.toHaveProperty('activeEffortMinutes')
    expect(outcome).not.toHaveProperty('cookingStartedAt')
    expect(outcome).not.toHaveProperty('dinnerReadyAt')
    expect(outcome).not.toHaveProperty('leftoverCoverage')
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').leftoverLots).toEqual([])
  })

  it('requires the source dinner to be ready before completing planned leftovers', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'soup' }, { id: 'target', date: '2026-08-19', mealId: 'soup', leftoverFromSlotId: 'source' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('target')
    expect(screen.getByRole('button', { name: 'Dinner’s ready Soup' })).toBeDisabled()
    expect(screen.getByText('Mark the source dinner ready before serving leftovers.')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots[1].dinnerReadyAt).toBeUndefined()
  })

  it('records an actual leftover dinner without showing cooking controls or saving cooking metrics', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-19T18:00:00.000Z'))
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'soup' }, { id: 'actual', date: '2026-08-19', mealId: 'soup', leftoverLotIds: ['lot'] }] } as never)
    state.leftoverLots.push({ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'source', sourceMealId: 'soup', dinnerCoverage: 'one', active: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const view = render(<App />)
    openDinner('actual')
    expect(screen.queryByRole('button', { name: 'Start cooking Soup' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Soup' }))
    expect(screen.getByRole('status')).toHaveTextContent('Dinner recorded.')
    vi.setSystemTime(new Date('2026-08-19T18:31:00.000Z'))
    view.unmount()
    render(<App />)
    openDinner('actual')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    expect(screen.queryByLabelText('Active effort minutes')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    const outcome = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[0]
    expect(outcome).toMatchObject({ leftoverServing: true })
    expect(outcome).not.toHaveProperty('activeEffortMinutes')
    expect(outcome).not.toHaveProperty('cookingStartedAt')
    expect(outcome).not.toHaveProperty('dinnerReadyAt')
  })

  it('keeps an actual-leftover dinner blocked after reload when its lot is inactive', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-17', mealId: 'soup' }, { id: 'actual', date: '2026-08-19', mealId: 'soup', leftoverLotIds: ['lot'] }] } as never)
    state.leftoverLots.push({ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'source', sourceMealId: 'soup', dinnerCoverage: 'one', active: false })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)

    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('actual')
    expect(screen.queryByRole('button', { name: 'Start cooking Soup' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dinner’s ready Soup' })).toBeDisabled()
  })

  it('records ordinary elapsed time but neither effort nor leftovers for takeout', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-19T18:00:00.000Z'))
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'cook', date: '2026-08-17', mealId: 'tacos', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T17:25:00.000Z', feedbackEligibleAt: '2020-01-01T00:00:00.000Z', feedbackDismissed: true }, { id: 'takeout', date: '2026-08-19' }], repairRevisions: [{ id: 'takeout-repair', createdAt: '2026-08-19T17:00:00.000Z', slotId: 'takeout', kind: 'takeout', takeoutContext: 'planned' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const view = render(<App />)
    openDinner('cook')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[0]).toMatchObject({ dinnerReadyAt: '2026-08-17T17:25:00.000Z' })
    openDinner('takeout')
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Takeout' }))
    view.unmount(); vi.setSystemTime(new Date('2026-08-19T18:31:00.000Z')); render(<App />)
    openDinner('takeout')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Feedback for Ava'), { target: { value: 'accepted' } })
    expect(screen.queryByLabelText('Active effort minutes')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Leftover coverage')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[1]).toMatchObject({ recoveryClassification: 'successful' })
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').outcomes[1]).not.toHaveProperty('cookingStartedAt')
  })

  it('retroactively corrects a completed dinner to attributed takeout without retaining cooking evidence', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-19', mealId: 'tacos', cookingStartedAt: '2026-08-19T17:00:00.000Z', dinnerReadyAt: '2026-08-19T18:00:00.000Z' }] } as never)
    state.outcomes.push({ id: 'outcome', planId: 'plan', planSlotId: 'slot', mealId: 'tacos', cookingStartedAt: '2026-08-19T17:00:00.000Z', dinnerReadyAt: '2026-08-19T18:00:00.000Z', activeEffortMinutes: 25, leftoverCoverage: 'one' } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('slot')
    fireEvent.change(screen.getByLabelText('What led to takeout? (optional)'), { target: { value: 'unforeseeable-disruption' } })
    saveDinner()

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.plans[0].slots[0]).toMatchObject({ dinnerReadyAt: '2026-08-19T18:00:00.000Z' })
    expect(saved.plans[0].slots[0]).not.toHaveProperty('mealId')
    expect(saved.plans[0].slots[0]).not.toHaveProperty('cookingStartedAt')
    expect(saved.plans[0].repairRevisions).toEqual(expect.arrayContaining([expect.objectContaining({ slotId: 'slot', kind: 'takeout', takeoutContext: 'unforeseeable-disruption' })]))
    expect(saved.outcomes).toEqual([expect.any(Object), expect.objectContaining({ correctionOfOutcomeId: 'outcome', planId: 'plan', planSlotId: 'slot', dinnerReadyAt: '2026-08-19T18:00:00.000Z' })])
    expect(saved.outcomes[1]).not.toHaveProperty('mealId')
    expect(saved.outcomes[1]).not.toHaveProperty('cookingStartedAt')
    expect(saved.outcomes[1]).not.toHaveProperty('activeEffortMinutes')
    expect(saved.outcomes[1]).not.toHaveProperty('leftoverCoverage')
  })

  it('persists a completed cooking-source correction after deactivating its produced lot', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'chili', name: 'Chili', active: true }, { id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-19', mealId: 'chili', cookingStartedAt: '2026-08-19T17:00:00.000Z', dinnerReadyAt: '2026-08-19T18:00:00.000Z' }, { id: 'dependent', date: '2026-08-20', mealId: 'chili', leftoverLotIds: ['produced'] }] } as never)
    state.leftoverLots.push({ id: 'produced', sourcePlanId: 'plan', sourceSlotId: 'source', sourceMealId: 'chili', dinnerCoverage: 'one', active: true })
    state.outcomes.push({ id: 'outcome', planId: 'plan', planSlotId: 'source', mealId: 'chili', cookingStartedAt: '2026-08-19T17:00:00.000Z', dinnerReadyAt: '2026-08-19T18:00:00.000Z', activeEffortMinutes: 25, leftoverCoverage: 'one' } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('source')
    expect(screen.getByText(/^Thursday, August 20: Chili leftovers → /)).toBeInTheDocument()
    saveDinner()

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.leftoverLots[0]).toMatchObject({ id: 'produced', active: false })
    expect(saved.plans[0].slots.find((slot: { id: string }) => slot.id === 'dependent')).not.toHaveProperty('leftoverLotIds')
    expect(saved.outcomes).toEqual([expect.any(Object), expect.objectContaining({ correctionOfOutcomeId: 'outcome', planSlotId: 'source' })])
    expect(saved.outcomes[1]).not.toHaveProperty('mealId')
    expect(saved.outcomes[1]).not.toHaveProperty('cookingStartedAt')
    expect(saved.outcomes[1]).not.toHaveProperty('leftoverCoverage')
  })

  it('persists a completed actual-leftover correction after releasing its lot and superseding leftover evidence', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-18', mealId: 'soup', cookingStartedAt: '2026-08-18T17:00:00.000Z', dinnerReadyAt: '2026-08-18T18:00:00.000Z' }, { id: 'target', date: '2026-08-19', mealId: 'soup', leftoverLotIds: ['lot'], dinnerReadyAt: '2026-08-19T18:00:00.000Z' }] } as never)
    state.leftoverLots.push({ id: 'lot', sourcePlanId: 'plan', sourceSlotId: 'source', sourceMealId: 'soup', dinnerCoverage: 'one', active: false })
    state.outcomes.push({ id: 'outcome', planId: 'plan', planSlotId: 'target', mealId: 'soup', dinnerReadyAt: '2026-08-19T18:00:00.000Z', leftoverServing: true } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('target')
    saveDinner()

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.leftoverLots[0]).toMatchObject({ id: 'lot', active: true })
    expect(saved.plans[0].slots.find((slot: { id: string }) => slot.id === 'target')).not.toHaveProperty('leftoverLotIds')
    expect(saved.outcomes).toEqual([expect.any(Object), expect.objectContaining({ correctionOfOutcomeId: 'outcome', planSlotId: 'target' })])
    expect(saved.outcomes[1]).not.toHaveProperty('mealId')
    expect(saved.outcomes[1]).not.toHaveProperty('cookingStartedAt')
    expect(saved.outcomes[1]).not.toHaveProperty('leftoverServing')
  })

  it('atomically replans an unfinished actual-leftover consumer in another plan', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-08-19T20:00:00.000Z') })
    const state = createEmptyAppState()
    state.meals.push({ id: 'chili', name: 'Chili', active: false }, { id: 'soup', name: 'Soup', active: true, recipeIds: ['soup-recipe'] })
    state.recipes.push({ id: 'soup-recipe', title: 'Soup', mealId: 'soup', ingredients: ['1 cup tomatoes'] })
    state.plans.push({ id: 'source-plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-19', mealId: 'chili', cookingStartedAt: '2026-08-19T17:00:00.000Z', dinnerReadyAt: '2026-08-19T18:00:00.000Z' }] } as never, { id: 'consumer-plan', confirmed: true, slots: [{ id: 'consumer', date: '2026-08-20', mealId: 'chili', leftoverLotIds: ['produced'] }], shopping: { confirmedAt: '2026-08-18T12:00:00.000Z', partial: false, skippedIncompleteMealIds: [], items: [{ id: 'consumer:0', label: '1 bunch herbs', sourceLines: ['1 bunch herbs'], sourceSlotIds: ['consumer'], mealIds: ['chili'], perishable: true, availability: 'available' }] } } as never)
    state.leftoverLots.push({ id: 'produced', sourcePlanId: 'source-plan', sourceSlotId: 'source', sourceMealId: 'chili', dinnerCoverage: 'one', active: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    const before = localStorage.getItem(APP_STATE_STORAGE_KEY)
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('source')
    expect(screen.getByText('Thursday, August 20: Chili leftovers → Soup')).toBeInTheDocument()
    expect(screen.getByText(/^Add .*tomatoes/)).toBeInTheDocument()
    expect(screen.getByLabelText(/fresh food you already bought may not be used/)).toBeInTheDocument()
    saveDinner()
    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(before)
    fireEvent.click(screen.getByLabelText(/fresh food you already bought may not be used/))
    saveDinner()

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.leftoverLots[0]).toMatchObject({ active: false })
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'consumer-plan').slots[0]).not.toHaveProperty('leftoverLotIds')
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'consumer-plan').repairRevisions).toEqual([expect.objectContaining({ slotId: 'consumer', kind: 'recovery', reason: 'replan' })])
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'consumer-plan').repairRevisions[0]).toMatchObject({ perishableDisposition: 'acknowledged-preservation-risk' })
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'consumer-plan').repairRevisions[0]).not.toHaveProperty('takeoutContext')
    expect(saved.plans.find((plan: { id: string }) => plan.id === 'source-plan').repairRevisions).toEqual([expect.not.objectContaining({ takeoutContext: expect.anything() })])
  })

  it('corrects a completed planned-leftover target without changing source cooking history', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'soup', name: 'Soup', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'source', date: '2026-08-18', mealId: 'soup', cookingStartedAt: '2026-08-18T17:00:00.000Z', dinnerReadyAt: '2026-08-18T18:00:00.000Z' }, { id: 'target', date: '2026-08-19', mealId: 'soup', leftoverFromSlotId: 'source', dinnerReadyAt: '2026-08-19T18:00:00.000Z' }] } as never)
    state.outcomes.push({ id: 'outcome', planId: 'plan', planSlotId: 'target', mealId: 'soup', dinnerReadyAt: '2026-08-19T18:00:00.000Z', leftoverServing: true } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state)); vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    changeDinner('target'); saveDinner()

    const saved = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '')
    expect(saved.plans[0].slots[0]).toMatchObject({ cookingStartedAt: '2026-08-18T17:00:00.000Z', mealId: 'soup' })
    expect(saved.outcomes[1]).toMatchObject({ correctionOfOutcomeId: 'outcome' })
    expect(saved.outcomes[1]).not.toHaveProperty('leftoverServing')
    expect(saved.outcomes[1]).not.toHaveProperty('cookingStartedAt')
  })

  it('hides recipe-less and same-recipe simpler adaptations', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-r', 'tacos-other'], adaptations: [{ id: 'missing', name: 'Missing recipe', solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }, { id: 'same', name: 'Same recipe', recipeId: 'tacos-r', solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }] })
    state.recipes.push({ id: 'tacos-r', mealId: 'tacos', title: 'Tacos' }, { id: 'tacos-other', mealId: 'tacos', title: 'Other tacos' })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-19', mealId: 'tacos', recipeId: 'tacos-other' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openPlanRepair()
    expect(screen.queryByRole('button', { name: 'Use Missing recipe' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use Same recipe' })).not.toBeInTheDocument()
  })

  it('supersedes a corrected leftover lot instead of leaving two active lots', () => {
    const state = createEmptyAppState()
    state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos', cookingStartedAt: '2020-01-01T17:00:00.000Z', dinnerReadyAt: '2020-01-01T17:20:00.000Z', feedbackEligibleAt: '2020-01-01T18:00:00.000Z', feedbackDismissed: true, expectedDinerIds: ['ava'] }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    render(<App />)
    openDinner('slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'one' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    fireEvent.click(screen.getByRole('button', { name: 'Correct feedback' }))
    fireEvent.change(screen.getByLabelText('Leftover coverage'), { target: { value: 'none' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save feedback' }))
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').leftoverLots).toEqual([expect.objectContaining({ dinnerCoverage: 'one', active: false })])
  })

  it('keeps feedback actions available for older confirmed plans', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true }, { id: 'soup', name: 'Soup', active: true })
    const done = { cookingStartedAt: '2020-01-01T17:00:00.000Z', dinnerReadyAt: '2020-01-01T17:20:00.000Z', feedbackEligibleAt: '2020-01-01T18:00:00.000Z' }
    state.plans.push(
      { id: 'old', confirmed: true, slots: [{ id: 'old-slot', date: '2026-08-15', mealId: 'tacos', ...done, feedbackDismissed: true }, { id: 'old-cook', date: '2026-08-15', mealId: 'tacos' }] },
      { id: 'middle', confirmed: true, slots: [{ id: 'middle-slot', date: '2026-08-16', mealId: 'tacos', ...done }] },
      { id: 'new', confirmed: true, slots: [{ id: 'new-slot', date: '2026-08-17', mealId: 'soup' }] },
    )
    state.outcomes.push({ id: 'middle-outcome', planId: 'middle', planSlotId: 'middle-slot', mealId: 'tacos', acceptance: 'accepted' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    openDinner('old-cook')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Dinner’s ready Tacos' })).toBeDisabled()
    openDinner('old-slot')
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    expect(screen.getByRole('heading', { name: 'Dinner feedback' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    openDinner('middle-slot')
    fireEvent.click(screen.getByRole('button', { name: 'Correct feedback' }))
    expect(screen.getByRole('heading', { name: 'Dinner feedback' })).toBeInTheDocument()
  })

  it('lets the household mark a hands-off night and selected slow-cooker recipe before previewing', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'slow', name: 'Slow stew', active: true, safetyReview: 'approved', recipeIds: ['slow-r'] }, { id: 'other', name: 'Other dinner', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'slow-r', title: 'Slow stew', mealId: 'slow' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    editRecipe('Slow stew', { 'Ingredients, one per line': '1 lb beans', 'Slow-cooker recipe we can start before a hands-off night': true })
    go('Plan')
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.change(screen.getByLabelText('Cooking availability for Monday, August 17'), { target: { value: 'hands-off' } })

    expect(screen.getByText(/Fits this hands-off night with the selected slow-cooker recipe/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household.scheduleExceptions).toEqual([expect.objectContaining({ date: '2026-08-17', handsOff: true })])
  })

  it('shows only the blocked hands-off date for takeout and keeps exclusions collapsed', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'first', name: 'First', active: true, safetyReview: 'approved' }, { id: 'second', name: 'Second', active: true, safetyReview: 'approved' })
    state.household.scheduleExceptions.push({ id: 'hands-off', date: '2026-08-25', handsOff: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    const { container } = render(<App />)
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByText(/Tuesday, August 25 needs a hands-off dinner/)).toBeInTheDocument()
    expect(screen.getByText(/Mark a slow-cooker recipe, plan leftovers, change this night to quick/)).toBeInTheDocument()
    expect(screen.queryByText('Add or confirm a meal that fits every constrained or hands-off night.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plan takeout for Tuesday, August 25' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan takeout for Wednesday, August 26' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm weekly plan' })).not.toBeInTheDocument()
    const exclusions = container.querySelector('details')
    expect(exclusions).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('2 meal exclusions'))
    expect(screen.getAllByText(/Does not fit hands-off night on 2026-08-25/)).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Plan takeout for Tuesday, August 25' }))

    expect(screen.getByRole('button', { name: 'Confirm weekly plan' })).toBeInTheDocument()
  })

  it('does not offer automatic replan for an unfinished planned-takeout slot', () => {
    const state = createEmptyAppState()
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'takeout', date: '2026-08-17' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    changeDinner('takeout')

    expect(within(screen.getByLabelText('New dinner for Monday')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Choose a dinner', 'Takeout'])
  })

  it('handles a hands-off plan through replan, completion, and completed takeout correction', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'slow', name: 'Slow stew', active: true, safetyReview: 'approved', recipeIds: ['slow-r'] }, { id: 'other', name: 'Other dinner', active: true, safetyReview: 'approved' })
    state.recipes.push({ id: 'slow-r', title: 'Slow stew', mealId: 'slow' })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<App />)
    editRecipe('Slow stew', { 'Ingredients, one per line': '1 lb beans', 'Slow-cooker recipe we can start before a hands-off night': true })
    go('Plan')
    fireEvent.change(screen.getByLabelText('Week starts'), { target: { value: '2026-08-17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.change(screen.getByLabelText('Cooking availability for Monday, August 17'), { target: { value: 'hands-off' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))

    go('Plan')
    fireEvent.change(screen.getByLabelText('Cooking availability for Tuesday, August 18'), { target: { value: 'hands-off' } })
    const plan = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    const target = plan.slots.find((slot: { date: string }) => slot.date === '2026-08-18')
    changeDinner(target.id)
    pickDinner(/^(Cook )?Slow stew/)
    saveDinner()

    const repaired = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0]
    const repairedTarget = repaired.slots.find((slot: { id: string }) => slot.id === target.id)
    expect(repairedTarget).toMatchObject({ mealId: 'slow', recipeId: 'slow-r' })
    openDinner(target.id)
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Slow stew' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Slow stew' }))

    changeDinner(repairedTarget.id)
    saveDinner()
    const corrected = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').plans[0].slots.find((slot: { id: string }) => slot.id === target.id)
    expect(corrected).toMatchObject({ dinnerReadyAt: expect.any(String) })
    expect(corrected).not.toHaveProperty('mealId')
  })

  it('replaces duplicate settings for a date, at the cap, and keeps the latest note', () => {
    const state = createEmptyAppState()
    state.meals.push({ id: 'tacos', name: 'Tacos', active: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'tacos' }] } as never)
    state.household.scheduleExceptions.push(...Array.from({ length: 98 }, (_, index) => ({ id: `filler-${index}`, date: '2026-09-01', note: 'filler' })), { id: 'first', date: '2026-08-17', note: 'first note', constrained: true }, { id: 'latest', date: '2026-08-17', note: 'latest note', constrained: true })
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    go('Plan')
    fireEvent.change(screen.getByLabelText('Cooking availability for Monday, August 17'), { target: { value: 'hands-off' } })

    const exceptions = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY) ?? '').household.scheduleExceptions.filter((item: { date: string }) => item.date === '2026-08-17')
    expect(exceptions).toEqual([expect.objectContaining({ note: 'latest note', handsOff: true })])
  })

  it('flags a hands-off meal-only confirmed slot for review even when a linked recipe is marked', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'hands-off', date: '2026-08-17', handsOff: true })
    state.meals.push({ id: 'slow', name: 'Slow stew', active: true, safetyReview: 'approved', recipeIds: ['slow-r'] })
    state.recipes.push({ id: 'slow-r', title: 'Slow stew', mealId: 'slow', handsOffSlowCooker: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'slow' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Slow stew' })).toBeDisabled()
  })

  it('flags a confirmed hands-off cooking slot when its selected recipe loses the marker', () => {
    const state = createEmptyAppState()
    state.household.scheduleExceptions.push({ id: 'hands-off', date: '2026-08-17', handsOff: true })
    state.meals.push({ id: 'slow', name: 'Slow stew', active: true, safetyReview: 'approved', recipeIds: ['slow-r'] })
    state.recipes.push({ id: 'slow-r', title: 'Slow stew', mealId: 'slow', handsOffSlowCooker: true })
    state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'slot', date: '2026-08-17', mealId: 'slow', recipeId: 'slow-r' }] } as never)
    localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))

    render(<App />)
    editRecipe('Slow stew', { 'Slow-cooker recipe we can start before a hands-off night': false })
    expect(dinnersToCheck()).toHaveLength(1)
    openDinner('slot')
    expect(screen.getByRole('button', { name: 'Start cooking Slow stew' })).toBeDisabled()
  })
})
