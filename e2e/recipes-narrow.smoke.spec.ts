import { expect, test } from '@playwright/test'

const long = 'Slow roasted tomato and white bean soup with toasted sourdough'

for (const width of [320, 390]) {
  test(`keeps Recipes and Household inside a ${width} pixel screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.addInitScript((title) => localStorage.setItem('whats-for-dinner.app-state', JSON.stringify({
      schemaVersion: 4, household: { diners: [{ id: 'd', name: 'Alex', active: true }], hardRestrictions: [{ id: 'h', label: 'Sesame', dinerId: 'd' }], scheduleExceptions: [] },
      meals: [{ id: 'm', name: title, active: true, recipeIds: ['a', 'b'] }, { id: 'n', name: `${title} again`, active: true }],
      recipes: [{ id: 'a', title, mealId: 'm', ingredients: ['1 cup beans'] }, { id: 'b', title: `${title}, mild`, mealId: 'm', ingredients: ['1 cup beans'] }],
      plans: [], outcomes: [], leftoverLots: [],
    })), long)
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const go = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
    await page.goto('/')
    await go('Recipes')
    await fits()
    await page.getByRole('button', { name: long, exact: true }).click()
    for (const summary of await page.locator('main summary').all()) await summary.click()
    await fits()
    await page.getByRole('button', { name: 'Edit meal and recipe' }).click()
    await fits()
    await go('Household')
    for (const summary of await page.locator('main summary').all()) await summary.click()
    await fits()
  })
}
