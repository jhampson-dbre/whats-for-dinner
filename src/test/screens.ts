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
