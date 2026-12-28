import { expect, test } from '@playwright/test'

test('replaces a dinner whose planned leftovers fell short', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('whats-for-dinner.app-state', JSON.stringify({
    schemaVersion: 4,
    household: { diners: [{ id: 'ava', name: 'Ava', active: true }], hardRestrictions: [], scheduleExceptions: [] },
    meals: [
      { id: 'chili', name: 'Chili', active: true, plannedLeftoverDinner: true, recipeIds: ['chili-recipe'] },
      { id: 'soup', name: 'Soup', active: true },
      { id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] },
    ],
    recipes: [
      { id: 'chili-recipe', title: 'Chili', mealId: 'chili', ingredients: ['2 cups beans', 'salt to taste'] },
      { id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] },
    ],
    plans: [{ id: 'plan', confirmed: true, slots: [
      { id: 'mon', date: '2026-08-17', mealId: 'chili', recipeId: 'chili-recipe' },
      { id: 'tue', date: '2026-08-18', mealId: 'chili', recipeId: 'chili-recipe', leftoverFromSlotId: 'mon' },
      { id: 'wed', date: '2026-08-19', mealId: 'soup' },
    ] }],
    leftoverLots: [], outcomes: [],
  })))
  await page.reload()
  const plan = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan' })
  await plan.click()
  await page.getByRole('button', { name: 'Open Chili on Monday, August 17' }).click()
  await page.getByRole('button', { name: 'Start cooking Chili' }).click()
  await page.getByRole('button', { name: 'Dinner’s ready Chili' }).click()
  await page.getByRole('button', { name: 'Add feedback' }).click()
  await page.getByLabel('Leftover coverage').selectOption('some')
  await page.getByRole('button', { name: 'Save feedback' }).click()

  const review = page.getByRole('region', { name: 'Replace Tuesday’s leftovers' })
  await expect(review.getByRole('heading', { name: 'Replace Tuesday’s leftovers' })).toBeFocused()
  await expect(review.getByLabel('New dinner for Tuesday')).toHaveValue('meal:tacos')
  await review.getByRole('button', { name: 'Decide later' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByRole('button', { name: 'Change dinner for Tuesday, August 18' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(review.getByRole('heading', { name: 'Replace Tuesday’s leftovers' })).toBeFocused()

  await review.getByLabel('Cook 1.5x the recipe and keep planning leftovers').check()
  await expect(review.getByText('Tuesday, August 18: Chili leftovers → Tacos')).toBeVisible()
  await expect(review.getByText('2 cups beans → 3 cups beans')).toBeVisible()
  await expect(review.getByText('Add 1 cup tomatoes')).toBeVisible()
  await review.getByRole('button', { name: 'Save both choices' }).click()
  await expect(page.getByRole('status')).toHaveText('Both choices saved. The dinner is replaced.')

  await page.reload()
  await plan.click()
  await expect(page.getByRole('button', { name: 'Open Tacos on Tuesday, August 18' })).toBeVisible()
  await expect(page.getByText('didn’t leave enough')).toHaveCount(0)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('whats-for-dinner.app-state') ?? '{}'))
  expect(saved.outcomes).toHaveLength(1)
  expect(saved.recipes[0].leftoverQuantityMultiplier).toBe(1.5)
  expect(saved.plans[0].slots[0]).toMatchObject({ mealId: 'chili', recipeId: 'chili-recipe' })
})

test('lets a phone user choose the dinner for a night that loses its leftovers', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.clock.setFixedTime(new Date('2026-08-17T12:00:00'))
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('whats-for-dinner.app-state', JSON.stringify({
    schemaVersion: 4,
    household: { diners: [{ id: 'ava', name: 'Ava', active: true }], hardRestrictions: [], scheduleExceptions: [] },
    meals: [
      { id: 'chili', name: 'Chili', active: true, plannedLeftoverDinner: true },
      { id: 'soup', name: 'Soup', active: true },
      { id: 'tacos', name: 'Tacos', active: true, recipeIds: ['tacos-recipe'] },
      { id: 'pasta', name: 'Slow-roasted tomato and mascarpone rigatoni with basil', active: true },
    ],
    recipes: [{ id: 'tacos-recipe', title: 'Tacos', mealId: 'tacos', ingredients: ['1 cup tomatoes'] }],
    plans: [{ id: 'plan', confirmed: true, slots: [
      { id: 'mon', date: '2026-08-17', mealId: 'chili' },
      { id: 'tue', date: '2026-08-18', mealId: 'chili', leftoverFromSlotId: 'mon' },
      { id: 'wed', date: '2026-08-19', mealId: 'soup' },
    ] }],
    leftoverLots: [], outcomes: [],
  })))
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan' }).click()
  await page.getByRole('button', { name: 'Change dinner for Monday, August 17' }).click()
  await page.getByLabel('New dinner for Monday').selectOption('takeout')
  const tuesday = page.getByLabel('New dinner for Tuesday, August 18')
  await expect(tuesday).toHaveValue('meal:chili')
  await tuesday.focus()
  await tuesday.selectOption('meal:tacos')
  await expect(tuesday).toBeFocused()
  await expect(page.getByText('Tuesday, August 18: Chili leftovers → Tacos')).toBeVisible()
  await expect(page.getByText('Add 1 cup tomatoes')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Save this change' }).click()
  await expect(page.getByRole('status')).toHaveText('Dinner changed.')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Open Tacos on Tuesday, August 18' })).toBeVisible()
})
