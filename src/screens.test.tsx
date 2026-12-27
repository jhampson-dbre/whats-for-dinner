import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { currentWeek } from './domain/currentWeek'
import type { AppStateV4 } from './state/schema'
import { APP_STATE_STORAGE_KEY, createEmptyAppState } from './state/storage'
import { changeDinner, chooseWeek, dinnerRow, go, openDinner } from './test/screens'

const today = '2026-08-19'
type Plan = AppStateV4['plans'][number]
const week = (id: string, dates: string[], mealId = 'soup'): Plan => ({ id, confirmed: true, slots: dates.map((date) => ({ id: `${id}-${date.slice(-2)}`, date, mealId, recipeId: `${mealId}-recipe` })) })
const saved = () => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY)!) as AppStateV4

function open(...given: Array<Plan | { planId: string; planSlotId: string }>) {
  const plans = given.filter((item): item is Plan => 'slots' in item)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00`) })
  const state = createEmptyAppState()
  for (const [id, name, prepMinutes] of [['soup', 'Soup', 20], ['stew', 'Stew', 50]] as const) {
    state.meals.push({ id, name, active: true, recipeIds: [`${id}-recipe`] })
    state.recipes.push({ id: `${id}-recipe`, title: name, mealId: id, prepMinutes, ingredients: [`1 cup ${id} base`] })
  }
  state.plans.push(...plans)
  for (const item of given) if ('planSlotId' in item) state.outcomes.push({ id: 'short', ...item, mealId: 'stew', recipeId: 'stew-recipe', leftoverCoverage: 'none' })
  localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
  return render(<App />)
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })

describe('Today', () => {
  it('leads with tonight’s dinner when one confirmed week has it, and keeps the action on that dinner', () => {
    open(week('a', ['2026-08-18', today]), week('b', ['2026-08-27']))
    go('Today')
    expect(screen.getByRole('heading', { name: 'Soup' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Soup' }))
    expect(saved().plans.flatMap((plan) => plan.slots).filter((slot) => slot.cookingStartedAt).map((slot) => slot.id)).toEqual(['a-19'])
    expect(screen.getByRole('heading', { name: 'Soup' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Soup' }))
    expect(saved().plans[0].slots[1].dinnerReadyAt).toBeTruthy()
  })

  it('asks which dinner when two confirmed weeks include today', () => {
    open(week('a', ['2026-08-18', today]), week('b', [today, '2026-08-20'], 'stew'))
    go('Today')
    expect(screen.queryByRole('button', { name: /^Start cooking/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Use Stew/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Stew' }))
    expect(saved().plans.flatMap((plan) => plan.slots).filter((slot) => slot.cookingStartedAt).map((slot) => slot.id)).toEqual(['b-19'])
  })

  it('sends the household to Plan when no confirmed week includes today', () => {
    open(week('a', ['2026-08-27']))
    go('Today')
    fireEvent.click(within(screen.getByRole('heading', { name: 'No confirmed dinner for today' }).parentElement!).getByRole('button', { name: 'Go to Plan' }))
    expect(screen.getByRole('heading', { name: 'Your week' })).toBeInTheDocument()
  })
})

describe('a dinner opened from Plan', () => {
  it('has its own address, which Back and a reload return to', async () => {
    open(week('a', ['2026-08-18', today]))
    openDinner('a-18')
    expect(window.location.hash).toBe('#today/a/a-18')
    go('Today')
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument()
    window.history.back()
    expect(await screen.findByRole('heading', { name: 'Dinner record' })).toBeInTheDocument()
    cleanup()
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Dinner record' })).toBeInTheDocument()
  })
})

it('moves on to the new day on a screen left open overnight', () => {
  open(week('a', [today, '2026-08-20'], 'stew'))
  go('Today')
  vi.setSystemTime(new Date('2026-08-20T07:00:00'))
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  fireEvent.click(screen.getByRole('button', { name: 'Start cooking Stew' }))
  expect(saved().plans[0].slots.filter((slot) => slot.cookingStartedAt).map((slot) => slot.id)).toEqual(['a-20'])
})

it.each(['Today', 'Plan'] as const)('points to another week’s missing leftovers from %s', (screenName) => {
  const short = week('b', ['2026-08-25', '2026-08-26'], 'stew')
  short.slots[0].dinnerReadyAt = '2026-08-25T18:00:00.000Z'
  short.slots[1] = { id: 'b-26', date: '2026-08-26', mealId: 'stew', leftoverFromSlotId: 'b-25' }
  open(week('a', ['2026-08-18']), short, { planId: 'b', planSlotId: 'b-25' })
  go('Plan')
  chooseWeek('a')
  go(screenName)
  fireEvent.click(screen.getByRole('button', { name: 'Change dinner for Wednesday, August 26' }))
  expect(screen.getByRole('heading', { name: 'Replace Wednesday’s leftovers' })).toHaveFocus()
})

describe('Plan', () => {
  it('moves focus into the change it opens, and back to Change when it closes', () => {
    open(week('a', ['2026-08-18', today]))
    changeDinner('a-19')
    expect(screen.getByRole('heading', { name: 'Change dinner for Wednesday, August 19' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Keep this dinner' }))
    expect(screen.getByRole('button', { name: 'Change dinner for Wednesday, August 19' })).toHaveFocus()
  })

  it('says a dinner does not fit as soon as its night changes, and saves the night', () => {
    open(week('a', [today], 'stew'))
    const night = within(dinnerRow('a-19')).getByRole('combobox')
    fireEvent.change(night, { target: { value: 'constrained' } })
    expect(saved().household.scheduleExceptions).toEqual([expect.objectContaining({ date: today, constrained: true })])
    expect(within(dinnerRow('a-19')).getByText('This is a quick night, and this dinner takes about 50 minutes hands-on.')).toBeInTheDocument()
    fireEvent.change(within(dinnerRow('a-19')).getByRole('combobox'), { target: { value: 'normal' } })
    expect(saved().household.scheduleExceptions).toEqual([])
    expect(dinnerRow('a-19').querySelector('.row-issue')).toBeNull()
  })
})

describe('Shop', () => {
  it('stays open after a trip, and records the next one separately', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    open(week('a', [today, '2026-08-20']))
    go('Shop')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '2 cups soup base' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm this trip too' }))
    expect(screen.getByText('Shopping history (2)')).toBeInTheDocument()
  })
})

it('follows the address, so the browser’s Back button returns to the last screen', async () => {
  open(week('a', [today]))
  go('Today')
  go('Shop')
  expect(screen.getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page')
  window.history.back()
  await waitFor(() => expect(screen.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page'))
})

it('opens the week that is clearly current, and none when it is not clear', () => {
  const done = (plan: Plan): Plan => ({ ...plan, slots: plan.slots.map((slot) => ({ ...slot, dinnerReadyAt: '2026-08-01T18:00:00.000Z' })) })
  const [past, now, later, another] = [done(week('past', ['2026-08-10'])), week('now', [today]), week('later', ['2026-08-27']), week('another', ['2026-09-03'])]
  expect(currentWeek([past, now, later], today)?.id).toBe('now')
  expect(currentWeek([past, later], today)?.id).toBe('later')
  expect(currentWeek([past], today)?.id).toBe('past')
  expect(currentWeek([later, another], today)).toBeUndefined()
  expect(currentWeek([now, week('overlap', [today])], today)).toBeUndefined()
})
