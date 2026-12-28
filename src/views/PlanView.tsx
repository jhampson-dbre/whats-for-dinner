import type { ReactNode } from 'react'
import { handsOnMinutes, leftoverConsumer } from '../domain/dinnerIssues'
import type { buildWeeklyPlan } from '../domain/weeklyPlan'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { Icon } from '../ui/Icon'
import { dateRange, fullDate, shortWeekday, weekday } from '../ui/dates'
import { LeftoverAlerts } from './LeftoverAlerts'
import { CapacitySelect, WeekChoice } from './controls'
import { count, dinnerName, dinnerTitle, issueText, type Capacity, type Dinner, type Issue, type Plan, type Slot } from './dinners'

function Day({ date }: { date: string }) {
  return <div className="day">{shortWeekday(date)}<strong>{Number(date.slice(-2))}</strong></div>
}

type Editing = { slotId: string; panel: ReactNode }
type RowActions = {
  onOpen: (slotId: string) => void
  onChange: (slotId: string) => void
  onStopChanging: () => void
  onKeep: (slotId: string) => void
  onReviewMeal: (mealId: string) => void
  onCapacity: (date: string, capacity: Capacity) => void
}

function DinnerRow({ state, plan, slot, issues, editing, actions }: { state: AppStateV4; plan: Plan; slot: Slot; issues: Issue[]; editing?: Editing; actions: RowActions }) {
  const canEdit = useCanEdit()
  const source = plan.slots.find((item) => item.id === slot.leftoverFromSlotId)
  const recipe = state.recipes.find((item) => item.id === slot.recipeId)
  const { minutes } = handsOnMinutes(state, slot)
  const name = dinnerName(state, slot)
  const date = fullDate(slot.date)
  const open = editing?.slotId === slot.id
  const notes = slot.dinnerReadyAt ? ['Dinner recorded']
    : !slot.mealId ? ['Nothing to cook']
      : leftoverConsumer(slot) ? [source ? `From ${weekday(source.date)}` : 'Confirmed leftovers']
        : [...(recipe && recipe.title !== name ? [recipe.title] : []), minutes === undefined ? 'Hands-on time unknown' : `${Math.round(minutes)} min hands-on`, ...(slot.cookingStartedAt ? ['Cooking started'] : [])]
  return <li className="dinner-row">
    <Day date={slot.date} />
    <div className="dinner">
      <button className="dinner-title" aria-label={`Open ${dinnerTitle(state, slot)} on ${date}`} onClick={() => actions.onOpen(slot.id)}>{dinnerTitle(state, slot)}</button>
      <p className="row-notes">{notes.join(' · ')}</p>
    </div>
    <div className="row-controls">
      <CapacitySelect state={state} date={slot.date} disabled={Boolean(slot.dinnerReadyAt)} onChange={actions.onCapacity} />
      {slot.dinnerReadyAt
        ? <button className="text-button" id={`change-${slot.id}`} aria-label={`History for ${date}`} onClick={() => actions.onOpen(slot.id)}>History</button>
        : canEdit && <button className="text-button" id={`change-${slot.id}`} aria-expanded={open} aria-label={`${open ? 'Close' : 'Change'} dinner for ${date}`} onClick={() => open ? actions.onStopChanging() : actions.onChange(slot.id)}>{open ? 'Close' : 'Change'}</button>}
    </div>
    {issues.length > 0 && <div className="row-issue">
      {issues.map((issue) => <p key={issue}>{issueText(state, slot, issue, canEdit)}</p>)}
      {canEdit && issues.includes('compatibility') && <button className="text-button" onClick={() => actions.onReviewMeal(slot.mealId!)}>Review this meal</button>}
      {canEdit && issues.length === 1 && issues[0] === 'changed' && <button className="text-button" aria-label={`Keep dinner for ${date}`} onClick={() => actions.onKeep(slot.id)}>Keep it</button>}
    </div>}
    {open && <div className="inline-editor">{editing.panel}</div>}
  </li>
}

type Preview = ReturnType<typeof buildWeeklyPlan>
export type WeekSetupProps = {
  state: AppStateV4
  startDate: string
  preview?: Preview
  takeoutDates: string[]
  optionalAction: 'fallback' | 'use' | 'adapt' | 'reject'
  /** One browser holds a limited number of weeks. */
  full: boolean
  onStartDate: (date: string) => void
  onPreview: () => void
  onTakeout: (date: string) => void
  onCapacity: (date: string, capacity: Capacity) => void
  onOptional: (action: 'use' | 'adapt' | 'reject') => void
  onConfirm: () => void
  onCancel?: () => void
}

