import type { ReactNode } from 'react'
import { dinnerRecipe, handsOnMinutes, leftoverConsumer } from '../domain/dinnerIssues'
import { correctedOutcomes } from '../domain/outcomes'
import { effectiveCapacity } from '../domain/weeklyPlan'
import { recipeSwaps, shownLine, usedLines } from '../domain/swaps'
import { IngredientText } from './Swaps'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { Icon } from '../ui/Icon'
import { fullDate, weekday } from '../ui/dates'
import { dinnerName, dinnerTitle, feedbackText, issueText, planDates, type Dinner, type Issue } from './dinners'
import { LeftoverAlerts } from './LeftoverAlerts'

type Outcome = AppStateV4['outcomes'][number]

export type TodayActions = {
  onChoose: (dinner: Dinner) => void
  onStart: (dinner: Dinner) => void
  onReady: (dinner: Dinner) => void
  onRecordWithoutTiming: (dinner: Dinner) => void
  onChange: (dinner: Dinner) => void
  onKeep: (dinner: Dinner) => void
  onFeedback: (dinner: Dinner, correctionId?: string) => void
  onReviewMeal: (mealId: string) => void
  onRecipe: (mealId: string, recipeId: string) => void
  onPlan: () => void
}

function Feedback({ state, outcome }: { state: AppStateV4; outcome: Outcome }) {
  return <p className="small">{feedbackText(state, outcome)}</p>
}

