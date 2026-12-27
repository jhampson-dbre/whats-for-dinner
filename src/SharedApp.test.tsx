import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { changedRecords, fromRecords, toRecords } from './state/records'
import type { AppStateV4 } from './state/schema'
import { APP_STATE_STORAGE_KEY, createEmptyAppState } from './state/storage'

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
  fireEvent.change(screen.getByLabelText('Plan to repair'), { target: { value: 'plan' } })
  fireEvent.change(screen.getByLabelText('Date to repair'), { target: { value: 'one' } })
  fireEvent.click(screen.getByRole('button', { name: 'Plans changed' }))
  fireEvent.click(screen.getByRole('button', { name: `Use recovery ${recovery}` }))
  await screen.findByText(/Repair preview/)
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
    expect(screen.queryByLabelText('Meal name Pilot meal')).not.toBeInTheDocument()
    expect(screen.queryByText('Import backup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset data' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Meal name'), { target: { value: 'Curry' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add meal' }))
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
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm weekly plan' }))
    expect(await screen.findByText('Weekly plan confirmed.')).toBeInTheDocument()
    expect(server.state().plans[0].slots).toHaveLength(7)

    fireEvent.change(screen.getByLabelText('Plan for shopping'), { target: { value: server.state().plans[0].id } })
    fireEvent.click(screen.getByRole('button', { name: 'Shopping done' }))
    expect(await screen.findByText('Shopping completion recorded.')).toBeInTheDocument()
    expect(server.state().plans[0].shopping?.items.length).toBeGreaterThan(0)
  })

  it('drops a weekly preview when a refresh finds someone else’s change', async () => {
    const server = serve(library())
    render(<App household={household} />)
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Preview weekly plan' }))
    expect(screen.getByText('Weekly plan preview')).toBeInTheDocument()
    await focus()
    expect(screen.getByText('Weekly plan preview')).toBeInTheDocument()

    server.write(rename('tacos', 'Fish tacos'))
    await focus()
    await waitFor(() => expect(screen.queryByText('Weekly plan preview')).not.toBeInTheDocument())
    expect(screen.getByLabelText('Meal name Fish tacos')).toBeInTheDocument()
    expect(screen.getByText(/Your household changed/)).toBeInTheDocument()
  })

  it('checks before confirming, so a stale repair is never applied', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    server.write(rename('soup', 'Lentil soup'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm repair' }))

    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    expect(screen.queryByText(/Repair preview/)).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(server.writes).toBe(0)

    await openRepair('Lentil soup')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm repair' }))
    expect(await screen.findByText('Plan repair confirmed.')).toBeInTheDocument()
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
    server.write((state) => ({ ...state, plans: state.plans.map((plan) => ({ ...plan, slots: plan.slots.map((slot) => slot.id === 'two' ? { id: 'two', date: slot.date, mealId: 'soup', recipeId: 'soup-recipe' } : slot) })) }))
    await focus()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Replace Tuesday’s leftovers' })).not.toBeInTheDocument())
  })

  it('saves the leftover choices on screen after the check, not the ones when it started', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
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
    expect(save()).toBeEnabled()
    fireEvent.click(save())
    fireEvent.click(screen.getAllByRole('button', { name: 'Replace missing leftovers' })[1])
    expect(await screen.findByText(nothingSaved)).toBeInTheDocument()
    expect(server.writes).toBe(0)
    fireEvent.click(save())
    await screen.findByText(/choices saved\./)
    expect(server.writes).toBe(1)
  })

  it.each([['the same dinner', 0], ['another dinner', 1]])('does not save a leftover review of %s reopened after deciding later during the check', async (_, index) => {
    const server = serve(twoShortfalls())
    render(<App household={household} />)
    await ready()
    const later = (row: number) => { fireEvent.click(screen.getByRole('button', { name: 'Decide later' })); fireEvent.click(screen.getAllByRole('button', { name: 'Replace missing leftovers' })[row]) }
    later(0)
    fireEvent.click(save())
    later(index)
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
    fireEvent.change(screen.getByLabelText('Meal name Soup'), { target: { value: 'Stew' } })
    fireEvent.click(save())
    fireEvent.change(screen.getByLabelText('Meal name Tacos'), { target: { value: 'Fish tacos' } })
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
    fireEvent.click(screen.getByRole('button', { name: 'Decide later' }))
    fireEvent.change(screen.getByLabelText('Plan to repair'), { target: { value: 'plan' } })
    fireEvent.change(screen.getByLabelText('Date to repair'), { target: { value: 'six' } })
    fireEvent.click(screen.getByRole('button', { name: 'Plans changed' }))
    server.write(rename('soup', 'Lentil soup'))
    await focus()
    expect(await screen.findByText(/Your household changed/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use recovery Lentil soup' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Replace Tuesday’s leftovers' })).not.toBeInTheDocument()
  })

  it('never says the leftover choices were saved when the household refuses them', async () => {
    const server = serve(shortfall())
    render(<App household={household} />)
    await ready()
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
    choose()
    server.fail = () => 503
    fireEvent.click(screen.getByRole('button', { name: 'Save both choices' }))
    expect(await screen.findByText(/Could not check for changes/)).toBeInTheDocument()
    expect(server.writes).toBe(0)
    expect(screen.getByLabelText(/^Cook 2x the recipe/)).toBeChecked()
  })

  it('does not confirm when it cannot check for changes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    server.fail = () => 503
    fireEvent.click(screen.getByRole('button', { name: 'Confirm repair' }))
    expect(await screen.findByText(/Could not check for changes/)).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
    expect(screen.getByText(/Repair preview/)).toBeInTheDocument()
  })

  it('keeps shopping ticks through an unrelated change and drops them when the list changed', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    fireEvent.change(screen.getByLabelText('Plan for shopping'), { target: { value: 'plan' } })
    fireEvent.click(screen.getByLabelText('Unavailable 1 cup tacos base'))
    server.write(rename('soup', 'Lentil soup'))
    await focus()
    await screen.findByLabelText('Meal name Lentil soup')
    expect(screen.getByLabelText('Unavailable 1 cup tacos base')).toBeChecked()

    server.write((state) => ({ ...state, recipes: state.recipes.map((recipe) => recipe.id === 'pasta-recipe' ? { ...recipe, ingredients: ['2 cups pasta base'] } : recipe) }))
    await focus()
    await screen.findByLabelText('Unavailable 2 cups pasta base')
    expect(screen.getByLabelText('Unavailable 1 cup tacos base')).not.toBeChecked()
  })

  it('says a change is unsaved, keeps it, and saves it on retry', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.fail = (method) => method === 'POST' ? 500 : undefined
    fireEvent.click(screen.getByRole('button', { name: 'Start cooking Tacos' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your last change is not saved yet')
    server.fail = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }))
    await ready()
    expect(server.state().plans[0].slots[0].cookingStartedAt).toBeTruthy()
  })

  it('names a conflicting change, shows the household version, and drops the draft only when asked', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    server.write(rename('tacos', 'Fish tacos'))
    fireEvent.change(screen.getByLabelText('Meal name Tacos'), { target: { value: 'Bean tacos' } })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed your household first')
    expect(alert).toHaveTextContent('Meal: Bean tacos')
    expect(alert).toHaveFocus()
    expect(screen.getByLabelText('Meal name Fish tacos')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Use the household’s version' }))
    await ready()
    expect(server.state().meals[0].name).toBe('Fish tacos')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lets cooking start again once someone else has resolved a review', async () => {
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    fireEvent.change(screen.getByLabelText('Hard restriction'), { target: { value: 'Nuts' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add restriction' }))
    await ready()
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
    fireEvent.change(screen.getByLabelText('Meal name Soup'), { target: { value: 'Stew' } })
    await screen.findByText(/Your last change is not saved yet/)
    for (const [label, value, button] of [['Diner name', 'Ben', 'Add diner'], ['Hard restriction', 'Peanuts', 'Add restriction'], ['Meal name', 'Curry', 'Add meal']]) {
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
    fireEvent.click(screen.getByRole('button', { name: 'Confirm repair' }))
    fireEvent.change(screen.getByLabelText('Meal name Soup'), { target: { value: 'Stew' } })
    await waitFor(() => expect(waiting).toHaveLength(2))
    await act(async () => { waiting[0]() })
    await act(async () => { waiting[1]() })
    await ready()
    expect(await screen.findByText('Could not check for changes, so nothing was confirmed. Try again.')).toBeInTheDocument()
    expect(server.state().plans.flatMap((plan) => plan.repairRevisions ?? [])).toEqual([])
  })

  it('confirms once when the button is pressed twice', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const server = serve(planned())
    render(<App household={household} />)
    await ready()
    await openRepair()
    const button = screen.getByRole('button', { name: 'Confirm repair' })
    fireEvent.click(button); fireEvent.click(button)
    await screen.findByText('Plan repair confirmed.')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(server.writes).toBe(1)
  })

  it('keeps planning after more weeks than one browser can hold', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const state = library()
    for (let index = 0; index < 100; index += 1) state.plans.push({ id: `old${index}`, slots: [] })
    const server = serve(state)
    render(<App household={household} />)
    await ready()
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