/** Chooses seven dinners. Nothing is saved until the week is confirmed. */
export function WeekSetup({ state, startDate, preview, takeoutDates, optionalAction, full, onStartDate, onPreview, onTakeout, onCapacity, onOptional, onConfirm, onCancel }: WeekSetupProps) {
  const name = (mealId?: string) => state.meals.find((meal) => meal.id === mealId)?.name
  const takeoutButton = (date: string) => <button className="text-button" aria-label={`${takeoutDates.includes(date) ? 'Use planned meal' : 'Plan takeout'} for ${fullDate(date)}`} onClick={() => onTakeout(date)}>{takeoutDates.includes(date) ? 'Use planned meal' : 'Plan takeout'}</button>
  const optional = preview?.kind === 'plan' ? preview.optional : undefined
  return <section className="surface week-setup" aria-labelledby="week-setup-heading">
    <h2 id="week-setup-heading" tabIndex={-1}>Plan a week</h2>
    <p className="muted">Seven dinners from the meals you know. Set a night to quick or hands-off when there is less time to cook.</p>
    <div className="actions">
      <label>Week starts<input type="date" value={startDate} onChange={(event) => onStartDate(event.target.value)} /></label>
      <button className={preview ? undefined : 'primary'} onClick={onPreview} disabled={!startDate}>Preview weekly plan</button>
      {onCancel && <button className="text-button" onClick={onCancel}>Cancel</button>}
    </div>
    {preview && <div className="weekly-plan-preview">
      <h3>Weekly plan preview</h3>
      {preview.kind === 'plan' ? <>
        <p className="muted">{dateRange(preview.slots.map((slot) => slot.date))}. The dinners aren’t saved until you confirm them. A night’s setting is saved right away.</p>
        <ol className="week-list">{preview.slots.map((slot) => <li className="dinner-row" key={slot.date}>
          <Day date={slot.date} />
          <div className="dinner">
            <p className="dinner-title">{takeoutDates.includes(slot.date) ? 'Takeout' : name(slot.mealId)}{slot.leftoverFrom !== undefined && ' leftovers'}</p>
            <details><summary>Why this dinner?</summary><p className="small">{slot.confidence} · {slot.score} reliability points. {slot.reasons.join(' ')}</p></details>
          </div>
          <div className="row-controls"><CapacitySelect state={state} date={slot.date} disabled={takeoutDates.includes(slot.date)} onChange={onCapacity} />{takeoutButton(slot.date)}</div>
        </li>)}</ol>
        {optional && <div className="alert">
          <p>Optional unfamiliar meal: {name(optional.mealId)}. No action keeps familiar fallback {name(optional.fallbackMealId)}.</p>
          <p className="actions"><button onClick={() => onOptional('use')}>Use this meal</button><button onClick={() => onOptional('adapt')}>Make it work for us</button><button onClick={() => onOptional('reject')}>Not for us</button></p>
          {optionalAction !== 'fallback' && <p>{optionalAction === 'adapt' && !state.meals.find((meal) => meal.id === optional.mealId)?.adaptations?.length ? 'No saved shared adaptation is available, so the familiar fallback remains selected.'
            : optionalAction === 'reject' ? 'The familiar fallback remains selected.'
              : preview.slots.some((slot) => slot.mealId === optional.mealId) ? 'Your chosen unfamiliar meal is in this preview.' : 'That unfamiliar meal cannot fit the first cooking night, so the familiar fallback remains selected.'}</p>}
        </div>}
        <button className="primary" onClick={onConfirm} disabled={full && !state.plans.some((plan) => plan.confirmed && plan.slots.some((slot) => !slot.dinnerReadyAt && preview.slots.some((item) => item.date === slot.date)))}>Confirm weekly plan</button>
      </> : preview.kind === 'no-eligible' && preview.blockedDates.length ? preview.blockedDates.map(({ date, capacity }) => <div key={date}>
        <p><strong>{fullDate(date)} needs {capacity === 'hands-off' ? 'a hands-off' : capacity === 'constrained' ? 'a quick' : 'an eligible'} dinner.</strong> {capacity === 'hands-off' ? 'Mark a slow-cooker recipe, plan leftovers, change this night to quick, or plan takeout.'
          : capacity === 'constrained' ? 'Change this night to hands-on, add a meal that takes 30 minutes hands-on or less, or plan takeout.' : 'Add or confirm a meal, or plan takeout.'}</p>
        <div className="actions"><CapacitySelect state={state} date={date} onChange={onCapacity} />{takeoutButton(date)}</div>
      </div>) : <p>{preview.nextStep}</p>}
      {preview.excluded.length > 0 && <details><summary>{count(preview.excluded.length, 'meal exclusion')}</summary><ul>{preview.excluded.map((item) => <li key={`${item.mealId}-${item.reason}`}>{name(item.mealId)}: {item.reason}</li>)}</ul></details>}
    </div>}
  </section>
}