export function TodayView({ state, today, first, upcoming, dinners, dinner, issues, failed, repair, feedback, actions }: {
  state: AppStateV4
  today: string
  /** No week has been confirmed yet. */
  first: boolean
  /** The next confirmed dinner after today. */
  upcoming?: Dinner
  /** Every confirmed dinner for today. */
  dinners: Dinner[]
  /** The one to show: today's when it is the only one, or the one that was opened. */
  dinner?: Dinner
  issues: Issue[]
  /** Dinners whose planned leftovers did not work out. */
  failed: Dinner[]
  repair?: ReactNode
  feedback?: ReactNode
  actions: TodayActions
}) {
  const canEdit = useCanEdit()
  if (!dinner) return <><LeftoverAlerts failed={failed} onChange={actions.onChange} />{dinners.length > 1 ? <section className="empty-state">
    <h2>Choose today’s dinner</h2>
    <p>More than one confirmed week includes today.</p>
    <ul className="action-list">{dinners.map((item) => <li key={item.slot.id}><span><strong>{dinnerTitle(state, item.slot)}</strong><small>Week of {planDates(item.plan)}</small></span><button aria-label={`Use ${dinnerTitle(state, item.slot)}, week of ${planDates(item.plan)}`} onClick={() => actions.onChoose(item)}>Use this dinner</button></li>)}</ul>
  </section> : <section className="empty-state">
    <h2>{first ? 'Today’s dinner will show here' : 'No confirmed dinner for today'}</h2>
    <p>{first ? canEdit ? 'Plan your first week, and each day opens on what to cook.' : 'Once a week is planned, each day opens on what to cook.' : upcoming ? `Next is ${dinnerTitle(state, upcoming.slot)} on ${fullDate(upcoming.slot.date)}.` : canEdit ? 'Plan a week, or open a dinner from a confirmed one.' : 'You can open a dinner from a confirmed week.'}</p>
    <button className="primary" onClick={actions.onPlan}>{first && canEdit ? 'Plan your first week' : 'Go to Plan'}</button>
  </section>}</>

  const { plan, slot } = dinner
  const name = dinnerName(state, slot)
  const recipe = dinnerRecipe(state, slot)
  const cooks = Boolean(slot.mealId) && !leftoverConsumer(slot)
  const { minutes, recorded } = handsOnMinutes(state, slot)
  const capacity = effectiveCapacity(state, slot.date)
  const source = plan.slots.find((item) => item.id === slot.leftoverFromSlotId)
  const sourcePending = Boolean(source && !source.dinnerReadyAt)
  const blocked = issues.length > 0
  const diners = state.household.diners.filter((diner) => slot.expectedDinerIds ? slot.expectedDinerIds.includes(diner.id) : diner.active)
  const outcomes = state.outcomes.filter((item) => item.planId === plan.id && item.planSlotId === slot.id)
  const outcome = correctedOutcomes(outcomes).at(-1)
  const earlier = outcomes.filter((item) => item !== outcome)
  const elapsed = slot.cookingStartedAt && slot.dinnerReadyAt ? Math.round((Date.parse(slot.dinnerReadyAt) - Date.parse(slot.cookingStartedAt)) / 60_000) : undefined
  const changes = plan.repairRevisions?.filter((revision) => revision.slotId === slot.id).length ?? 0
  return <>
    <LeftoverAlerts failed={failed.filter((item) => item.slot.id !== slot.id)} onChange={actions.onChange} />
    <div className="side-layout">
      <section className="today-meal" aria-labelledby="dinner-heading">
        <h2 id="dinner-heading" tabIndex={-1}>{dinnerTitle(state, slot)}</h2>
        <p className="row-notes">{!slot.mealId ? 'Your household chose takeout.' : source ? `Serve or reheat what ${weekday(source.date)}’s cooking left.` : !cooks ? 'Serve or reheat confirmed leftovers.' : `${minutes === undefined ? 'Hands-on time unknown' : `${Math.round(minutes)} min hands-on${recorded ? ', as you’ve recorded' : ''}`}${recipe?.yield ? ` · Makes ${recipe.yield}` : ''}`}</p>
        {capacity !== 'normal' && <p><span className="badge">{capacity === 'hands-off' ? 'Hands-off night' : 'Quick night'}</span></p>}
        {diners.length > 0 && <p className="muted">At dinner: {diners.map((diner) => diner.name).join(', ')}</p>}
        {blocked && <div className="row-issue">
          {issues.map((issue) => <p key={issue}>{issueText(state, slot, issue, canEdit)}</p>)}
          {canEdit && issues.includes('compatibility') && <button className="text-button" onClick={() => actions.onReviewMeal(slot.mealId!)}>Review this meal</button>}
          {canEdit && issues.length === 1 && issues[0] === 'changed' && <button className="text-button" onClick={() => actions.onKeep(dinner)}>Keep it</button>}
        </div>}
        {slot.dinnerReadyAt ? <>
          <p className="recorded"><Icon name="check" />Dinner recorded{elapsed !== undefined ? ` · ${elapsed < 1 ? 'less than a minute' : `${elapsed} min`} from start to ready` : cooks ? ' · cooking time unknown' : ''}</p>
          {outcome && !feedback && <Feedback state={state} outcome={outcome} />}
          {canEdit && <div className="actions">
            {!feedback && <button className={outcome ? undefined : 'primary'} onClick={() => actions.onFeedback(dinner, outcome?.id)}>{outcome ? 'Correct feedback' : 'Add feedback'}</button>}
            {slot.mealId && !repair && <button id={`change-${slot.id}`} onClick={() => actions.onChange(dinner)}>We had takeout instead</button>}
          </div>}
        </> : canEdit && <>
          <div className="actions main-actions">
            {cooks && <button className={slot.cookingStartedAt ? undefined : 'primary'} disabled={blocked || Boolean(slot.cookingStartedAt)} aria-label={slot.cookingStartedAt ? undefined : `Start cooking ${name}`} onClick={() => actions.onStart(dinner)}>{slot.cookingStartedAt ? 'Cooking started' : 'Start cooking'}</button>}
            <button className={!cooks || slot.cookingStartedAt ? 'primary' : undefined} disabled={blocked || sourcePending || (cooks && !slot.cookingStartedAt)} aria-label={`Dinner’s ready ${name}`} onClick={() => actions.onReady(dinner)}>Dinner’s ready</button>
            {cooks && !slot.cookingStartedAt && slot.date <= today && <button className="text-button" disabled={blocked} aria-label={`Record dinner without timing ${name}`} onClick={() => actions.onRecordWithoutTiming(dinner)}>Record dinner without timing</button>}
          </div>
          {sourcePending && <p className="small">Mark the source dinner ready before serving leftovers.</p>}
          {!repair && <button className="text-button" id={`change-${slot.id}`} onClick={() => actions.onChange(dinner)}>Plans changed? Show me options</button>}
        </>}
        {repair && <div className="inline-editor">{repair}</div>}
        {feedback}
      </section>
      <aside aria-label="Dinner details">
        <h2>Dinner details</h2>
        {!slot.mealId ? <p>Takeout has no recipe.</p> : !recipe ? <p>This meal has no linked recipe.</p> : <>
          <p>Recipe: {recipe.title}</p>
          {slot.dinnerReadyAt && <p className="small muted">This is the recipe as it is now. It may have changed since this dinner.</p>}
          {(recipe.mealId === slot.mealId || state.meals.some((meal) => meal.id === slot.mealId && meal.recipeIds?.includes(recipe.id))) && <p><button className="text-button" onClick={() => actions.onRecipe(slot.mealId!, recipe.id)}>Open the full recipe</button></p>}
          {recipe.ingredients?.length ? <details><summary>Ingredients</summary><ul>{recipe.ingredients.map((line, index) => <li key={index}><IngredientText line={shownLine(state, line, recipeSwaps(recipe).find((swap) => swap.use === line))} /></li>)}</ul></details> : <p>It has no ingredient list.</p>}
          {recipe.instructions?.length ? <details><summary>Method</summary>{(recipeSwaps(recipe).length > 0 || usedLines(state, recipe).join() !== recipe.ingredients?.join()) && <p className="small muted">The method is as it was written, so it may still name what you swapped.</p>}<ol>{recipe.instructions.map((line, index) => <li key={index}>{line}</li>)}</ol></details> : null}
        </>}
        {changes > 0 && <p className="small">Changed {changes === 1 ? 'once' : `${changes} times`} since the week was confirmed.</p>}
        {earlier.length > 0 && <details><summary>Earlier feedback ({earlier.length})</summary>{earlier.map((item) => <Feedback key={item.id} state={state} outcome={item} />)}</details>}
      </aside>
    </div>
  </>
}
