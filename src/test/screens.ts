import { fireEvent, screen, within } from '@testing-library/react'
import { APP_STATE_STORAGE_KEY } from '../state/storage'
import type { AppStateV4 } from '../state/schema'
import type { Destination } from '../ui/useDestination'

/** Opens one of the app's five screens. */
export function go(to: Destination) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: to }))
}

export function chooseWeek(planId: string) {
  const choice = screen.queryByLabelText('Week')
  if (choice) fireEvent.change(choice, { target: { value: planId } })
}

/** A saved dinner's row on Plan. Reads the browser-saved state to find it. */
export function dinnerRow(slotId: string): HTMLElement {
  const { plans } = JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY)!) as AppStateV4
  const plan = plans.find((item) => item.slots.some((slot) => slot.id === slotId))!
  go('Plan')
  chooseWeek(plan.id)
  return document.querySelectorAll<HTMLElement>('.week-board .dinner-row')[plan.slots.findIndex((slot) => slot.id === slotId)]
}

export function openDinner(slotId: string) {
  fireEvent.click(within(dinnerRow(slotId)).getByRole('button', { name: /^Open / }))
}

/** Opens the ways to change a dinner, or to correct one that was recorded. */
export function changeDinner(slotId: string) {
  const change = within(dinnerRow(slotId)).queryByRole('button', { name: /^Change dinner/ })
  if (change) return fireEvent.click(change)
  openDinner(slotId)
  fireEvent.click(screen.getByRole('button', { name: 'We had takeout instead' }))
}

/** The rows on Plan that say their dinner needs a look. */
export function dinnersToCheck(): HTMLElement[] {
  go('Plan')
  return [...document.querySelectorAll<HTMLElement>('.week-board .row-issue')]
}
