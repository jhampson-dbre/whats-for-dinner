import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { setAvailability, setPerishable, shoppingList } from './domain/shoppingList'
import type { AppStateV4 } from './state/schema'
import { APP_STATE_STORAGE_KEY, createEmptyAppState } from './state/storage'
import { chooseWeek, go } from './test/screens'
import { CanEdit } from './ui/canEdit'

const saved = (): AppStateV4 => JSON.parse(localStorage.getItem(APP_STATE_STORAGE_KEY)!)
const statuses = () => saved().plans[0].shopping?.items.map((item) => [item.sourceLines[0], item.availability])
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const list = () => [...document.querySelectorAll('.grocery-row > .check-label > input')].map((input) => input.getAttribute('aria-label'))
/** One recipe for each dinner, and a week for each list of them. All are far off, so that none is over. */
function kitchen(recipes: Record<string, string[]>, weeks: string[][], change: (state: AppStateV4) => AppStateV4 = (state) => state, canEdit = true) {
  const state = createEmptyAppState()
  for (const [id, ingredients] of Object.entries(recipes)) { state.meals.push({ id, name: id, active: true, safetyReview: 'approved' }); state.recipes.push({ id: `${id}-r`, mealId: id, title: id, ingredients }) }
  weeks.forEach((meals, week) => state.plans.push({ id: `w${week}`, confirmed: true, slots: meals.map((mealId, day) => ({ id: `s${week}${day}`, date: `2099-08-${String(3 + week * 7 + day).padStart(2, '0')}`, mealId, recipeId: `${mealId}-r` })) }))
  open(change(state), canEdit)
}
function open(state = saved(), canEdit = true) {
  cleanup()
  localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(state))
  render(<CanEdit value={canEdit}><App /></CanEdit>)
  go('Shop')
}
const mark = (label: string, how: 'available' | 'unavailable') => (state: AppStateV4) => setAvailability(state, 'w0', shoppingList(state, 'w0').rows.find((row) => row.label === label)!.id, how)

const chicken = { Curry: ['3 boneless skinless chicken breast'], Tacos: ['1.5 lb chicken breast'], Soup: ['6 cups shredded cooked chicken breast'] }
const combined = 'Chicken breast, 3 + 1.5 lb + 6 cups (cooked)'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/') })

describe('one item for one thing to buy', () => {
  it('lists three wordings as one item, with every wording in sight, and checks them together', () => {
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']])
    expect(list()).toEqual([combined])
    expect(screen.getByText('For Curry, Mon (3 boneless skinless chicken breast); Tacos, Tue (1.5 lbs chicken breast); Soup, Wed (6 cups shredded cooked chicken breast)')).toBeInTheDocument()
    expect(screen.getByText('0 of 1 checked')).toBeInTheDocument()
    fireEvent.click(box(combined))
    expect(statuses()).toEqual([['3 boneless skinless chicken breast', 'available'], ['1.5 lb chicken breast', 'available'], ['6 cups shredded cooked chicken breast', 'available']])
    expect(box(combined)).toBeChecked()
    expect(screen.getByText('1 of 1 checked')).toBeInTheDocument()
    fireEvent.click(box(`${combined} spoils soon`))
    expect(saved().plans[0].shopping!.items.every((item) => item.perishable)).toBe(true)
    fireEvent.click(box(combined))
    expect(statuses()?.map(([, how]) => how)).toEqual(['skipped', 'skipped', 'skipped'])
  })

  it('shows a partly checked item as such, and only changes the rest of it', () => {
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']], mark('1.5 lbs chicken breast', 'available'))
    expect(box(combined).indeterminate).toBe(true)
    expect(screen.getByText('Partly checked. You have 1.5 lbs chicken breast.')).toBeInTheDocument()
    click(`Mark the rest of ${combined} unavailable`)
    expect(statuses()).toEqual([['1.5 lb chicken breast', 'available'], ['3 boneless skinless chicken breast', 'unavailable'], ['6 cups shredded cooked chicken breast', 'unavailable']])
    expect(screen.getByText('Rest unavailable')).toBeInTheDocument()
    click(`Undo unavailable for ${combined}`)
    expect(statuses()?.map(([, how]) => how)).toEqual(['available', 'skipped', 'skipped'])
  })

  it('says which wording is unavailable, and undoes only that', () => {
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']], mark('1.5 lbs chicken breast', 'unavailable'))
    expect(screen.getByText('Only 1.5 lbs chicken breast is marked unavailable.')).toBeInTheDocument()
    click(`Undo unavailable for ${combined}`)
    expect(statuses()).toEqual([['1.5 lb chicken breast', 'skipped']])
  })

  it('still counts an item to get when only one of its wordings is unavailable', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']], mark('1.5 lbs chicken breast', 'unavailable'))
    click('Confirm shopping trip')
    expect(screen.getByText('Trip 1 is recorded. 1 item is still to get.')).toBeInTheDocument()
  })

  it('says that only some of it spoils soon, and marks the rest with one press', () => {
    const [one, two] = ['3 boneless skinless chicken breast', '1.5 lbs chicken breast']
    kitchen(chicken, [['Curry', 'Tacos']], (state) => {
      const both = mark(two, 'available')(mark(one, 'available')(state))
      return setPerishable(both, 'w0', shoppingList(both, 'w0').rows[0].id, true)
    })
    const spoils = () => box('Chicken breast, 3 + 1.5 lb spoils soon')
    expect([spoils().checked, spoils().indeterminate]).toEqual([false, true])
    fireEvent.click(spoils())
    expect([spoils().checked, spoils().indeterminate]).toEqual([true, false])
    expect(saved().plans[0].shopping!.items.map((item) => item.perishable)).toEqual([true, true])
    fireEvent.click(spoils())
    expect(saved().plans[0].shopping!.items.map((item) => item.perishable)).toEqual([false, false])
  })

  it('names the wording to adjust for a larger batch', () => {
    kitchen(chicken, [['Curry', 'Tacos']], (state) => { for (const recipe of state.recipes) recipe.leftoverQuantityMultiplier = 2; return state })
    expect(list()).toEqual(['Chicken breast, 3 + 3 lb'])
    expect(screen.getByText('Adjust the amount of 3 boneless skinless chicken breast by hand for the larger batch.')).toBeInTheDocument()
  })

  it('lets someone with a tablet code check what is not marked unavailable, and nothing else', () => {
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']], mark('1.5 lbs chicken breast', 'unavailable'), false)
    expect(screen.queryByText(/listed twice|Combined from/)).toBeNull()
    expect(screen.getByText('1.5 lbs chicken breast is marked unavailable, so a grown-up has to change that one.')).toBeInTheDocument()
    fireEvent.click(box(combined))
    expect(statuses()).toEqual([['1.5 lb chicken breast', 'unavailable'], ['3 boneless skinless chicken breast', 'available'], ['6 cups shredded cooked chicken breast', 'available']])
    fireEvent.click(box(combined))
    expect(statuses()?.map(([, how]) => how)).toEqual(['unavailable', 'skipped', 'skipped'])
    open(['3 boneless skinless chicken breast', '6 cups shredded cooked chicken breast'].reduce((state, label) => mark(label, 'unavailable')(state), saved()), false)
    expect(box(combined)).toBeDisabled()
    expect(screen.getByText('Marked unavailable, so a grown-up has to change this one.')).toBeInTheDocument()
  })
})

