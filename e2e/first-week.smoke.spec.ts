import { expect, test, type Page } from '@playwright/test'

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

for (const width of [320, 390, 1280]) {
  test(`sets up, plans, shops, cooks, learns, and repairs from an empty household at ${width} pixels, by keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const press = async (name: string | RegExp) => { await page.getByRole('button', { name }).focus(); await page.keyboard.press('Enter') }
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Plan your first week' })).toBeVisible()
    await fits(page)
    await press('Add people')
    await expect(page.getByRole('heading', { name: 'Expected diners' })).toBeFocused()
    await page.getByLabel('Diner name').fill('Ava')
    await page.keyboard.press('Enter')
    await press('See all steps')
    await expect(page.getByRole('heading', { name: 'Plan your first week' })).toBeFocused()
    await press('Add dinners')
    await press('Add a meal')
    for (const meal of ['Tacos', 'Pasta', 'Soup']) {
      await page.getByLabel('Meal name').fill(meal)
      await page.keyboard.press('Enter')
    }
    await fits(page)
    await press('Plan the week')
    await expect(page.getByRole('heading', { name: 'Plan a week' })).toBeFocused()
    await page.getByLabel('Week starts').fill(await page.evaluate(() => new Date().toLocaleDateString('en-CA')))
    await press('Preview weekly plan')
    await fits(page)
    await press('Confirm weekly plan')
    await expect(page.getByRole('heading', { name: '7 dinners' })).toBeVisible()

    page.on('dialog', (dialog) => dialog.accept())
    await press('Review shopping')
    await press('Confirm shopping trip')
    await expect(page.getByText(/^Trip 1 is recorded/)).toBeVisible()
    await fits(page)
    const go = async (name: string) => { await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).focus(); await page.keyboard.press('Enter') }
    await go('Today')
    await press(/^Start cooking/)
    await press(/^Dinner’s ready/)
    await page.reload()
    await press('Add feedback')
    await page.getByLabel('Feedback for Ava').selectOption('accepted')
    await fits(page)
    await press('Save feedback')
    await expect(page.getByText(/Ava: Ate it/)).toBeVisible()

    await go('Plan')
    await page.getByRole('button', { name: /^Change dinner for/ }).nth(1).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: /^Change dinner for/ })).toBeFocused()
    await page.getByLabel(/^New dinner for/).selectOption('takeout')
    await expect(page.getByRole('heading', { name: 'What will change' })).toBeVisible()
    await fits(page)
    await press('Save this change')
    await expect(page.getByRole('status')).toHaveText('Dinner changed.')
    await expect(page.getByRole('button', { name: /^Open Takeout/ })).toBeVisible()
  })
}
