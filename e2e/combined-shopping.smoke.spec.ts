import { expect, test, type Page } from '@playwright/test'

const recipes = {
  'Green curry with rice': ['3 boneless skinless chicken breast', '1 can coconut milk', '4 scallions, sliced', '1 cup jasmine rice'],
  'Sheet pan fajitas': ['1.5 lb chicken breast', '2 bell peppers, sliced', '1 large onion', '8 flour tortillas'],
  'Creamy tomato soup': ['6 cups shredded cooked chicken breast', '1 bunch green onions', '1 (28 oz) can crushed tomatoes', '1/2 cup chopped onion', '2 cups toasted golden orchard crumble topping'],
}
/** Three dinners a week from today, so that none is over. */
async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.addInitScript((dinners) => {
    if (localStorage.getItem('whats-for-dinner.app-state')) return
    const day = (offset: number) => new Date(Date.now() + (7 + offset) * 86_400_000).toISOString().slice(0, 10)
    const names = Object.keys(dinners)
    localStorage.setItem('whats-for-dinner.app-state', JSON.stringify({
      schemaVersion: 4, household: { diners: [{ id: 'd', name: 'Alex', active: true }], hardRestrictions: [], scheduleExceptions: [] },
      meals: names.map((name, index) => ({ id: `m${index}`, name, active: true, recipeIds: [`r${index}`] })), recipes: names.map((title, index) => ({ id: `r${index}`, title, mealId: `m${index}`, ingredients: dinners[title as keyof typeof dinners] })),
      plans: [{ id: 'week', confirmed: true, slots: names.map((_, index) => ({ id: `s${index}`, date: day(index), mealId: `m${index}`, recipeId: `r${index}` })) }], outcomes: [], leftoverLots: [],
    }))
  }, recipes)
  await page.goto('/')
  await go(page, 'Shop')
}
const go = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click()
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

test('combines shopping items inside a 320 pixel screen, and remembers what the family combines', async ({ page }) => {
  await open(page, 320, 800)
  const chicken = page.getByRole('checkbox', { name: 'Chicken breast, 3 + 1.5 lb + 6 cups (cooked)', exact: true })
  await chicken.check()
  await expect(page.getByText('1 of 9 checked')).toBeVisible()
  await fits(page, 320)
  for (const summary of await page.locator('main summary').all()) await summary.click()
  await page.getByLabel('List this item').selectOption('2 cups toasted golden orchard crumble topping')
  await page.getByRole('combobox', { name: 'as', exact: true }).selectOption('8 flour tortillas')
  await fits(page, 320)
  await page.getByRole('button', { name: 'Combine' }).click()
  await expect(page.getByRole('heading', { name: 'Known ingredients' })).toBeFocused()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: /^Flour tortilla, 8 \+ 2 cups/ })).toBeVisible()
  await expect(chicken).toBeChecked()
  await go(page, 'Household')
  await fits(page, 320)
  await page.getByRole('button', { name: /^Remove toasted golden orchard/ }).click()
  await go(page, 'Shop')
  await expect(page.getByText('1 of 9 checked')).toBeVisible()
})