describe('names the family puts right', () => {
  const beans = { Stew: ['2 cups zorbo beans', '1 onion'], Salad: ['1 can white beans'], Chili: ['3 cups zorbo beans'], Wraps: ['2 cans white beans'] }
  const put = async (from: string, into: string) => {
    if (!screen.queryByLabelText('List this item')) fireEvent.click(screen.getByText('Is something listed twice?'))
    for (const [label, item] of [['List this item', from], ['as', into]]) {
      const select = await screen.findByLabelText<HTMLSelectElement>(label)
      fireEvent.change(select, { target: { value: [...select.options].find((option) => option.text === item)!.value } })
    }
    click('Combine')
  }

  it('remembers what was combined for the next week and after a reload, until it is taken back', async () => {
    kitchen(beans, [['Stew', 'Salad'], ['Chili', 'Wraps']])
    chooseWeek('w0')
    expect(list()).toEqual(['2 cups zorbo beans', '1 onion', '1 can white beans'])
    await put('2 cups zorbo beans', '1 can white beans')
    expect(screen.getByRole('status')).toHaveTextContent('Zorbo bean is listed as canned white bean from now on, in every week. You can undo this in Household.')
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Known ingredients' }))
    expect(list()).toEqual(['Canned white bean, 2 cups + 1 can', '1 onion'])
    open()
    chooseWeek('w1')
    expect(list()).toEqual(['Canned white bean, 3 cups + 2 cans'])
    expect(saved().recipes.map((recipe) => recipe.ingredients)).toEqual(Object.values(beans))

    fireEvent.click(screen.getByText('Combined from 2 wordings'))
    expect(screen.getByText('The name used here')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'List canned white bean separately' })).toBeNull()
    click('List zorbo bean separately')
    expect(screen.getByRole('status')).toHaveTextContent('Zorbo bean is no longer listed as canned white bean.')
    expect(list()).toEqual(['3 cups zorbo beans', '2 cans white beans'])
    expect(saved().household).not.toHaveProperty('groceryNames')

    await put('3 cups zorbo beans', '2 cans white beans')
    go('Household')
    const names = within(screen.getByRole('region', { name: 'Shopping list names' }))
    expect(names.getByText('zorbo bean is listed as canned white bean')).toBeInTheDocument()
    fireEvent.click(names.getByRole('button', { name: 'Remove zorbo bean is listed as canned white bean' }))
    expect(screen.getByRole('status')).toHaveTextContent('Removed. The shopping list goes by the recipes’ own words for zorbo bean again.')
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Shopping list names' }))
    go('Shop')
    expect(list()).toEqual(['3 cups zorbo beans', '2 cans white beans'])
  })

  it('keeps one wording on its own once the family says so', () => {
    kitchen(chicken, [['Curry', 'Tacos', 'Soup']], mark('6 cups shredded cooked chicken breast', 'available'))
    click('List cooked shredded chicken breast separately')
    expect(screen.getByRole('status')).toHaveTextContent('Cooked shredded chicken breast is listed separately from now on, in every week. You can undo this in Household.')
    expect(list()).toEqual(['Chicken breast, 3 + 1.5 lb', '6 cups shredded cooked chicken breast'])
    // How it stood stays with the wording it was for.
    expect(box('6 cups shredded cooked chicken breast')).toBeChecked()
    go('Household')
    expect(screen.getByText('cooked shredded chicken breast is listed on its own')).toBeInTheDocument()
  })

  it('refuses what a restriction sets apart, and stops following it when the restriction comes later', async () => {
    kitchen({ Toast: ['2 tbsp butter'], Rice: ['1 tbsp zorbo spread'] }, [['Toast', 'Rice']])
    const ask = vi.spyOn(window, 'confirm')
    await put('1 tbsp zorbo spread', '2 tbsp butter')
    expect(ask).not.toHaveBeenCalled()
    expect(list()).toEqual(['Butter, 3 tbsp'])
    const state = saved()
    state.household.hardRestrictions = [{ id: 'dairy', label: 'Dairy' }, { id: 'sesame', label: 'Sesame' }]
    open(state)
    expect(list()).toEqual(['2 tbsp butter', '1 tbsp zorbo spread'])
    await put('1 tbsp zorbo spread', '2 tbsp butter')
    expect(screen.getByRole('status')).toHaveTextContent('These may differ in a way that matters for Dairy. They stay separate.')
    go('Household')
    expect(screen.getByText('Not used now, because of your hard restrictions.')).toBeInTheDocument()
  })

  it('stops following a match when a restriction it knows nothing about comes later, until someone confirms it', async () => {
    kitchen({ Toast: ['2 cups chicken broth'], Rice: ['1 cup low sodium chicken broth'] }, [['Toast', 'Rice']])
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await put('1 cup low sodium chicken broth', '2 cups chicken broth')
    expect(ask).not.toHaveBeenCalled()
    expect(list()).toHaveLength(1)
    const state = saved()
    state.household.hardRestrictions = [{ id: 'salt', label: 'Low sodium' }]
    open(state)
    expect(list()).toHaveLength(2)
    go('Household')
    expect(screen.getByText('Not used now, because of your hard restrictions.')).toBeInTheDocument()
    go('Shop')
    await put('1 cup low sodium chicken broth', '2 cups chicken broth')
    expect(ask).toHaveBeenCalledOnce()
    expect(list()).toHaveLength(1)
    go('Household')
    expect(screen.queryByText('Not used now, because of your hard restrictions.')).not.toBeInTheDocument()
  })

  it('asks when it cannot tell, and follows only what was confirmed for the restrictions there are', async () => {
    kitchen({ Toast: ['2 cups zorbo flakes'], Rice: ['1 cup blick flakes'] }, [['Toast', 'Rice']], (state) => ({ ...state, household: { ...state.household, hardRestrictions: [{ id: 'dairy', label: 'Dairy' }] } }))
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await put('1 cup blick flakes', '2 cups zorbo flakes')
    expect(ask).toHaveBeenCalledWith('The app can’t tell whether these differ for Dairy: blick flake and zorbo flake.\n\nCombine them only if you checked that they are the same for that.')
    expect(list()).toHaveLength(2)
    expect(saved().household).not.toHaveProperty('groceryNames')
    ask.mockReturnValue(true)
    await put('1 cup blick flakes', '2 cups zorbo flakes')
    expect(list()).toEqual(['Zorbo flake, 3 cups'])
    expect(saved().household.groceryNames).toEqual([expect.objectContaining({ checkedFor: ['Dairy'] })])
    const state = saved()
    state.household.hardRestrictions.push({ id: 'sesame', label: 'Sesame' })
    open(state)
    expect(list()).toHaveLength(2)
    await put('1 cup blick flakes', '2 cups zorbo flakes')
    expect(ask).toHaveBeenLastCalledWith(expect.stringContaining('differ for Dairy and Sesame: '))
    expect(saved().household.groceryNames).toEqual([expect.objectContaining({ checkedFor: ['Dairy', 'Sesame'] })])
    expect(list()).toEqual(['Zorbo flake, 3 cups'])
  })

  it('shows what the household uses instead once, with the brand to avoid', () => {
    kitchen({ Wraps: ['2 tbsp mayo'], Slaw: ['1/4 cup mayonnaise'] }, [['Wraps', 'Slaw']], (state) => ({ ...state, household: { ...state.household, swaps: [{ id: 'x', from: 'mayo, mayonnaise', use: 'Acme spread', avoid: 'Golden Oven' }] } }))
    expect(list()).toEqual(['Acme spread, 2 tbsp + 1/4 cup, not Golden Oven'])
    expect(screen.getByText('Not Golden Oven')).toBeInTheDocument()
    expect(screen.getByText('Instead of 2 tbsp mayo; 1/4 cup mayonnaise')).toBeInTheDocument()
    expect(screen.queryByText(/Combined from/)).toBeNull()
  })
})
