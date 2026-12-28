import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { confirmTrip, setAvailability } from './domain/shoppingList'
import { changedRecords, fromRecords, toRecords } from './state/records'
import type { AppStateV4 } from './state/schema'
import { APP_STATE_STORAGE_KEY, createEmptyAppState } from './state/storage'
import { addMeal, addRestriction, editRecipe, fillRecipe, changeDinner, dinnerChoice, go, openDinner, pickDinner, saveDinner } from './test/screens'

const household = { householdId: '31a95af5-89dc-4858-9546-5c039852f63a', getAccessToken: async () => 'token' }

/** Minimal revisioned /api/records, installed as window.fetch. */
function serve(initial: AppStateV4) {
  const rows = toRecords(initial)
  const server = {
    revision: 0, writes: 0, fail: undefined as undefined | ((method: string) => number | undefined),
    state: () => fromRecords([...rows.values()]),
    write(change: (state: AppStateV4) => AppStateV4) {
      for (const row of changedRecords(rows, toRecords(change(server.state())))) rows.set(`${row.kind}:${row.id}`, row)
      server.revision += 1
    },
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const status = server.fail?.(init.method!)
    if (status) return Response.json({}, { status })
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body))
      if (body.expectedRevision !== server.revision) return Response.json({}, { status: 409 })
      for (const row of body.changes) rows.set(`${row.kind}:${row.id}`, row)
      server.revision += 1; server.writes += 1
      return Response.json({ revision: server.revision })
    }
    const params = new URL(input, 'https://dinner.example').searchParams
    if (params.has('revision') && Number(params.get('revision')) !== server.revision) return Response.json({}, { status: 409 })
    return Response.json({ revision: server.revision, nextCursor: null, records: [...rows.values()].map((row, seq) => ({ ...row, seq: seq + 1 })).filter((row) => row.kind === params.get('kind')) })
  })
  return server
}

function library() {
  const state = createEmptyAppState()
  state.household.diners.push({ id: 'ava', name: 'Ava', active: true })
  for (const [id, name] of [['tacos', 'Tacos'], ['pasta', 'Pasta'], ['soup', 'Soup']]) {
    state.meals.push({ id, name, active: true, recipeIds: [`${id}-recipe`], ...(id === 'tacos' && { recoveryMealIds: ['soup'] }) })
    state.recipes.push({ id: `${id}-recipe`, title: name, mealId: id, prepMinutes: 20, ingredients: [`1 cup ${id} base`] })
  }
  return state
}
function planned() {
  const state = library()
  state.plans.push({ id: 'plan', confirmed: true, slots: [{ id: 'one', date: '2026-08-17', mealId: 'tacos', recipeId: 'tacos-recipe' }, { id: 'two', date: '2026-08-18', mealId: 'pasta', recipeId: 'pasta-recipe' }] })
  return state
}
const rename = (id: string, name: string) => (state: AppStateV4): AppStateV4 => ({ ...state, meals: state.meals.map((meal) => meal.id === id ? { ...meal, name } : meal) })
const focus = () => act(async () => { window.dispatchEvent(new Event('focus')) })
const ready = () => screen.findByText('Saved for your household.')

async function openRepair(recovery = 'Soup') {
  changeDinner('one')
  pickDinner(recovery)
  await screen.findByText('What will change')
}