export function PlanView({ state, plans, plan, failed, issuesFor, editing, start, setup, onChoose, onPlanAnother, onShop, onReplace, actions }: {
  state: AppStateV4
  plans: Plan[]
  plan?: Plan
  /** Dinners in other weeks whose planned leftovers did not work out. */
  failed: Dinner[]
  issuesFor: (plan: Plan, slot: Slot) => Issue[]
  editing?: Editing
  /** The steps to a first week, shown until there is one. */
  start: ReactNode
  /** The form for a new week, while it is open. */
  setup?: ReactNode
  onChoose: (planId: string) => void
  onPlanAnother: () => void
  onShop: () => void
  onReplace: (dinner: Dinner) => void
  actions: RowActions
}) {
  const canEdit = useCanEdit()
  if (!plans.length) return <>{start}{setup}</>
  const tools = <div className="plan-tools"><WeekChoice plans={plans} plan={plan} onChoose={onChoose} />{canEdit && !setup && <button className="text-button" id="plan-another" onClick={onPlanAnother}>Plan another week</button>}</div>
  const alerts = <LeftoverAlerts failed={failed} onChange={onReplace} />
  if (!plan) return <>{setup}{tools}{alerts}<p className="empty-state">Several weeks are confirmed. Choose the one to look at.</p></>
  const issues = plan.slots.map((slot) => ({ slot, issues: issuesFor(plan, slot) }))
  const waiting = issues.filter((item) => item.issues.length)
  const has = (...kinds: Issue[]) => issues.some((item) => item.issues.some((issue) => kinds.includes(issue)))
  const planned = plan.slots.filter((slot) => slot.mealId)
  const leftovers = planned.filter(leftoverConsumer).length
  const unlisted = planned.some((slot) => !leftoverConsumer(slot) && !state.recipes.some((recipe) => (recipe.id === slot.recipeId || recipe.mealId === slot.mealId) && recipe.ingredients?.length))
  const readiness: Array<[boolean, string]> = [
    has('compatibility', 'inactive') ? [false, 'A dinner needs its meal checked'] : [true, 'Every meal is compatible'],
    has('capacity') ? [false, 'A dinner doesn’t fit its night'] : [true, 'Every dinner fits its night'],
    has('leftovers', 'failed-leftovers') ? [false, 'A leftover dinner needs replacing'] : [true, leftovers ? 'Leftover dinners have a source' : 'No leftover dinners planned'],
    has('ingredient') ? [false, 'A dinner needs something unavailable'] : [!unlisted, unlisted ? 'Some meals have no ingredient list' : 'Ingredients are on the shopping list'],
  ]
  const why = plan.slots.filter((slot) => slot.scoreReasons?.length)
  return <>
    {setup}
    {tools}
    {alerts}
    {waiting.length > 0 && <p className="alert">{count(waiting.length, 'dinner needs', 'dinners need')} a look: {waiting.map(({ slot }) => weekday(slot.date)).join(', ')}.</p>}
    <div className="side-layout">
      <section className="week-board" aria-labelledby="week-heading">
        <div className="board-heading"><h2 id="week-heading" tabIndex={-1}>{count(plan.slots.length, 'dinner')}</h2><p>{count(planned.length - leftovers, 'cooking night')} · {count(leftovers, 'leftover night')}{planned.length < plan.slots.length && ` · ${plan.slots.length - planned.length} takeout`}</p></div>
        <ol className="week-list">{issues.map((item) => <DinnerRow key={item.slot.id} state={state} plan={plan} slot={item.slot} issues={item.issues} editing={editing} actions={actions} />)}</ol>
      </section>
      <aside aria-label="Week readiness">
        <h2>Week readiness</h2>
        <ul className="readiness-list">{readiness.map(([ready, text]) => <li key={text}><Icon name={ready ? 'check' : 'alert'} />{text}</li>)}</ul>
        {why.length > 0 && <details><summary>Why these dinners?</summary><ul className="small">{why.map((slot) => <li key={slot.id}>{shortWeekday(slot.date)}: {slot.scoreReasons!.join(' ')}</li>)}</ul></details>}
        {!setup && <div className="action-dock"><button className="next-shopping" onClick={onShop}>Review shopping</button></div>}
      </aside>
    </div>
  </>
}
