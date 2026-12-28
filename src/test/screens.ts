import { fireEvent, screen, within } from '@testing-library/react'
import type { Destination } from '../ui/useDestination'

/** Opens one of the app's five screens. */
export function go(to: Destination) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: to }))
}

export function chooseWeek(planId: string) {
  const choice = screen.queryByLabelText('Week')
  if (choice) fireEvent.change(choice, { target: { value: planId } })
}

/** A confirmed dinner's row on Plan, in whichever week holds it. */
export function dinnerRow(slotId: string): HTMLElement {
  go('Plan')
  const find = () => document.getElementById(`change-${slotId}`)?.closest<HTMLElement>('.week-board .dinner-row')
  const weeks = [...(screen.queryByLabelText<HTMLSelectElement>('Week')?.options ?? [])].map((option) => option.value).filter(Boolean)
  for (const week of weeks) if (!find()) chooseWeek(week)
  const row = find()
  if (!row) throw new Error(`No dinner ${slotId} on Plan`)
  return row
}

export function openDinner(slotId: string) {
  fireEvent.click(within(dinnerRow(slotId)).getByRole('button', { name: /^Open / }))
}

/** Opens the ways to change a dinner, or to correct one that was recorded. */
export function changeDinner(slotId: string) {
  const change = within(dinnerRow(slotId)).queryByRole('button', { name: /^(Change|Close) dinner/ })
  if (change?.getAttribute('aria-expanded') === 'true') return
  if (change) return void fireEvent.click(change)
  openDinner(slotId)
  fireEvent.click(screen.getByRole('button', { name: 'We had takeout instead' }))
}

/** The rows on Plan that say their dinner needs a look. */
export function dinnersToCheck(): HTMLElement[] {
  go('Plan')
  return [...document.querySelectorAll<HTMLElement>('.week-board .row-issue')]
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

export function addMeal(name: string) {
  go('Recipes')
  const add = screen.queryByRole('button', { name: 'Add a meal' })
  if (add) fireEvent.click(add)
  type('Meal name', name)
  press('Add meal')
}

/** Finds a meal, or a recipe without one, among everything saved and opens it. */
export function openRecipe(name: string) {
  go('Recipes')
  type('Show', 'all')
  type('Search recipes', name)
  press(name)
}

/** Opens a meal's edit form and fills it in, by label. A tick is given as true or false. */
export function fillRecipe(name: string, values: Record<string, string | boolean>) {
  openRecipe(name)
  fireEvent.click(document.getElementById('edit-recipe')!)
  for (const [label, value] of Object.entries(values)) {
    if (typeof value === 'string') type(label, value)
    else if (screen.getByLabelText<HTMLInputElement>(label).checked !== value) fireEvent.click(screen.getByLabelText(label))
  }
}
export function editRecipe(name: string, values: Record<string, string | boolean>) {
  fillRecipe(name, values)
  press('Save changes')
}

export function confirmCompatible(name: string) {
  openRecipe(name)
  fireEvent.click(screen.getByLabelText(/^I have checked this meal/))
  press('Confirm compatibility')
}

/** Moves the open recipe to another meal, or to none. */
export function moveRecipe(mealId: string) {
  if (!mealId) return press('Remove from this meal')
  type('Move to', mealId)
  press('Move recipe')
}

export function addDiner(name: string) {
  go('Household')
  type('Diner name', name)
  press('Add diner')
}
export function addRestriction(label: string, dinerId = '') {
  go('Household')
  type('Hard restriction', label)
  type('Applies to', dinerId)
  press('Add restriction')
}

/** Reads a Recipe Keeper file and opens one of its recipes. */
export async function reviewImport(zip: Uint8Array, title: string) {
  go('Recipes')
  fireEvent.change(screen.getByLabelText('Recipe Keeper ZIP'), { target: { files: [{ size: zip.length, arrayBuffer: () => Promise.resolve(zip.buffer) }] } })
  fireEvent.click(await screen.findByRole('button', { name: `Review ${title}` }))
}

/** The open panel's own menu. Any after it are for the dinners that relied on its leftovers. */
const dinnerMenu = () => screen.getAllByRole('combobox', { name: /^New dinner for/ })[0]
export const dinnerChoice = (name: string | RegExp) => within(dinnerMenu()).queryByRole<HTMLOptionElement>('option', { name })
/** Chooses another dinner in the open panel, which then shows what will change. */
export function pickDinner(name: string | RegExp) {
  const option = dinnerChoice(name)
  if (!option) throw new Error(`No dinner ${name} to choose`)
  fireEvent.change(dinnerMenu(), { target: { value: option.value } })
}
export const saveDinner = () => press('Save this change')