describe('shared household app', () => {
  afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('loads and saves household data without reading or changing data saved in this browser', async () => {
    const pilot = JSON.stringify({ ...createEmptyAppState(), meals: [{ id: 'pilot', name: 'Pilot meal', active: true }] })
    localStorage.setItem(APP_STATE_STORAGE_KEY, pilot)
    const server = serve(library())
    render(<App household={household} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your household')
    await ready()
    go('Recipes')
    expect(screen.queryByRole('button', { name: 'Pilot meal' })).not.toBeInTheDocument()
    go('Household')
    expect(screen.queryByText('Import backup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset data' })).not.toBeInTheDocument()

    addMeal('Curry')
    expect(screen.getByText('Saving for your household…')).toBeInTheDocument()
    await ready()
    expect(server.state().meals.map((meal) => meal.name)).toContain('Curry')
    expect(localStorage.getItem(APP_STATE_STORAGE_KEY)).toBe(pilot)
  })

  it('confirms a week and its shopping for the household', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    expect(await screen.findByText('Weekly plan confirmed.')).toBeInTheDocument()
    expect(server.state().plans[0].slots).toHaveLength(7)

    go('Shop')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
    expect(await screen.findByText(/^Trip 1 is recorded\./)).toBeInTheDocument()
    expect(server.state().plans[0].shopping?.items.length).toBeGreaterThan(0)
  })

  it('drops a weekly preview when a refresh finds someone else’s change', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByText('Weekly plan preview')).toBeInTheDocument()
    await focus()
    expect(screen.getByText('Weekly plan preview')).toBeInTheDocument()

    server.write(rename('tacos', 'Fish tacos'))
    await focus()
    await waitFor(() => expect(screen.queryByText('Weekly plan preview')).not.toBeInTheDocument())
    expect(screen.getByText(/Your household changed/)).toBeInTheDocument()
    go('Recipes')
    expect(screen.getByRole('button', { name: 'Fish tacos' })).toBeInTheDocument()
  })

  it('checks before confirming, so a stale repair is never applied', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    server.write(rename('soup', 'Lentil soup'))
    saveDinner()

    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    expect(screen.queryByText('What will change')).not.toBeInTheDocument()
    expect(server.writes).toBe(0)

    await openRepair('Lentil soup')
    saveDinner()
    expect(await screen.findByText('Dinner changed.')).toBeInTheDocument()
    expect(server.state().plans[0].slots[0].mealId).toBe('soup')
  })

  const shortfall = () => {
    const state = planned()
    state.meals[1].plannedLeftoverDinner = true
    state.plans[0].slots = [
      { id: 'one', date: '2026-08-17', mealId: 'pasta', recipeId: 'pasta-recipe', cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z', feedbackDismissed: true },
      { id: 'two', date: '2026-08-18', mealId: 'pasta', leftoverFromSlotId: 'one' },
    ]
    state.outcomes.push({ id: 'short', planId: 'plan', planSlotId: 'one', mealId: 'pasta', recipeId: 'pasta-recipe', leftoverCoverage: 'none' })
    return state
  }
  const choose = () => {
    fireEvent.change(screen.getByLabelText('New dinner for Tuesday'), { target: { value: 'meal:soup' } })
    fireEvent.click(screen.getByLabelText(/^Cook 2x the recipe/))
  }

  it('drops leftover repair choices made against an old version, then saves new ones', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
    go('Plan')
    choose()
    server.write(rename('soup', 'Lentil soup'))
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    expect(server.writes).toBe(0)
    expect(screen.getByLabelText(/^Cook 2x the recipe/)).not.toBeChecked()
    choose()
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    expect(await screen.findByText('Both choices saved. The dinner is replaced.')).toBeInTheDocument()
    expect(server.writes).toBe(1)
    expect(server.state().plans[0].slots[1].mealId).toBe('soup')
  })

  it('closes the leftover repair when someone else has already replaced the dinner', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
    go('Plan')
    server.write((state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'two' ? { id: 'two', date: slot.date, mealId: 'soup', recipeId: 'soup-recipe' } : slot) })) }))
    await focus()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Replace Tuesday’s leftovers' })).not.toBeInTheDocument())
  })

  it('saves the leftover choices on screen after the check, not the ones when it started', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
    go('Plan')
    choose()
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    fireEvent.change(screen.getByLabelText('New dinner for Tuesday'), { target: { value: 'meal:tacos' } })
    expect(await screen.findByText('Both choices saved. The dinner is replaced.')).toBeInTheDocument()
    expect(server.state().plans[0].slots[1].mealId).toBe('tacos')
  })

  // Without ingredients a review opens already complete: a suggested dinner, and stopping as the only next-time choice.
  const twoShortfalls = () => {
    const state = shortfall()
    state.recipes[1].ingredients = undefined
    state.plans[0].slots.push({ ...state.plans[0].slots[0], id: 'three', date: '2026-08-19' }, { id: 'four', date: '2026-08-20', mealId: 'pasta', leftoverFromSlotId: 'three' })
    state.outcomes.push({ ...state.outcomes[0], id: 'short-two', planSlotId: 'three' })
    return state
  }
  const save = () => screen.getByRole('button', { name: /^Save (both|all) choices$/ })
  const nothingSaved = /The review changed before it could be saved/

  it('does not save a leftover review that was opened while another was being checked', async () => {
    const server = serve(twoShortfalls())
    render(<App household={household} />)
    await ready()
    go('Plan')
    expect(save()).toBeEnabled()
    fireEvent.click(save())
    changeDinner('two')
    expect(await screen.findByText(nothingSaved)).toBeInTheDocument()
    expect(server.writes).toBe(0)
    fireEvent.click(save())
    await screen.findByText(/choices saved\./)
    expect(server.writes).toBe(1)
  })

  it.each([['the same dinner', 'two'], ['another dinner', 'four']])('does not save a leftover review of %s reopened after deciding later during the check', async (_, slotId) => {
    const server = serve(twoShortfalls())
    render(<App household={household} />)
    await ready()
    const later = (slotId: string) => { fireEvent.click(screen.getByRole('button', { name: 'Decide later' })); changeDinner(slotId) }
    go('Plan')
    later('two')
    fireEvent.click(save())
    later(slotId)
    expect(await screen.findByText(nothingSaved)).toBeInTheDocument()
    expect(server.writes).toBe(0)
  })

  it('does not save leftover choices that another edit reset during the check', async () => {
    const server = serve(twoShortfalls())
    render(<App household={household} />)
    await ready()
    const fetchNow = fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => { if (init.method === 'POST') await held; return fetchNow(input, init) })
    addMeal('Stew')
    go('Plan')
    fireEvent.click(save())
    addMeal('Curry')
    await act(async () => { release() })
    expect(await screen.findByText(nothingSaved)).toBeInTheDocument()
    await ready()
    expect(server.state().plans[0].repairRevisions).toBeUndefined()
    expect(server.state().plans[0].slots[1].leftoverFromSlotId).toBe('one')
  })

  it('keeps another repair open when someone else changes something unrelated', async () => {
    const state = shortfall()
    state.plans[0].slots.push({ id: 'six', date: '2026-08-22', mealId: 'tacos', recipeId: 'tacos-recipe' })
    const server = serve(state)
    render(<App household={household} />)
    await ready()
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Decide later' }))
    changeDinner('six')
    server.write(rename('soup', 'Lentil soup'))
    await focus()
    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    expect(dinnerChoice('Lentil soup')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Replace Tuesday’s leftovers' })).not.toBeInTheDocument()
  })

  it('never says the leftover choices were saved when the household refuses them', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
    go('Plan')
    choose()
    const fetchNow = fetch
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => init.method === 'POST' ? Response.json({}, { status: 400 }) : fetchNow(input, init))
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Drop this change' }))
    await ready()
    expect(screen.queryByText(/choices saved/)).not.toBeInTheDocument()
    expect(server.writes).toBe(0)
    expect(screen.getByRole('heading', { name: 'Replace Tuesday’s leftovers' })).toBeInTheDocument()
  })

  it('keeps the leftover choices when it cannot check for changes', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
    go('Plan')
    choose()
    server.fail = () => 503
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    expect(await screen.findByText(/Could not check for changes/)).toBeInTheDocument()
    expect(server.writes).toBe(0)
    expect(screen.getByLabelText(/^Cook 2x the recipe/)).toBeChecked()
  })

  it('does not confirm when it cannot check for changes', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    server.fail = () => 503
    saveDinner()
    expect(await screen.findByText(/Could not check for changes/)).toBeInTheDocument()
    expect(screen.getByText('What will change')).toBeInTheDocument()
  })

  it('saves each shopping check, and keeps it for the lines someone else did not change', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    go('Shop')
    fireEvent.click(screen.getByLabelText('1 cup tacos base'))
    await ready()
    fireEvent.click(screen.getByLabelText('1 cup pasta base'))
    await ready()
    expect(server.writes).toBe(2)
    server.write((state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'pasta-recipe' ? { ...recipe, ingredients: ['2 cups pasta sauce'] } : recipe) }))
    await focus()
    expect(await screen.findByLabelText('2 cups pasta sauce')).not.toBeChecked()
    expect(screen.getByLabelText('1 cup tacos base')).toBeChecked()
  })

  describe('while a screen stays open', () => {
    beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
    afterEach(() => { vi.useRealTimers() })
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    const check = (id: string) => (state: AppStateV4) => setAvailability(state, 'plan', id, 'available')
    /** Counts requests from here on. */
    const counted = (server: ReturnType<typeof serve>) => { const seen = { gets: 0 }; server.fail = (method) => { if (method === 'GET') seen.gets += 1; return undefined }; return seen }

    it('shows what someone else checked, without a word, and saves the next check with it', async () => {
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      go('Shop')
      await pass(100)
      server.write(check('one:0'))
      await pass(15_000)
      expect(screen.getByLabelText('1 cup tacos base')).toBeChecked()
      expect(screen.queryByText(/Your household changed/)).not.toBeInTheDocument()

      server.write((state) => setAvailability(state, 'plan', 'one:0', 'skipped'))
      fireEvent.click(screen.getByLabelText('1 cup pasta base'))
      await ready()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.queryByText(/Your household changed/)).not.toBeInTheDocument()
      expect(screen.getByLabelText('1 cup tacos base')).not.toBeChecked()
      expect(screen.getByLabelText('1 cup pasta base')).toBeChecked()
    })

    it('says why a trip was not recorded when the list changed as the button was pressed', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      go('Shop')
      await pass(100)
      server.write(check('one:0'))
      fireEvent.click(screen.getByRole('button', { name: 'Confirm shopping trip' }))
      expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
      expect(confirm).not.toHaveBeenCalled()
      expect(server.writes).toBe(0)
    })

    it('checks seldom once nobody touches it, at once when someone does, and never while hidden', async () => {
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      go('Shop')
      await pass(5 * 60_000)
      const idle = counted(server)
      await pass(10 * 60_000)
      expect(idle.gets).toBeLessThanOrEqual(6)
      const touched = counted(server)
      fireEvent.pointerDown(document.body)
      await pass(100)
      expect(touched.gets).toBe(1)
      const hidden = counted(server)
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      await pass(10 * 60_000)
      expect(hidden.gets).toBe(0)
    })

    it('says in Plan that a preview left there was reset by a change Shop picked up', async () => {
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      await openRepair()
      go('Shop')
      await pass(100)
      server.write(check('one:0'))
      await pass(15_000)
      expect(screen.queryByText(/Your household changed/)).not.toBeInTheDocument()
      fireEvent.click(screen.getByLabelText('1 cup pasta base'))
      await ready()
      go('Plan')
      expect(screen.getByText(/Your household changed/)).toBeInTheDocument()
      expect(screen.queryByText('What will change')).not.toBeInTheDocument()
      pickDinner('Soup')
      expect(screen.queryByText(/Your household changed/)).not.toBeInTheDocument()
      go('Shop')
      go('Plan')
      expect(screen.queryByText(/Your household changed/)).not.toBeInTheDocument()
    })

    it('says so too when the way back to Plan is the browser’s Back button', async () => {
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      await openRepair()
      go('Shop')
      await pass(100)
      server.write(check('one:0'))
      await pass(15_000)
      await act(async () => { window.history.back(); await vi.advanceTimersByTimeAsync(100) })
      expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
      expect(screen.queryByText('What will change')).not.toBeInTheDocument()
    })

    it.each<[string, (state: AppStateV4) => AppStateV4]>([['checks an item', check('one:0')], ['records a trip', (state) => confirmTrip(state, 'plan', '2026-08-16T10:00:00.000Z')]])('keeps asking to look at a changed dinner when someone else %s', async (_case, change) => {
      const server = serve(planned())
      render(<App household={household} />)
      await ready()
      editRecipe('Tacos', { 'Hands-on minutes': '25' })
      await ready()
      go('Plan')
      const marked = () => screen.queryAllByRole('button', { name: /^Keep/ }).length
      expect(marked()).toBeGreaterThan(0)
      go('Shop')
      await pass(100)
      server.write(change)
      await pass(15_000)
      go('Plan')
      expect(marked()).toBeGreaterThan(0)
    })

    it('follows on Today, except while a dinner is being given feedback', async () => {
      const state = planned()
      const date = new Intl.DateTimeFormat('en-CA').format(new Date())
      state.plans[0].slots[0] = { ...state.plans[0].slots[0], date, dinnerReadyAt: new Date().toISOString() }
      const server = serve(state)
      render(<App household={household} />)
      await ready()
      go('Today')
      await pass(100)
      server.write(rename('tacos', 'Fish tacos'))
      await pass(15_000)
      expect(screen.getAllByText(/Fish tacos/).length).toBeGreaterThan(0)
      fireEvent.click(screen.getByRole('button', { name: /^Add feedback/ }))
      const open = counted(server)
      await pass(60_000)
      expect(open.gets).toBe(0)
    })

    it('leaves a week that is being planned alone', async () => {
      const server = serve(library())
      render(<App household={household} />)
      await ready()
      go('Plan')
      fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
      server.write(rename('tacos', 'Fish tacos'))
      await pass(5 * 60_000)
      expect(screen.getByText('Weekly plan preview')).toBeInTheDocument()
    })
  })

  it('says a change is unsaved, keeps it, and saves it on retry', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    openDinner('one')
    server.fail = (method) => method === 'POST' ? 500 : undefined
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Tacos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your last change is not saved yet')
    fireEvent.click(screen.getByRole('button', { name: 'Dinner’s ready Tacos' }))
    expect(screen.getByRole('alert')).toHaveFocus()
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await ready()
    expect(server.state().plans[0].slots[0].cookingStartedAt).toBeTruthy()
  })

  it('names a conflicting change, shows the household version, and drops the draft only when asked', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write(rename('tacos', 'Fish tacos')); return 409 }
    editRecipe('Tacos', { 'Meal name': 'Bean tacos' })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed your household first')
    expect(alert).toHaveTextContent('Before: Tacos')
    expect(alert).toHaveTextContent('changed by someone elseFish tacos')
    expect(alert).toHaveTextContent('Your change, not savedBean tacos')
    expect(alert).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Fish tacos' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Use the household’s version' }))
    await ready()
    expect(server.state().meals[0].name).toBe('Fish tacos')
    expect(document.querySelector('.save-alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Meal name')).toHaveValue('Bean tacos')
  })

  it('replaces the household’s version with the unsaved change only when asked, and keeps the rest', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write((state) => rename('pasta', 'Lasagna')(rename('tacos', 'Fish tacos')(state))); return 409 }
    editRecipe('Tacos', { 'Meal name': 'Bean tacos' })
    fireEvent.click(await screen.findByRole('button', { name: 'Replace theirs with my change' }))
    expect(await screen.findByText('Your change is saved with the household’s version.')).toBeInTheDocument()
    expect(server.state().meals.map((meal) => meal.name)).toEqual(['Bean tacos', 'Lasagna', 'Soup'])
    expect(server.writes).toBe(1)
  })

  it('saves an unsaved change too when it does not touch what someone else changed', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write(rename('tacos', 'Fish tacos')); return 409 }
    addMeal('Curry')
    fireEvent.click(await screen.findByRole('button', { name: 'Save my change too' }))
    await ready()
    expect(server.state().meals.map((meal) => meal.name)).toEqual(['Fish tacos', 'Pasta', 'Soup', 'Curry'])
  })

  it('does not offer to save a dinner change over someone else’s start of cooking', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write((state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'one' ? { ...slot, cookingStartedAt: '2026-08-17T17:00:00.000Z' } : slot) })) })); return 409 }
    saveDinner()
    const alert = await screen.findByRole('alert')
    expect(within(alert).getAllByRole('button').map((button) => button.textContent)).toEqual(['Use the household’s version'])
  })

  it('saves nothing when another dinner is chosen while a repair is being checked', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    saveDinner()
    pickDinner('Takeout')
    expect(await screen.findByText(/^The review changed before it could be saved/)).toBeInTheDocument()
    expect(server.writes).toBe(0)
  })

  it('can still correct a recorded dinner after the household changes', async () => {
    const state = planned()
    Object.assign(state.plans[0].slots[0], { cookingStartedAt: '2026-08-17T17:00:00.000Z', dinnerReadyAt: '2026-08-17T18:00:00.000Z' })
    const server = serve(state)
    render(<App household={household} />)
    await ready()
    changeDinner('one')
    server.write(rename('soup', 'Lentil soup'))
    saveDinner()
    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show what will change' }))
    expect(screen.getByRole('heading', { name: 'Correct dinner for Monday, August 17' })).toHaveFocus()
    saveDinner()
    expect(await screen.findByText('Dinner changed.')).toBeInTheDocument()
    expect(server.state().plans[0].slots[0].mealId).toBeUndefined()
  })

  it('says when the household changes again while a conflict waits', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write(rename('tacos', 'Fish tacos')); return 409 }
    addMeal('Curry')
    await screen.findByRole('button', { name: 'Save my change too' })
    server.write(rename('tacos', 'Shrimp tacos'))
    await focus()
    expect(await screen.findByText(/changed again since this opened/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save my change too' }))
    await ready()
    expect(server.state().meals.map((meal) => meal.name)).toEqual(['Shrimp tacos', 'Pasta', 'Soup', 'Curry'])
  })

  it('saves a failed change by itself once the device is back online', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    server.fail = () => 503
    addMeal('Curry')
    await screen.findByText(/tried again when this device is back online/)
    server.fail = undefined
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await ready()
    expect(server.writes).toBe(1)
    expect(server.state().meals.at(-1)?.name).toBe('Curry')
  })

  it('loads the household by itself once the device is back online', async () => {
    const server = serve(library())
    server.fail = () => 503
    render(<App household={household} />)
    await screen.findByRole('heading', { name: 'Can’t load your household' })
    server.fail = undefined
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await ready()
  })

  it('leads a new, empty household to its first week', async () => {
    serve(createEmptyAppState())
    render(<App household={household} />)
    await ready()
    expect(screen.getByRole('heading', { name: 'Plan your first week' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add people' })).toHaveClass('primary')
  })

  it('lets cooking start again once someone else has resolved a review', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    addRestriction('Nuts')
    await ready()
    openDinner('one')
    expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeDisabled()
    server.write((state) => ({ ...state, meals: state.meals.map((meal) => ({ ...meal, safetyReview: 'approved' })) }))
    await focus()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start cooking Tacos' })).toBeEnabled())
  })

  it('keeps what was typed and returns to the notice when an unsaved change blocks a new one', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => method === 'POST' ? 500 : undefined
    editRecipe('Soup', { 'Meal name': 'Stew' })
    await screen.findByText(/Your last change is not saved yet/)
    for (const [screenName, label, value, button] of [['Recipes', 'Meal name', 'Curry', 'Add meal'], ['Household', 'Diner name', 'Ben', 'Add diner'], ['Household', 'Hard restriction', 'Peanuts', 'Add restriction']] as const) {
      go(screenName)
      if (screenName === 'Recipes') fireEvent.click(screen.getByRole('button', { name: 'Add a meal' }))
      const input = screen.getByLabelText(label)
      fireEvent.change(input, { target: { value } })
      input.focus()
      fireEvent.click(screen.getByRole('button', { name: button }))
      expect(input).toHaveValue(value)
      expect(screen.getByRole('alert')).toHaveFocus()
    }
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await ready()
    expect(screen.queryByText('Finish with your unsaved change first.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add restriction' }))
    await ready()
    await waitFor(() => expect(server.state().household.hardRestrictions).toEqual([expect.objectContaining({ label: 'Peanuts' })]))
  })

  it('keeps a recipe draft open when it cannot be saved, or someone else changed the same field', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => method === 'POST' ? 500 : undefined
    addMeal('Curry')
    await screen.findByText(/Your last change is not saved yet/)
    fillRecipe('Soup', { 'Hands-on minutes': '35' })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/What you typed here is kept/)).toBeInTheDocument()
    expect(screen.getByLabelText('Hands-on minutes')).toHaveValue('35')
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await ready()

    server.write((state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-recipe' ? { ...recipe, prepMinutes: 10 } : recipe) }))
    await focus()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/Someone else changed the hands-on minutes while you were editing, so nothing was saved/)).toBeInTheDocument()
    expect(screen.getByLabelText('Hands-on minutes')).toHaveValue('35')
    expect(server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')?.prepMinutes).toBe(10)
  })

  it('saves a recipe edit on top of an unrelated change that had not been seen yet', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    fillRecipe('Soup', { 'Method, one step per line': 'Simmer slowly' })
    server.write(rename('pasta', 'Penne'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: 'Edit meal and recipe' })
    expect(server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')?.instructions).toEqual(['Simmer slowly'])
    expect(server.state().meals.find((meal) => meal.id === 'pasta')?.name).toBe('Penne')
  })

  it('keeps the form and what was typed when someone saves in the same moment', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    fillRecipe('Soup', { 'Method, one step per line': 'Simmer slowly' })
    server.fail = (method) => { if (method !== 'POST') return undefined; server.fail = undefined; server.write(rename('pasta', 'Penne')); return 409 }
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use the household’s version' }))
    await ready()
    expect(screen.getByLabelText('Method, one step per line')).toHaveValue('Simmer slowly')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: 'Edit meal and recipe' })
    expect(server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')?.instructions).toEqual(['Simmer slowly'])
  })

  it('lets nobody type while a recipe is being saved, and goes on from a save that was retried', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    const method = () => screen.getByLabelText('Method, one step per line')
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    fillRecipe('Soup', { 'Method, one step per line': 'Simmer' })
    server.fail = (verb) => verb === 'POST' ? 500 : undefined
    save()
    expect(method().closest('[inert]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    await screen.findByText(/This is not saved/)
    expect(method().closest('[inert]')).toBeNull()
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await ready()
    fireEvent.change(method(), { target: { value: 'Simmer\nServe' } })
    save()
    await screen.findByRole('button', { name: 'Edit meal and recipe' })
    expect(server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')?.instructions).toEqual(['Simmer', 'Serve'])
  })

  it.each([['fails', 500, 'Try saving again'], ['meets another change', 409, 'Use the household’s version']] as const)('keeps someone else’s ingredients when a save %s and the form is saved again', async (_case, status, settle) => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    const soup = () => server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    fillRecipe('Soup', { 'Method, one step per line': 'Simmer' })
    server.write((state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-recipe' ? { ...recipe, ingredients: ['1 cup peanuts'] } : recipe) }))
    server.fail = (verb) => { if (verb !== 'POST') return undefined; server.fail = undefined; if (status === 409) server.write(rename('pasta', 'Penne')); return status }
    save()
    fireEvent.click(await screen.findByRole('button', { name: settle }))
    await ready()
    fireEvent.change(screen.getByLabelText('Method, one step per line'), { target: { value: 'Simmer\nServe' } })
    save()
    await screen.findByRole('button', { name: 'Edit meal and recipe' })
    expect(soup()).toMatchObject({ ingredients: ['1 cup peanuts'], instructions: ['Simmer', 'Serve'] })
  })

  it('says so when an edit is refused after its form was left', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    fillRecipe('Soup', { 'Hands-on minutes': '35' })
    server.write((state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'soup-recipe' ? { ...recipe, prepMinutes: 10 } : recipe) }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    go('Household')
    expect(await screen.findByText('Your changes to Soup were not saved. Open it and make them again.')).toBeInTheDocument()
  })

  it('still saves an edit when another change is made while it checks for updates', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    fillRecipe('Soup', { 'Hands-on minutes': '35' })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    addMeal('Curry')
    await waitFor(() => expect(server.state().recipes.find((recipe) => recipe.id === 'soup-recipe')?.prepMinutes).toBe(35))
    expect(server.state().meals.map((meal) => meal.name)).toContain('Curry')
  })

  it('checks the meal that has a recipe now, and keeps the form when its recipe joins a meal', async () => {
    const state = library()
    state.household.hardRestrictions.push({ id: 'nuts', label: 'Nuts' })
    state.recipes.push({ id: 'loose', title: 'Loose stew', ingredients: ['1 cup beans'] })
    const server = serve(state)
    render(<App household={household} />)
    await ready()
    fillRecipe('Loose stew', { 'Ingredients, one per line': '1 cup peanuts' })
    server.write((current) => ({ ...current, recipes: current.recipes.map((recipe) => recipe.id === 'loose' ? { ...recipe, mealId: 'pasta' } : recipe), meals: current.meals.map((meal) => meal.id === 'pasta' ? { ...meal, recipeIds: [...meal.recipeIds!, 'loose'], safetyReview: 'approved' } : meal) }))
    await focus()
    expect(screen.getByLabelText('Ingredients, one per line')).toHaveValue('1 cup peanuts')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(server.state().recipes.find((recipe) => recipe.id === 'loose')?.ingredients).toEqual(['1 cup peanuts']))
    expect(server.state().meals.find((meal) => meal.id === 'pasta')?.safetyReview).toBe('unknown')
  })

  it('never saves a restriction for a diner who was removed while the form was open', async () => {
    const state = planned()
    state.plans[0].slots[0].expectedDinerIds = ['ava']
    const server = serve(state)
    render(<App household={household} />)
    await ready()
    go('Household')
    fireEvent.change(screen.getByLabelText('Hard restriction'), { target: { value: 'Peanuts' } })
    fireEvent.change(screen.getByLabelText('Applies to'), { target: { value: 'ava' } })
    server.write((current) => ({ ...current, household: { ...current.household, diners: [{ id: 'ava', name: 'Ava', active: false }] } }))
    await focus()
    expect(screen.getByLabelText('Applies to')).toHaveDisplayValue('Choose who')
    fireEvent.click(screen.getByRole('button', { name: 'Add restriction' }))
    expect(screen.getByText('Choose who this restriction applies to.')).toBeInTheDocument()
    expect(screen.getByLabelText('Hard restriction')).toHaveValue('Peanuts')
    fireEvent.change(screen.getByLabelText('Applies to'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add restriction' }))
    await waitFor(() => expect(server.state().household.hardRestrictions).toMatchObject([{ label: 'Peanuts' }]))
    expect(server.state().household.hardRestrictions[0]).not.toHaveProperty('dinerId')
  })

  it('shows who has access in Household, and also when the household cannot be loaded', async () => {
    const server = serve(library())
    const view = render(<App household={household} access={<p>Who has access</p>} />)
    await ready()
    expect(screen.queryByText('Who has access')).not.toBeInTheDocument()
    go('Household')
    expect(screen.getByText('Who has access')).toBeInTheDocument()
    view.unmount()
    server.fail = () => 500
    render(<App household={household} access={<p>Who has access</p>} />)
    await screen.findByText(/^Your household could not be loaded\./)
    expect(screen.getByText('Who has access')).toBeInTheDocument()
  })

  it('uses the newest session after signing in again', async () => {
    serve(library())
    const session = (token: string | null) => ({ householdId: household.householdId, getAccessToken: async () => token })
    const view = render(<App household={session(null)} />)
    await screen.findByText('Sign in again to see your household.')
    view.rerender(<App household={session('renewed')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await ready()
  })

  it('says that nothing was confirmed when another edit interrupts the check', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    const fetchNow = fetch
    const waiting: (() => void)[] = []
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => { await new Promise<void>((resolve) => { waiting.push(resolve) }); return fetchNow(input, init) })
    saveDinner()
    addMeal('Curry')
    await waitFor(() => expect(waiting).toHaveLength(2))
    await act(async () => { waiting[0]() })
    await act(async () => { waiting[1]() })
    await ready()
    expect(await screen.findByText('Could not check for changes, so nothing was confirmed. Try again.')).toBeInTheDocument()
    expect(server.state().plans.flatMap((plan) => plan.repairRevisions ?? [])).toEqual([])
  })

  it('confirms once when the button is pressed twice', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    const button = screen.getByRole('button', { name: 'Save this change' })
    fireEvent.click(button); fireEvent.click(button)
    await screen.findByText('Dinner changed.')
    expect(server.writes).toBe(1)
  })

  it('keeps planning after more weeks than one browser can hold', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = library()
    for (let index = 0; index < 100; index += 1) state.plans.push({ id: `old${index}`, slots: [] })
    const server = serve(state)
    render(<App household={household} />)
    await ready()
    go('Plan')
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    await screen.findByText('Weekly plan confirmed.')
    expect(server.state().plans).toHaveLength(101)
  })

  it('removes household content when access is revoked', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = () => 403
    await focus()
    expect(await screen.findByText(/no longer have access/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Tacos')
  })

  it('offers another try when the household cannot be loaded', async () => {
    const server = serve(library())
    server.fail = () => 500
    render(<App household={household} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await screen.findByRole('button', { name: 'Try again' })
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await ready()
  })
})
