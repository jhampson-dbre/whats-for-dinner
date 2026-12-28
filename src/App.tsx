import { useEffect, useReducer, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  createEmptyAppState,
  exportAppState,
  importAppState,
  loadAppState,
  saveAppState,
  type LoadResult,
} from './state/storage'
import { validSharedState } from './state/records'
import { appStateV4Schema, type AppStateV4 } from './state/schema'
import { buildWeeklyPlan } from './domain/weeklyPlan'
import { currentWeek } from './domain/currentWeek'
import { currentReviewSlots, dinnerIssues, leftoverConsumer } from './domain/dinnerIssues'
import { combineDoubts, combineItems, combineProblem, listSeparately, namesProblem, nameSentence, nameText, removeGroceryName } from './domain/groceryGroups'
import { confirmTrip, setEachAvailability, setPerishable } from './domain/shoppingList'
import { repairWastesFood } from './domain/dinnerChange'
import { adaptSharedMeal, previewRepair, type RepairChoice, type RepairPreview } from './domain/repair'
import { confirmFailedLeftover, unresolvedFailedLeftovers } from './domain/failedLeftovers'
import { DinnerRepair } from './DinnerRepair'
import { FailedLeftoverRepair, type ReadyRepair } from './FailedLeftoverRepair'
import { classifyRecovery, correctedOutcomes, householdAcceptance, type NeutralReason } from './domain/outcomes'
import { recipesUsing, removeSwap, restrictionLabels, saveSwap, swapInRecipe, swapProblem, undoRecipeSwap } from './domain/swaps'
import type { SwapDraft } from './views/Swaps'
import { addDiner, addMeal, dinerNameProblem, editRecipe, linkRecipe, mealCompatible, mealNameProblem, mealRecipes, plannedDinners, recheck, recipeMeal, removeDiner, removeRestriction, renameDiner, restoreDiner, reviewMeal, saveRestriction, setMealActive, type FormStart, type Fresh, type RecipeFields } from './domain/upkeep'
import { addImported, importedRecipe } from './domain/recipeImport'
import { SharedHousehold, SharedSaveStatus, type Shared } from './SharedHousehold'
import type { CommitResult, HouseholdSession } from './state/sharedHousehold'
import { Shell } from './ui/Shell'
import { useDestination, type Destination, type OpenEntry } from './ui/useDestination'
import { fullDate, localToday } from './ui/dates'
import { CanEdit, useCanEdit } from './ui/canEdit'
import { useToday } from './ui/useToday'
import { HouseholdView } from './views/HouseholdView'
import { MealView, type MealActions, type Stopped } from './views/MealView'
import { readyToPlan } from './views/firstWeek'
import { GettingStarted, NextStep } from './views/GettingStarted'
import { PlanView, WeekSetup } from './views/PlanView'
import type { RecipeKeeperCandidate } from './import/recipeKeeper'
import { RecipeImport, type ImportChoice, type ImportFile } from './views/RecipeImport'
import { entryId, listStart } from './views/recipeEntries'
import type { BulkReview } from './views/CheckTogether'
import type { Answers } from './domain/restrictionSort'
import { RecipeList } from './views/RecipesView'
import { ShopView } from './views/ShopView'
import { TodayView } from './views/TodayView'
import { count, planDates, restrictionsText, type Dinner, type Capacity, type Issue, type Plan, type Slot } from './views/dinners'
import './app.css'

type Action = { type: 'replace'; state: AppStateV4 }
type FeedbackChoice = '' | 'accepted' | 'rejected' | NeutralReason

const refusals: Record<Exclude<Extract<CommitResult, { accepted: false }>['reason'], 'blocked'>, string> = {
  stale: 'Your household changed. Check the latest version, then try again.',
  invalid: 'Changes are invalid and were not applied.',
  removal: 'Shared household records cannot be deleted, so nothing was changed.',
  'shopping-only': 'This tablet can only check off shopping, so nothing was changed.',
  'too-large': 'That is too much to save at once, so nothing was changed.',
}

const noAnswers: Answers = new Map()

function reducer(_state: AppStateV4, action: Action): AppStateV4 {
  return action.state
}

function withoutUnresolvedLeftoverReservations(state: AppStateV4): AppStateV4 {
  const mealIds = new Set(unresolvedFailedLeftovers(state).map((item) => item.mealId))
  return mealIds.size ? { ...state, meals: state.meals.map((meal) => mealIds.has(meal.id) ? { ...meal, plannedLeftoverDinner: undefined } : meal) } : state
}

/** The records API refuses any save on linked leftover dinners whose meal is no longer marked to cover one. */
function unmarksPlannedLeftovers(before: AppStateV4, next: AppStateV4): boolean {
  const unmarked = new Set(before.meals.filter((meal) => meal.plannedLeftoverDinner && !next.meals.find((item) => item.id === meal.id)?.plannedLeftoverDinner).map((meal) => meal.id))
  return next.plans.some((plan) => plan.slots.some((slot) => slot.leftoverFromSlotId && slot.mealId && unmarked.has(slot.mealId)
    && [slot, plan.slots.find((source) => source.id === slot.leftoverFromSlotId)].some((item) => !item?.dinnerReadyAt || !item.feedbackDismissed)))
}

function sameRestrictions(a: AppStateV4['household']['hardRestrictions'], b: AppStateV4['household']['hardRestrictions']): boolean {
  return a.length === b.length && a.every((restriction, index) => restriction.id === b[index].id && restriction.label === b[index].label && restriction.dinerId === b[index].dinerId)
}

function affectedReviewSlots(before: AppStateV4, next: AppStateV4): Set<string> {
  const affected = new Set<string>()
  const plans = next.plans.filter((plan) => plan.confirmed)
  const add = (planId: string, slotId: string) => affected.add(`${planId}:${slotId}`)
  const unfinished = (predicate: (plan: typeof plans[number], slot: typeof plans[number]['slots'][number]) => boolean) => plans.forEach((plan) => plan.slots.filter((slot) => !slot.dinnerReadyAt && predicate(plan, slot)).forEach((slot) => add(plan.id, slot.id)))
  const changedIds = <T extends { id: string }>(a: T[], b: T[], value: (item: T) => unknown) => new Set([...a, ...b].filter((item) => JSON.stringify(a.find((other) => other.id === item.id) && value(a.find((other) => other.id === item.id)!)) !== JSON.stringify(b.find((other) => other.id === item.id) && value(b.find((other) => other.id === item.id)!))).map((item) => item.id))
  if (JSON.stringify(before.household.hardRestrictions) !== JSON.stringify(next.household.hardRestrictions)) unfinished(() => true)
  const scheduleDates = new Set([...changedIds(before.household.scheduleExceptions, next.household.scheduleExceptions, (item) => item)].flatMap((id) => [before.household.scheduleExceptions.find((item) => item.id === id)?.date, next.household.scheduleExceptions.find((item) => item.id === id)?.date].filter((date): date is string => Boolean(date))))
  if (scheduleDates.size) unfinished((_plan, slot) => scheduleDates.has(slot.date))
  const mealIds = changedIds(before.meals, next.meals, ({ active, safetyReview, recipeIds }) => ({ active, safetyReview, recipeIds }))
  const recipeIds = changedIds(before.recipes, next.recipes, ({ mealId, ingredients, prepMinutes, cookMinutes }) => ({ mealId, ingredients, prepMinutes, cookMinutes }))
  if (mealIds.size || recipeIds.size) unfinished((_plan, slot) => Boolean(slot.mealId && mealIds.has(slot.mealId)) || Boolean(slot.recipeId && recipeIds.has(slot.recipeId)))
  for (const plan of plans) {
    const prior = before.plans.find((item) => item.id === plan.id)
    if (JSON.stringify(prior?.shopping) !== JSON.stringify(plan.shopping)) unfinished((candidate) => candidate.id === plan.id)
  }
  const lotIds = changedIds(before.leftoverLots, next.leftoverLots, (item) => item)
  // Planned leftovers that fall short are found from saved feedback in currentReviewSlots.
  if (lotIds.size) unfinished((_plan, slot) => Boolean(slot.leftoverLotIds?.some((id) => lotIds.has(id)) || slot.leftoverDependencyIds?.some((id) => lotIds.has(id))))
  return affected
}

function download(filename: string, contents: string): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

function Recovery({ recovery }: { recovery: Extract<LoadResult, { kind: 'recovery' }> }) {
  const [error, setError] = useState('')
  const reset = () => {
    if (window.confirm('Reset this device to a new empty plan?')) {
      if (saveAppState(localStorage, createEmptyAppState()).saved) window.location.reload()
      else setError('Could not reset saved data locally.')
    }
  }

  return (
    <main className="shell">
      <h1>What’s for dinner?</h1>
      <h2>Saved data needs recovery</h2>
      <p>Your saved data was not changed. Download it before resetting if you need a copy.</p>
      <p>{recovery.reason === 'unsupported-version' ? 'This version is not supported.' : 'The saved data is malformed.'}</p>
      <p className="actions">
        <button onClick={() => download('whats-for-dinner-recovery.json', recovery.raw)}>Download saved data</button>
        <button onClick={reset}>Reset saved data</button>
      </p>
      {error && <p role="status">{error}</p>}
    </main>
  )
}

/** With a signed-in household the app uses shared records. Without one it uses this browser's own saved data. */
export default function App({ household, access }: { household?: HouseholdSession; access?: ReactNode }) {
  if (household) return <SharedHousehold key={household.householdId} session={household} access={access}>{(shared) => <CanEdit value={!household.shoppingOnly}><ReadyApp initialState={shared.snapshot.state} shared={shared} access={access} /></CanEdit>}</SharedHousehold>
  return <BrowserApp />
}

function BrowserApp() {
  const [loaded] = useState(() => loadAppState(localStorage))
  if (loaded.kind === 'recovery') return <Recovery recovery={loaded} />

  return <ReadyApp initialState={loaded.state} initialUnsaved={loaded.unsaved} />
}

function ReadyApp({ initialState, initialUnsaved = false, shared, access }: { initialState: AppStateV4; initialUnsaved?: boolean; shared?: Shared; access?: ReactNode }) {
  const canEdit = useCanEdit()
  const initialFailedLeftover = unresolvedFailedLeftovers(initialState)[0]
  const [browserState, dispatch] = useReducer(reducer, initialState)
  const state = shared?.snapshot.state ?? browserState
  const [saveStatus, setSaveStatus] = useState<'saved' | 'unsaved'>(initialUnsaved ? 'unsaved' : 'saved')
  const [message, setMessage] = useState('')
  const [recipeList, setRecipeList] = useState(listStart)
  const [ingredientAnswers, setIngredientAnswers] = useState<{ restrictions: string; answers: Answers }>()
  const [importFile, setImportFile] = useState<ImportFile>()
  const [lastImport, setLastImport] = useState<{ recipeIds: string[]; mealIds: string[] }>()
  const [planStartDate, setPlanStartDate] = useState(localToday)
  const [weeklyPreview, setWeeklyPreview] = useState<ReturnType<typeof buildWeeklyPlan>>()
  const [optionalAction, setOptionalAction] = useState<'fallback' | 'use' | 'adapt' | 'reject'>('fallback')
  const [plannedTakeoutDates, setPlannedTakeoutDates] = useState<string[]>([])
  const [{ destination, opened, entry }, setDestination] = useDestination()
  const today = useToday()
  const [weekId, setWeekId] = useState(initialFailedLeftover?.planId)
  const [planningWeek, setPlanningWeek] = useState(false)
  const [focusRequest, setFocusRequest] = useState({ id: '', count: 0 })
  useEffect(() => { if (focusRequest.id) document.getElementById(focusRequest.id)?.focus() }, [focusRequest])
  const requestFocus = (id: string) => setFocusRequest((current) => ({ id, count: current.count + 1 }))
  // Coming back to the list, however that happened, returns to the entry that was open.
  const openedEntry = useRef(entry)
  useEffect(() => {
    if (openedEntry.current && !entry && destination === 'Recipes') document.getElementById(entryId(openedEntry.current))?.focus()
    openedEntry.current = entry
  }, [entry, destination])
  const [perishableAcknowledged, setPerishableAcknowledged] = useState(false)
  const [repairOpen, setRepairOpen] = useState(false)
  const [repairPreview, setRepairPreview] = useState<RepairPreview>()
  const [feedbackTarget, setFeedbackTarget] = useState<{ planId: string; slotId: string }>()
  const [feedbackCorrectionId, setFeedbackCorrectionId] = useState<string>()
  // `opened` remounts the review so its choices never outlive the household they were made against.
  const [failedRepair, setFailedRepair] = useState<{ planId: string; dependentSlotId: string; opened: number; focus: boolean } | undefined>(() => initialFailedLeftover && { planId: initialFailedLeftover.planId, dependentSlotId: initialFailedLeftover.dependentSlotId, opened: 0, focus: false })
  /** What the open review would save, or undefined while it is incomplete or has just been reset. */
  const failedRepairChoice = useRef<ReadyRepair>(undefined)
  const [personFeedback, setPersonFeedback] = useState<Record<string, FeedbackChoice>>({})
  const [leftoverCoverage, setLeftoverCoverage] = useState<'' | 'none' | 'some' | 'one' | 'more-than-one'>('')
  const [activeEffortMinutes, setActiveEffortMinutes] = useState('')
  const [repairPlanId, setRepairPlanId] = useState('')
  const [repairSlotId, setRepairSlotId] = useState<string>()
  const [reviewNeeded, setReviewNeeded] = useState<Set<string>>(() => new Set())
  const currentReviewSlotIds = currentReviewSlots(state)
  const failedLeftovers = unresolvedFailedLeftovers(state)
  const openFailure = failedRepair && failedLeftovers.find((item) => item.planId === failedRepair.planId && item.dependentSlotId === failedRepair.dependentSlotId)
  const openFailedRepair = (planId: string, dependentSlotId: string) => {
    setRepairOpen(false); setRepairPreview(undefined); setWeekId(planId)
    setFailedRepair((current) => ({ planId, dependentSlotId, opened: (current?.opened ?? 0) + 1, focus: true })); requestFocus('failed-leftovers-heading')
  }

  // Only one browser's saved document has size limits. Shared records do not.
  const full = (count: number, limit: number) => !shared && count >= limit
  const valid = (next: AppStateV4) => shared ? validSharedState(next) : appStateV4Schema.safeParse(next).success
  const serverVersion = shared?.snapshot.serverVersion
  const [shown, setShown] = useState({ serverVersion, state })
  if (shown.state !== state) {
    setShown({ serverVersion, state })
    if (shown.serverVersion !== serverVersion) {
      // Someone else's version replaced this one, so nothing worked out from the old one may be confirmed.
      const slotIn = (from: AppStateV4, planId?: string, slotId?: string) => JSON.stringify(from.plans.find((plan) => plan.id === planId)?.slots.find((slot) => slot.id === slotId))
      const unchanged = (planId?: string, slotId?: string) => slotIn(state, planId, slotId) !== undefined && slotIn(shown.state, planId, slotId) === slotIn(state, planId, slotId)
      const feedbackBasis = (from: AppStateV4) => JSON.stringify(from.outcomes.filter((outcome) => outcome.planSlotId === feedbackTarget?.slotId))
      const failed = unresolvedFailedLeftovers(state)[0]
      setWeeklyPreview(undefined)
      setRepairPreview(undefined)
      setPerishableAcknowledged(false)
      if (feedbackTarget && (!unchanged(feedbackTarget.planId, feedbackTarget.slotId) || feedbackBasis(shown.state) !== feedbackBasis(state))) { setFeedbackTarget(undefined); setFeedbackCorrectionId(undefined) }
      // As after a reload: whatever still needs review is worked out from the new version.
      setReviewNeeded(new Set())
      const repairing = repairOpen && unchanged(repairPlanId, repairSlotId) && !failedLeftovers.some((item) => item.planId === repairPlanId && item.dependentSlotId === repairSlotId)
      const failure = openFailure ?? (repairing ? undefined : failed)
      setFailedRepair((current) => failure && { planId: failure.planId, dependentSlotId: failure.dependentSlotId, opened: (current?.opened ?? 0) + 1, focus: false })
      if (!repairing && (failure || (repairSlotId && !unchanged(repairPlanId, repairSlotId)))) { setRepairPlanId(''); setRepairSlotId(undefined); setRepairOpen(false) }
      setMessage('Your household changed. Check the latest version before you confirm anything.')
    }
  }

  /** Counts attempts to change something else while an unsaved change waits, so that its notice comes back into view. */
  const [blocked, setBlocked] = useState(0)
  /** `applied` is false when the change was refused and `state` stays as it was. */
  const commit = (next: AppStateV4, markReview = true): { saved: boolean; applied: boolean; reason?: string } => {
    let saved = true
    const refuse = (reason: string) => { setMessage(reason); return { saved: false, applied: false, reason } }
    if (shared) {
      if (unmarksPlannedLeftovers(state, next)) return refuse('This meal still covers a planned leftover dinner. Finish that dinner and its feedback, or change it, first.')
      const result = shared.household.commit(next, state)
      if (!result.accepted) {
        if (result.reason !== 'blocked') return refuse(result.reason === 'too-large' && shared.snapshot.save === 'pending' ? 'Your last change is still being saved, so nothing else was changed. Try again when it is done.' : refusals[result.reason])
        setBlocked((count) => count + 1)
        return { saved: false, applied: false }
      }
    } else {
      if (!appStateV4Schema.safeParse(next).success) { setSaveStatus('unsaved'); return refuse('Changes are invalid and were not applied.') }
      saved = saveAppState(localStorage, next).saved
      setSaveStatus(saved ? 'saved' : 'unsaved')
    }
    setWeeklyPreview(undefined)
    setRepairPreview(undefined)
    setFailedRepair((current) => current && { ...current, opened: current.opened + 1, focus: false })
    const priorCurrent = currentReviewSlots(state)
    const nextCurrent = currentReviewSlots(next)
    const affected = markReview ? affectedReviewSlots(state, next) : new Set<string>()
    setReviewNeeded((notices) => {
      const stale = new Set([...notices].filter((notice) => priorCurrent.has(notice) && !nextCurrent.has(notice)))
      return new Set([...notices].filter((notice) => !stale.has(notice)).concat([...affected].filter((notice) => !stale.has(notice))))
    })
    if (!shared) dispatch({ type: 'replace', state: next })
    return { saved, applied: true }
  }
  const reset = () => {
    if (window.confirm('Reset all current app data?')) commit(createEmptyAppState())
  }

  const update = (change: (current: AppStateV4) => AppStateV4, markReview = true) => commit(change(state), markReview)
  const startCooking = (planId: string, slotId: string) => { if (!currentReviewSlotIds.has(`${planId}:${slotId}`) && !reviewNeeded.has(`${planId}:${slotId}`) && update((current) => ({ ...current, plans: current.plans.map((plan) => plan.id !== planId ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id !== slotId || slot.cookingStartedAt ? slot : { ...slot, cookingStartedAt: new Date().toISOString() }) }) })).applied) requestFocus('dinner-heading') }
  const dinnerReady = (planId: string, slotId: string) => {
    if (currentReviewSlotIds.has(`${planId}:${slotId}`) || reviewNeeded.has(`${planId}:${slotId}`)) return
    const plan = state.plans.find((item) => item.id === planId)
    const slot = plan?.slots.find((item) => item.id === slotId)
    if (slot?.leftoverFromSlotId && !plan?.slots.find((item) => item.id === slot.leftoverFromSlotId)?.dinnerReadyAt) { setMessage('Mark the source dinner ready before serving leftovers.'); return }
    const now = new Date()
    const { applied } = update((current) => ({ ...current, plans: current.plans.map((plan) => plan.id !== planId ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id !== slotId || slot.dinnerReadyAt ? slot : { ...slot, dinnerReadyAt: now.toISOString(), feedbackEligibleAt: now.toISOString(), expectedDinerIds: current.household.diners.filter((diner) => diner.active).map((diner) => diner.id) }) }) }))
    if (applied) { setMessage('Dinner recorded. Add feedback when you’re ready.'); requestFocus('dinner-heading') }
  }
  const recordDinnerWithoutTiming = (planId: string, slotId: string) => {
    if (currentReviewSlotIds.has(`${planId}:${slotId}`) || reviewNeeded.has(`${planId}:${slotId}`)) return
    const plan = state.plans.find((item) => item.id === planId)
    const slot = plan?.slots.find((item) => item.id === slotId)
    if (!slot?.mealId || leftoverConsumer(slot) || slot.cookingStartedAt || slot.dinnerReadyAt || slot.date > localToday()) return
    const now = new Date()
    const { applied } = update((current) => ({ ...current, plans: current.plans.map((plan) => plan.id !== planId ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id !== slotId || slot.dinnerReadyAt ? slot : { ...slot, dinnerReadyAt: now.toISOString(), feedbackEligibleAt: now.toISOString(), expectedDinerIds: current.household.diners.filter((diner) => diner.active).map((diner) => diner.id) }) }) }))
    if (applied) { setMessage('Dinner recorded without timing. Add feedback when you’re ready.'); requestFocus('dinner-heading') }
  }
  const previewWeeklyPlan = () => {
    if (!planStartDate) { setWeeklyPreview(undefined); setMessage('Choose a week-start date first.'); return }
    setOptionalAction('fallback')
    setPlannedTakeoutDates([])
    setWeeklyPreview(buildWeeklyPlan(withoutUnresolvedLeftoverReservations(state), planStartDate))
  }
  const chooseOptionalMeal = (action: 'use' | 'adapt' | 'reject') => {
    setOptionalAction(action)
    setWeeklyPreview(buildWeeklyPlan(withoutUnresolvedLeftoverReservations(state), planStartDate, action, plannedTakeoutDates))
  }
  const togglePlannedTakeout = (date: string) => {
    const dates = plannedTakeoutDates.includes(date) ? plannedTakeoutDates.filter((item) => item !== date) : [...plannedTakeoutDates, date]
    setPlannedTakeoutDates(dates)
    setWeeklyPreview(buildWeeklyPlan(withoutUnresolvedLeftoverReservations(state), planStartDate, optionalAction, dates))
  }
  const confirmWeeklyPlan = () => {
    if (!weeklyPreview || weeklyPreview.kind !== 'plan') return
    const verified = buildWeeklyPlan(withoutUnresolvedLeftoverReservations(state), planStartDate, optionalAction, plannedTakeoutDates)
    if (verified.kind !== 'plan') { setWeeklyPreview(verified); return }
    const overlaps = state.plans.filter((plan) => plan.confirmed && plan.slots.some((slot) => !slot.dinnerReadyAt && verified.slots.some((preview) => preview.date === slot.date)))
    const replaceable = !shared && overlaps.every((plan) => {
      const slotIds = new Set(plan.slots.map((slot) => slot.id))
      return !plan.slots.some((slot) => slot.cookingStartedAt || slot.dinnerReadyAt || slot.leftoverLotIds?.length || slot.leftoverDependencyIds?.length) && !plan.shopping && !plan.repairRevisions?.some((revision) => revision.kind !== 'takeout' || revision.takeoutContext !== 'planned') && !state.outcomes.some((outcome) => outcome.planId === plan.id || Boolean(outcome.planSlotId && slotIds.has(outcome.planSlotId))) && !state.leftoverLots.some((lot) => lot.sourcePlanId === plan.id || Boolean(lot.sourceSlotId && slotIds.has(lot.sourceSlotId)))
    })
    const replacements = replaceable ? new Set(overlaps.map((plan) => plan.id)) : new Set<string>()
    if (overlaps.length && !replaceable) { setRepairOpen(false); setWeeklyPreview(undefined); setPlanningWeek(false); setWeekId(overlaps[0].id); requestFocus('week-heading'); setMessage('Some of these dates already have a confirmed dinner, so nothing was confirmed. Change those dinners here, or plan a week that starts later.'); return }
    if (full(state.plans.length - replacements.size, 100)) return
    if (replacements.size && !window.confirm(`Replace the existing untouched weekly plan(s)?${overlaps.some((plan) => plan.repairRevisions?.some((revision) => revision.kind === 'takeout' && revision.takeoutContext === 'planned')) ? ' Planned takeout choices will also be replaced.' : ''}`)) { setMessage('Weekly plan replacement was cancelled.'); return }
    const planId = crypto.randomUUID()
    const slotIds = verified.slots.map(() => crypto.randomUUID())
    const rejectedMealId = optionalAction === 'reject' ? verified.optional?.mealId : undefined
    const takeoutDates = new Set(plannedTakeoutDates)
    const next: AppStateV4 = { ...state, meals: rejectedMealId ? state.meals.map((meal) => meal.id === rejectedMealId ? { ...meal, active: false } : meal) : state.meals, plans: [...state.plans.filter((plan) => !replacements.has(plan.id)), {
      id: planId,
      confirmed: true,
      scoreReasons: verified.slots.flatMap((slot) => slot.reasons).filter((reason, index, values) => values.indexOf(reason) === index),
       ...(verified.optional && { variants: [{ id: crypto.randomUUID(), label: 'Familiar fallback for optional unfamiliar meal', mealId: verified.optional.fallbackMealId }] }),
      slots: verified.slots.map((slot, index) => ({ id: slotIds[index], date: slot.date, ...(!takeoutDates.has(slot.date) && { mealId: slot.mealId }), ...(!takeoutDates.has(slot.date) && slot.recipeId && { recipeId: slot.recipeId }), ...(!takeoutDates.has(slot.date) && slot.leftoverFrom !== undefined && { leftoverFromSlotId: slotIds[slot.leftoverFrom] }), score: slot.score, confidence: slot.confidence, scoreReasons: slot.reasons })),
      ...(plannedTakeoutDates.length && { repairRevisions: verified.slots.flatMap((slot, index) => takeoutDates.has(slot.date) ? [{ id: crypto.randomUUID(), createdAt: new Date().toISOString(), slotId: slotIds[index], kind: 'takeout' as const, takeoutContext: 'planned' as const }] : []) }),
    }] }
    if (!valid(next)) { commit(next); return }
    if (!commit(next).applied) return
    setWeeklyPreview(undefined); setPlanningWeek(false); setWeekId(planId); requestFocus('week-heading')
    setMessage('Weekly plan confirmed.')
  }

  const onImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    void file.text()
      .then((raw) => {
        try {
          const imported = importAppState(raw)
          if (!window.confirm('Replace all current app data with this backup?')) return
          const next: AppStateV4 = sameRestrictions(state.household.hardRestrictions, imported.household.hardRestrictions) ? imported : { ...imported, meals: imported.meals.map(recheck) }
          const saved = commit(next).saved
          setMessage(saved ? 'Backup imported.' : 'Loaded but not saved locally.')
        } catch {
          setMessage('That file is not a valid backup.')
        }
      })
      .catch(() => {
        setMessage('That file is not a valid backup.')
      })
      .finally(() => {
        event.target.value = ''
      })
  }
  const repairPlan = state.plans.find((plan) => plan.id === repairPlanId && plan.confirmed)
  const repairTarget = repairPlan?.slots.find((slot) => slot.id === repairSlotId)
  const pickRepair = (choice: RepairChoice) => {
    if (!repairPlan) return
    setPerishableAcknowledged(false); setMessage('')
    try { setRepairPreview(previewRepair(state, repairPlan, choice)) }
    catch (error) { setRepairPreview(undefined); setMessage(error instanceof Error ? error.message : 'That change is no longer possible.') }
  }
  // In shared mode the dinner's link is what marks leftovers as used, so using or releasing them leaves the lot itself alone.
  const confirmRepair = () => {
    if (!repairPreview) return
    if (!repairPlan || !repairTarget) return
    let verified: RepairPreview
    try { verified = previewRepair(state, repairPlan, repairPreview.choice) }
    catch { setRepairPreview(undefined); setMessage('The plan changed, so this dinner has to be chosen again.'); return }
    const perishableRisk = repairWastesFood(state, verified)
    if (perishableRisk && !perishableAcknowledged) { setMessage('Tick that some fresh food may not be used, then save again.'); return }
    const priorOutcome = correctedOutcomes(state.outcomes).find((outcome) => outcome.planId === repairPlan.id && outcome.planSlotId === repairTarget.id)
    const retroactiveTakeoutOutcome = verified.choice.kind === 'takeout' && repairTarget.dinnerReadyAt && priorOutcome ? { id: crypto.randomUUID(), planId: repairPlan.id, planSlotId: repairTarget.id, correctionOfOutcomeId: priorOutcome.id, recordedAt: new Date().toISOString(), dinnerReadyAt: repairTarget.dinnerReadyAt, acceptance: priorOutcome.acceptance, personFeedback: priorOutcome.personFeedback, recoveryClassification: classifyRecovery({ acceptance: priorOutcome.acceptance, repairKind: 'takeout', takeoutContext: verified.choice.takeoutContext }) } : undefined
    const next: AppStateV4 = { ...state, plans: state.plans.map((plan) => { const repaired = verified.plans.find((item) => item.id === plan.id); const drafts = verified.revisionDrafts.filter((draft) => draft.planId === plan.id); return !repaired ? plan : { ...repaired, repairRevisions: [...(plan.repairRevisions ?? []), ...drafts.map((draft) => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), slotId: draft.slotId, kind: draft.kind, ...(perishableRisk && { perishableDisposition: 'acknowledged-preservation-risk' as const }), ...(verified.choice.leftoverLotId && { leftoverLotId: verified.choice.leftoverLotId }), ...(verified.choice.adaptationId && { adaptationId: verified.choice.adaptationId }), ...(draft.kind === 'recovery' && verified.choice.kind !== 'recovery' && { reason: 'replan' }), ...(verified.choice.reason && { reason: verified.choice.reason }), ...(draft.kind === 'takeout' && verified.choice.takeoutContext && { takeoutContext: verified.choice.takeoutContext }) }))] } }), outcomes: retroactiveTakeoutOutcome ? [...state.outcomes, retroactiveTakeoutOutcome] : state.outcomes, leftoverLots: shared ? state.leftoverLots.map((lot) => verified.leftoverLots.find((item) => item.id === lot.id)?.active === false && !verified.consumedLotIds.includes(lot.id) ? { ...lot, active: false } : lot) : verified.leftoverLots }
    if (!valid(next)) { setMessage('Changes are invalid and were not applied.'); return }
    if (!commit(next, false).applied) return
    setRepairPreview(undefined); setRepairPlanId(''); setRepairSlotId(undefined); setRepairOpen(false); requestFocus(`change-${repairTarget.id}`); setReviewNeeded((notices) => { const next = new Set(notices); verified.revisionDrafts.forEach((draft) => next.delete(`${draft.planId}:${draft.slotId}`)); return next }); setMessage('Dinner changed.')
  }
  const confirmFailedRepair = () => {
    if (!openFailure) return
    if (!failedRepairChoice.current) { setMessage('The review changed before it could be saved, so nothing was saved. Check the choices, then save again.'); return }
    const { choice, perishableAcknowledged } = failedRepairChoice.current
    let next: AppStateV4
    try { next = confirmFailedLeftover(state, openFailure, choice, { now: new Date().toISOString(), newId: () => crypto.randomUUID(), perishableAcknowledged }) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'That repair is no longer valid.'); return }
    if (!valid(next)) { setMessage('Changes are invalid and were not applied.'); return }
    const { saved, applied } = commit(next, false)
    if (!applied) return
    const replaced = new Set([openFailure.dependentSlotId, ...Object.keys(choice.others ?? {})])
    setReviewNeeded((notices) => new Set([...notices].filter((notice) => !replaced.has(notice.slice(notice.indexOf(':') + 1)))))
    const another = unresolvedFailedLeftovers(next)[0]
    if (another) { openFailedRepair(another.planId, another.dependentSlotId); setDestination('Plan') }
    else { setFailedRepair(undefined); requestFocus(`change-${openFailure.dependentSlotId}`) }
    const several = Boolean(choice.others)
    setMessage(`${several ? 'All' : 'Both'} choices ${saved ? 'saved.' : 'applied but not saved locally.'} ${another ? 'Another dinner is missing its leftovers.' : several ? 'The dinners are replaced.' : 'The dinner is replaced.'}`)
  }
  /* Recipes */
  const openEntry = (next: OpenEntry) => { setMessage(''); setDestination('Recipes', { entry: next }) }
  const openMeal = (mealId: string, recipeId?: string) => openEntry({ kind: 'meal', id: mealId, ...(recipeId && { recipeId }) })
  const entryMeal = entry?.kind === 'meal' ? state.meals.find((meal) => meal.id === entry.id) : undefined
  const looseRecipe = entry?.kind === 'recipe' ? state.recipes.find((recipe) => recipe.id === entry.id) : undefined
  /** A recipe opened without a meal may have been given one since. */
  const shownMeal = entryMeal ?? (looseRecipe && recipeMeal(state, looseRecipe))
  const needsCheck = (next: AppStateV4, mealId: string) => { const meal = next.meals.find((item) => item.id === mealId); return Boolean(meal && !mealCompatible(next, meal)) }
  const datesOf = (dinners: { slot: Slot }[]) => dinners.map(({ slot }) => fullDate(slot.date)).join('; ')
  const addNamedMeal = (name: string): boolean => {
    const problem = full(state.meals.length, 500) ? 'Meal storage is full.' : mealNameProblem(state, name)
    if (problem) { setMessage(problem); return false }
    const id = crypto.randomUUID()
    const next = addMeal(state, id, name)
    if (!commit(next).applied) return false
    setMessage(needsCheck(next, id) ? `${name.trim()} added. Check its compatibility before planning it.` : `${name.trim()} added.`)
    return true
  }
  const fieldNames: Record<keyof RecipeFields, string> = { name: 'meal name', title: 'recipe title', prep: 'hands-on minutes', cook: 'cooking minutes', makes: 'amount it makes', ingredients: 'ingredients', method: 'method', slowCooker: 'slow-cooker mark', leftovers: 'extra dinner mark' }
  const fresh = (): Fresh => ({ newId: () => crypto.randomUUID(), now: new Date().toISOString() })
  const unsavedEdit = { reason: 'This is not saved. Finish with the notice at the top of the page, then save again. What you typed here is kept.', noticed: true as const }
  const applyEdit = (target: Parameters<MealActions['onEdit']>[0], start: FormStart, fields: RecipeFields): { stopped: Stopped } | { done: string; start: FormStart } => {
    const edited = editRecipe(state, target, start, fields, fresh())
    if (edited.kind === 'problems') return { stopped: { problems: edited.problems } }
    if (edited.kind === 'changed-meanwhile') return { stopped: { reason: `Someone else changed the ${new Intl.ListFormat('en').format(edited.fields.map((key) => fieldNames[key]))} while you were editing, so nothing was saved. Copy what you need, then cancel to see the latest version.` } }
    if (full(edited.state.recipes.length - 1, 1000)) return { stopped: { reason: 'Recipe storage is full.' } }
    if (JSON.stringify(edited.state) === JSON.stringify(state)) return { done: 'Nothing changed.', start }
    const result = commit(edited.state)
    if (!result.applied) return { stopped: result.reason ? { reason: result.reason } : unsavedEdit }
    const saved = edited.state.recipes.find((recipe) => recipe.id === target.recipeId)
    const mealId = (saved && recipeMeal(edited.state, saved)?.id) ?? target.mealId
    const affected = mealId ? plannedDinners(edited.state, mealId).filter(({ plan, slot }) => dinnerIssues(edited.state, plan, slot).length) : []
    return { start: edited.start, done: `Changes made.${mealId && needsCheck(edited.state, mealId) ? ' Check its compatibility before planning it.' : ''}${affected.length ? ` These dinners are marked in Plan: ${datesOf(affected)}.` : ''}` }
  }
  const latestApplyEdit = useRef(applyEdit)
  useEffect(() => { latestApplyEdit.current = applyEdit })
  const saveEdit: MealActions['onEdit'] = (...edit) => {
    const finish = (result: ReturnType<typeof applyEdit>) => { if ('stopped' in result) return result.stopped; setMessage(result.done); return undefined }
    if (!shared) return finish(applyEdit(...edit))
    const { household } = shared
    // A whole form is a lot to lose. Start from the latest version, and keep the form until the server has it.
    return (async () => {
      // Another change saved here in the meantime interrupts the check, so check once more after it.
      const current = await household.refresh() || (!household.getSnapshot().refreshFailed && await household.settled() === 'saved' && await household.refresh())
      if (!current) {
        if (household.getSnapshot().save === 'saved') return { reason: 'Could not check for other people’s changes, so nothing was saved. Try again.' }
        setBlocked((count) => count + 1)
        return unsavedEdit
      }
      const result = latestApplyEdit.current(...edit)
      if ('stopped' in result) return result.stopped
      return await household.settled() === 'saved' ? finish(result) : { ...unsavedEdit, start: result.start }
    })()
  }
  // An edit held as unsaved already has its own notice, and may still be saved from there.
  const editLost: MealActions['onEditLost'] = (name, stopped) => { if (!stopped.start) setMessage(`Your changes to ${name} were not saved. Open it and make them again.`) }
  const moveRecipe: MealActions['onLink'] = (recipe, mealId) => {
    const target = state.meals.find((meal) => meal.id === mealId)
    if (mealId && !target) return
    if (target && (target.recipeIds?.filter((id) => id !== recipe.id).length ?? 0) >= 50) { setMessage('That meal already has the maximum number of recipes.'); return }
    const from = recipeMeal(state, recipe)
    const using = state.plans.filter((plan) => plan.confirmed).flatMap((plan) => plan.slots.filter((slot) => slot.recipeId === recipe.id && slot.mealId !== mealId && !slot.dinnerReadyAt).map((slot) => ({ slot })))
    if (from && !window.confirm(`${target ? `Move ${recipe.title} from ${from.name} to ${target.name}?` : `Remove ${recipe.title} from ${from.name}?`}\n\n${target ? 'Both meals need' : `${from.name} needs`} a new compatibility check if you have hard restrictions.${target ? '' : ' The recipe stays under Recipes without a meal.'}${using.length ? ` These dinners will need a look in Plan: ${datesOf(using)}.` : ''}`)) return
    if (!commit(linkRecipe(state, recipe.id, mealId, fresh())).applied) return
    // Stay with what was open: the meal that lost the recipe, or the one a loose recipe joined.
    if (!from && target) openMeal(target.id, recipe.id)
    else if (from) { openMeal(from.id); requestFocus('edit-recipe') }
    setMessage(target ? `${recipe.title} is now part of ${target.name}.` : `${recipe.title} is no longer part of ${from?.name}.`)
  }
  const makeMeal: MealActions['onNewMeal'] = (recipe) => {
    const problem = full(state.meals.length, 500) ? 'Meal storage is full.' : mealNameProblem(state, recipe.title)
    if (problem) { setMessage(`${problem} You can add this recipe to an existing meal instead.`); return }
    const id = crypto.randomUUID()
    if (!commit(linkRecipe(addMeal(state, id, recipe.title), recipe.id, id, fresh())).applied) return
    openMeal(id); setMessage(`${recipe.title} is now one of your meals.`)
  }
  const changeActive = (active: boolean) => {
    if (!shownMeal) return
    const dinners = plannedDinners(state, shownMeal.id)
    if (!active && !window.confirm(`Remove ${shownMeal.name} from your meals?\n\nIt won’t be planned any more. Its recipes and history are kept, and you can put it back from Removed meals.${dinners.length ? ` These dinners will need a look in Plan: ${datesOf(dinners)}.` : ''}`)) return
    if (!commit(setMealActive(state, shownMeal.id, active)).applied) return
    requestFocus('edit-recipe'); setMessage(active ? `${shownMeal.name} is back in your meals.` : `${shownMeal.name} is removed. Find it under Removed meals.`)
  }
  const changeRecovery: MealActions['onRecovery'] = (recoveryId, linked) => {
    if (!shownMeal || recoveryId === shownMeal.id || (linked && (shownMeal.recoveryMealIds?.length ?? 0) >= 50)) return false
    const { applied } = update((current) => ({ ...current, meals: current.meals.map((meal) => {
      if (meal.id !== shownMeal.id) return meal
      const recoveryMealIds = [...(meal.recoveryMealIds ?? []).filter((id) => id !== recoveryId), ...(linked ? [recoveryId] : [])]
      return { ...meal, recoveryMealIds: recoveryMealIds.length ? recoveryMealIds : undefined }
    }) }))
    if (applied) { requestFocus('recovery-summary'); setMessage(linked ? 'Recovery meal added.' : 'Recovery meal removed.') }
    return applied
  }
  const saveAdaptation: MealActions['onAdapt'] = ({ recipeId, dinerId, issue, name, checks }) => {
    if (!shownMeal) return false
    const result = adaptSharedMeal({ dinerId, issue: issue.trim(), name: name.trim(), solvesIssue: checks.solvesIssue, coordinatedCooking: checks.coordinatedCooking, secondEntree: !checks.noSecondEntree, unplannedProtein: !checks.noUnplannedProtein, separateTimeline: !checks.noSeparateTimeline, extraEffort: !checks.noExtraEffort })
    const others = mealRecipes(state, shownMeal).slice(1)
    if (!result.valid || !name.trim() || !others.some((recipe) => recipe.id === recipeId)) { setMessage(result.reason ?? 'Choose another of this meal’s recipes and enter a name first.'); return false }
    if ((shownMeal.adaptations?.length ?? 0) >= 50) { setMessage('This meal already has the most adaptations there can be.'); return false }
    const adaptation = { id: crypto.randomUUID(), name: name.trim(), recipeId, dinerId, issue: issue.trim(), solvesIssue: true as const, coordinatedCooking: true as const, noSecondEntree: true as const, noUnplannedProtein: true as const, noSeparateTimeline: true as const, noExtraEffort: true as const }
    const { applied } = update((current) => ({ ...current, meals: current.meals.map((meal) => meal.id === shownMeal.id ? { ...meal, adaptations: [...(meal.adaptations ?? []), adaptation] } : meal) }))
    if (applied) setMessage('Shared-meal adaptation saved.')
    return applied
  }
  const importRecipe = ({ candidate, destination: saveAs, mealId: existingId, unfamiliar }: ImportChoice): boolean => {
    const refuse = (reason: string) => { setMessage(reason); return false }
    if (state.recipes.some((recipe) => recipe.externalId === candidate.externalId)) return refuse('That Recipe Keeper recipe is already saved.')
    const target = saveAs === 'existing' ? state.meals.find((meal) => meal.id === existingId) : undefined
    if (saveAs === 'existing' && !target) return refuse('Choose an existing meal first.')
    if (saveAs === 'new' && candidate.title.length > 160) return refuse('Save recipe only or choose an existing meal; this title is too long for a new meal.')
    if (full(state.recipes.length, 1000)) return refuse('Recipe storage is full.')
    if (saveAs === 'new' && full(state.meals.length, 500)) return refuse('Meal storage is full; save recipe only or choose an existing meal.')
    if (target && (target.recipeIds?.length ?? 0) >= 50) return refuse('That meal already has the maximum number of recipes.')
    if (saveAs === 'new' && mealNameProblem(state, candidate.title)) return refuse('You already have a meal with this name. Add the recipe as a version of it, or save the recipe only.')
    const recipeId = crypto.randomUUID()
    const withRecipe: AppStateV4 = { ...state, recipes: [...state.recipes, importedRecipe(candidate, recipeId)] }
    const newMealId = crypto.randomUUID()
    const withMeal: AppStateV4 = saveAs === 'new' ? { ...withRecipe, meals: [...state.meals, { id: newMealId, name: candidate.title, active: true, ...(unfamiliar && { provisional: true }), safetyReview: 'unknown' }] } : withRecipe
    const mealId = target?.id ?? (saveAs === 'new' ? newMealId : undefined)
    const next = mealId ? linkRecipe(withMeal, recipeId, mealId, fresh()) : withMeal
    if (!commit(next).applied) return false
    setMessage(!mealId ? 'Recipe added without a meal.' : needsCheck(next, mealId) ? 'Recipe added. Check its compatibility before planning it.' : 'Recipe added.')
    return true
  }

  const importMany = (candidates: RecipeKeeperCandidate[], checked: boolean) => {
    const { state: next, ...added } = addImported(state, candidates, { checked, newId: () => crypto.randomUUID() })
    if (full(next.recipes.length - 1, 1000)) return setMessage('This device can keep 1,000 recipes. Untick some, then try again.')
    if (full(next.meals.length - 1, 500)) return setMessage('This device can keep 500 meals. Untick some, then try again.')
    if (!commit(next).applied) return
    setMessage('')
    setLastImport(added)
    requestFocus('recipe-keeper-heading')
  }
  const importProgress = lastImport && {
    saved: shared ? lastImport.recipeIds.filter((id) => shared.household.isSaved('recipe', id)).length : saveStatus === 'saved' ? lastImport.recipeIds.length : 0,
    total: lastImport.recipeIds.length,
    // After the rest of an import is dropped, a later save is not that import.
    saving: shared?.snapshot.save === 'pending' && lastImport.recipeIds.every((id) => state.recipes.some((recipe) => recipe.id === id)),
    // The answer that a meal is not compatible stands. It is not waiting for one.
    toCheck: lastImport.mealIds.filter((id) => needsCheck(state, id) && state.meals.find((meal) => meal.id === id)?.safetyReview !== 'rejected').length,
  }
  // What was said about an ingredient was about these restrictions.
  const restrictions = restrictionsText(state)
  const reviewMany = (mealIds: string[], review: BulkReview, more: boolean) => {
    const answered = new Set(mealIds)
    if (!commit({ ...state, meals: state.meals.map((meal) => answered.has(meal.id) ? { ...meal, safetyReview: review } : meal) }).applied) return
    setMessage(review === 'approved' ? `Compatibility confirmed for ${count(mealIds.length, 'meal')}.` : `Marked ${count(mealIds.length, 'meal')} as not compatible. They won’t be planned.`)
    requestFocus(more ? 'check-together-heading' : 'recipe-search')
  }

  /* Household */
  const saveHousehold = (next: AppStateV4, done: string, markReview = true): boolean => {
    const { applied } = commit(next, markReview)
    if (applied) setMessage(done)
    return applied
  }
  const refused = (problem?: string) => { if (problem) setMessage(problem); return Boolean(problem) }
  const recheckNote = state.meals.length ? ' Every meal needs a compatibility check.' : ''
  /* Swaps. A meal that is now made another way loses its confirmation, and nothing is confirmed for anyone. */
  const lostChecks = (next: AppStateV4) => { const lost = next.meals.filter((meal) => meal.active && needsCheck(next, meal.id) && !needsCheck(state, meal.id)).length; return lost ? ` ${count(lost, 'meal needs', 'meals need')} a new compatibility check.` : '' }
  const reopened = (next: AppStateV4) => { const bought = (from: AppStateV4) => from.plans.flatMap((plan) => plan.shopping?.items.filter((item) => item.availability !== 'skipped') ?? []).length; return bought(next) < bought(state) ? ' What you had marked for it on the shopping list is open again, because the product changed.' : '' }
  const keepSwap = ({ id, ...draft }: SwapDraft): boolean => {
    const swap = { id: id ?? crypto.randomUUID(), ...draft }
    if (id && !state.household.swaps?.some((item) => item.id === id)) { setMessage('That swap was removed in the meantime. Add it again if you still use it.'); return false }
    if (refused(swapProblem(state, swap))) return false
    const next = saveSwap(state, swap, today)
    return saveHousehold(next, `Swap ${id ? 'changed' : 'added'}. ${count(recipesUsing(next, swap).length, 'recipe uses', 'recipes use')} it.${lostChecks(next)}${reopened(next)}`)
  }
  const swapLineIn: MealActions['onSwapLine'] = (recipe, line, swap) => {
    const next = swapInRecipe(state, recipe.id, line, swap)
    if (typeof next === 'string') { setMessage(next); return false }
    return saveHousehold(next, `${swap.use === undefined ? 'Left out of' : 'Swapped in'} ${recipe.title}.${lostChecks(next)}`)
  }
  const undoSwap: MealActions['onUndoSwap'] = (recipe, swap) => { const next = undoRecipeSwap(state, recipe.id, swap); return saveHousehold(next, `${recipe.title} is back to ${swap.was}.${lostChecks(next)}`) }
  /* Shopping list names. They only change how the list is shown, so nothing that was checked is opened again. */
  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
  const undoNote = 'from now on, in every week. You can undo this in Household.'
  const nameItem = (next: AppStateV4, done: string): boolean => {
    if (refused(namesProblem(next)) || !saveHousehold(next, done, false)) return false
    requestFocus('grocery-heading')
    return true
  }
  const takeAway = (diner: { id: string; name: string }) => {
    if (refused(state.household.diners.filter((item) => item.active).length < 2 ? 'A household needs at least one diner. Add someone else first.' : undefined)) return
    const theirs = state.household.hardRestrictions.filter((item) => item.dinerId === diner.id).map((item) => item.label)
    if (!window.confirm(`Remove ${diner.name} from dinners?\n\nLater dinners won’t expect them. Recorded dinners keep their answers.${theirs.length ? ` ${new Intl.ListFormat('en').format(theirs)} will apply to everyone. Remove it separately if it no longer matters.` : ''} This doesn’t change who can sign in.`)) return
    if (saveHousehold(removeDiner(state, diner.id), `${diner.name} is removed from dinners. Recorded dinners are unchanged.`, false)) requestFocus('diners-heading')
  }
  const feedbackPlan = feedbackTarget && state.plans.find((plan) => plan.id === feedbackTarget.planId)
  const feedbackSlot = feedbackPlan?.slots.find((slot) => slot.id === feedbackTarget?.slotId)
  const feedbackMeal = state.meals.find((meal) => meal.id === feedbackSlot?.mealId)
  const openFeedback = (planId: string, slotId: string, correctionId?: string) => {
    const prior = correctionId ? state.outcomes.find((outcome) => outcome.id === correctionId) : undefined
    setFeedbackTarget({ planId, slotId }); setFeedbackCorrectionId(correctionId)
    setPersonFeedback(Object.fromEntries(prior?.personFeedback?.map((item) => [item.dinerId, item.neutralReason ?? (item.acceptance === 'neutral' ? '' : item.acceptance)]) ?? []) as Record<string, FeedbackChoice>)
    setLeftoverCoverage(prior?.leftoverCoverage ?? ''); setActiveEffortMinutes(prior?.activeEffortMinutes?.toString() ?? ''); requestFocus('feedback-heading')
  }
  const submitFeedback = () => {
    if (!feedbackPlan || !feedbackSlot) return
    const prior = feedbackCorrectionId ? state.outcomes.find((outcome) => outcome.id === feedbackCorrectionId) as (typeof state.outcomes[number] & { leftoverServing?: true }) | undefined : undefined
    const feedback: { dinerId: string; acceptance: 'accepted' | 'rejected' | 'neutral'; neutralReason?: NeutralReason }[] = (feedbackSlot.expectedDinerIds ?? state.household.diners.filter((diner) => diner.active).map((diner) => diner.id)).map((dinerId) => {
      const diner = state.household.diners.find((item) => item.id === dinerId)
      if (!diner) return { dinerId, acceptance: 'neutral' }
      const value = personFeedback[diner.id]
      return value === 'accepted' || value === 'rejected' ? { dinerId, acceptance: value } : { dinerId, acceptance: 'neutral', ...(value && { neutralReason: value }) }
    })
    const revision = [...(feedbackPlan.repairRevisions ?? [])].reverse().find((item) => item.slotId === feedbackSlot.id)
    const effort = activeEffortMinutes === '' ? undefined : Number(activeEffortMinutes)
    const acceptance = householdAcceptance(feedback.map((item) => item.acceptance))
    const noCookingEvidence = leftoverConsumer(feedbackSlot) || !feedbackSlot.mealId
    if (!noCookingEvidence && (leftoverCoverage === 'one' || leftoverCoverage === 'more-than-one') && full(state.leftoverLots.length, 500)) { setMessage('Leftover storage is full.'); return }
    const outcome = { id: crypto.randomUUID(), planId: feedbackPlan.id, planSlotId: feedbackSlot.id, ...(feedbackSlot.mealId && { mealId: feedbackSlot.mealId }), ...(feedbackSlot.recipeId && { recipeId: feedbackSlot.recipeId }), ...(feedbackCorrectionId && { correctionOfOutcomeId: feedbackCorrectionId }), ...((leftoverConsumer(feedbackSlot) || prior?.leftoverServing) && { leftoverServing: true as const }), recordedAt: new Date().toISOString(), ...(!noCookingEvidence && feedbackSlot.cookingStartedAt && { cookingStartedAt: feedbackSlot.cookingStartedAt, dinnerReadyAt: feedbackSlot.dinnerReadyAt }), ...(!noCookingEvidence && effort !== undefined && Number.isInteger(effort) && effort >= 0 && effort <= 10_080 && { activeEffortMinutes: effort }), acceptance, personFeedback: feedback, ...(!noCookingEvidence && leftoverCoverage && { leftoverCoverage }), recoveryClassification: classifyRecovery({ acceptance, repairKind: revision?.kind, takeoutContext: revision?.takeoutContext }) }
    const shortfall = !noCookingEvidence && (leftoverCoverage === 'none' || leftoverCoverage === 'some') && feedbackPlan.slots.find((slot) => slot.leftoverFromSlotId === feedbackSlot.id && !slot.dinnerReadyAt)
    const { applied } = update((current) => ({ ...current, outcomes: [...current.outcomes, outcome], leftoverLots: [...current.leftoverLots.map((lot) => feedbackCorrectionId && lot.sourcePlanId === feedbackPlan.id && lot.sourceSlotId === feedbackSlot.id ? { ...lot, active: false } : lot), ...(!noCookingEvidence && (leftoverCoverage === 'one' || leftoverCoverage === 'more-than-one') && !full(current.leftoverLots.length, 500) ? [{ id: crypto.randomUUID(), sourcePlanId: feedbackPlan.id, sourceSlotId: feedbackSlot.id, ...(feedbackSlot.mealId && { sourceMealId: feedbackSlot.mealId }), dinnerCoverage: leftoverCoverage, active: true }] : [])], plans: current.plans.map((plan) => plan.id !== feedbackPlan.id ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id === feedbackSlot.id ? { ...slot, feedbackDismissed: true } : slot) }) }))
    if (!applied) return
    setFeedbackTarget(undefined); setFeedbackCorrectionId(undefined); setPersonFeedback({}); setLeftoverCoverage(''); setActiveEffortMinutes('')
    if (shortfall) { openFailedRepair(feedbackPlan.id, shortfall.id); setDestination('Plan'); setMessage('Dinner feedback recorded. A later dinner needs a replacement for its leftovers.') } else { setMessage('Dinner feedback recorded.'); requestFocus('dinner-heading') }
  }
  const weeks = state.plans.filter((plan) => plan.confirmed && plan.slots.length > 0)
  const week = weeks.find((plan) => plan.id === weekId) ?? currentWeek(weeks, today)
  const dinners: Dinner[] = weeks.flatMap((plan) => plan.slots.filter((slot) => slot.date === today).map((slot) => ({ plan, slot })))
  const openedPlan = weeks.find((plan) => plan.id === opened?.planId)
  const openedSlot = openedPlan?.slots.find((slot) => slot.id === opened?.slotId)
  const dinner = openedPlan && openedSlot ? { plan: openedPlan, slot: openedSlot } : dinners.length === 1 ? dinners[0] : undefined
  const issuesFor = (plan: Plan, slot: Slot): Issue[] => {
    const issues: Issue[] = [...(failedLeftovers.some((item) => item.dependentSlotId === slot.id) ? ['failed-leftovers' as const, ...dinnerIssues(state, plan, slot).filter((issue) => issue !== 'leftovers')] : dinnerIssues(state, plan, slot))]
    return issues.length || slot.dinnerReadyAt || !reviewNeeded.has(`${plan.id}:${slot.id}`) ? issues : ['changed']
  }
  const navigate = (next: Destination) => { setMessage(''); setDestination(next) }
  const openDinner = (planId: string, slotId: string) => { setMessage(''); setDestination('Today', { opened: { planId, slotId } }) }
  /** One dinner is changed at a time. A shortfall has its own review. */
  const openRepair = (planId: string, slotId: string) => {
    if (failedLeftovers.some((item) => item.planId === planId && item.dependentSlotId === slotId)) { openFailedRepair(planId, slotId); return }
    setFailedRepair(undefined); setWeekId(planId); setRepairPlanId(planId); setRepairSlotId(slotId); setPerishableAcknowledged(false); setRepairOpen(true); requestFocus('repair-heading')
    // The only correction to a recorded dinner is that it was takeout, so show what that does straight away.
    const recorded = state.plans.find((plan) => plan.id === planId)
    if (recorded?.slots.find((slot) => slot.id === slotId)?.dinnerReadyAt) try { setRepairPreview(previewRepair(state, recorded, { slotId, kind: 'takeout' })) } catch (error) { setRepairPreview(undefined); setMessage((error as Error).message) }
    else setRepairPreview(undefined)
  }
  const closeRepair = () => { setRepairOpen(false); setRepairPreview(undefined); requestFocus(`change-${repairSlotId}`) }
  const closeFailedRepair = () => { setFailedRepair(undefined); requestFocus(`change-${failedRepair?.dependentSlotId}`); setMessage('Nothing changed. The dinner still needs a replacement.') }
  const keepDinner = (planId: string, slotId: string) => { setReviewNeeded((notices) => new Set([...notices].filter((notice) => notice !== `${planId}:${slotId}`))); requestFocus(`change-${slotId}`) }
  const setCapacity = (date: string, capacity: Capacity) => {
    const exceptions = state.household.scheduleExceptions
    const prior = exceptions.filter((item) => item.date === date)
    if (!prior.length && exceptions.length >= 100) { setMessage('100 nights already have their own setting, which is the most there can be. Set an older one back to hands-on first.'); return }
    const note = prior.filter((item) => item.note).at(-1)?.note
    const exception = { id: prior[0]?.id ?? crypto.randomUUID(), date, ...(note && { note }), ...(capacity === 'hands-off' ? { handsOff: true as const } : capacity === 'constrained' && { constrained: true }) }
    const next: AppStateV4 = { ...state, household: { ...state.household, scheduleExceptions: [...exceptions.filter((item) => item.date !== date), ...(note || capacity !== 'normal' ? [exception] : [])] } }
    // The night itself shows whether its dinner still fits, so no separate review notice is needed.
    if (commit(next, false).applied && weeklyPreview) setWeeklyPreview(buildWeeklyPlan(withoutUnresolvedLeftoverReservations(next), planStartDate, optionalAction, plannedTakeoutDates))
  }
  const planAnotherWeek = () => {
    const last = weeks.flatMap((plan) => plan.slots.map((slot) => slot.date)).sort().at(-1)
    if (last && last >= today) { const next = new Date(`${last}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); setPlanStartDate(next.toISOString().slice(0, 10)) }
    setWeeklyPreview(undefined); setPlanningWeek(true); requestFocus('week-setup-heading')
  }
  const confirmShopping = () => {
    if (!week || !window.confirm('Record this shopping trip? The list stays open for the next one.')) return
    if (commit(confirmTrip(state, week.id, new Date().toISOString()), false).applied) setMessage('Shopping trip recorded.')
  }
  const confirmations = { week: confirmWeeklyPlan, repair: confirmRepair, leftovers: confirmFailedRepair, shopping: confirmShopping }
  const latestConfirmations = useRef(confirmations)
  const confirming = useRef(false)
  useEffect(() => { latestConfirmations.current = confirmations })
  /** Confirms only against the household's current version. The check can take a moment, so read the controls after it. */
  /** What each confirmation is about. A review that is opened or reset always makes a new object. */
  const reviewed = { week: weeklyPreview, repair: repairPreview, leftovers: failedRepair, shopping: week?.id }
  const latestReviewed = useRef<typeof reviewed>(reviewed)
  useEffect(() => { latestReviewed.current = reviewed })
  const confirmCurrent = (action: keyof typeof confirmations) => {
    if (!shared) { confirmations[action](); return }
    if (confirming.current) return
    confirming.current = true
    void shared.household.refresh().then((current) => {
      if (shared.household.getSnapshot().serverVersion !== serverVersion) return
      // Checking takes a moment. Only what was on screen when the button was pressed may be saved.
      if (current && latestReviewed.current[action] !== reviewed[action]) setMessage('The review changed before it could be saved, so nothing was saved. Check the choices, then save again.')
      else if (current) latestConfirmations.current[action]()
      else if (!['saved', 'pending'].includes(shared.household.getSnapshot().save)) setBlocked((count) => count + 1)
      else setMessage('Could not check for changes, so nothing was confirmed. Try again.')
    }).finally(() => { confirming.current = false })
  }

  /** The unsaved change went onto the household's version, so previews built before it are out of date. */
  const reapplied = () => {
    setWeeklyPreview(undefined); setRepairPreview(undefined)
    setFailedRepair((current) => current && { ...current, opened: current.opened + 1, focus: false })
    setMessage('Your change is saved with the household’s version.')
  }

  const feedbackPanel = feedbackPlan && feedbackSlot && feedbackSlot.id === dinner?.slot.id && <section className="feedback" aria-labelledby="feedback-heading">
        <h3 id="feedback-heading" tabIndex={-1}>Dinner feedback</h3>
        <p className="muted">How did {feedbackMeal?.name ?? 'dinner'} go? Being away or not hungry doesn’t count against it.</p>
        {(feedbackSlot.expectedDinerIds ?? state.household.diners.filter((diner) => diner.active).map((diner) => diner.id)).flatMap((dinerId) => state.household.diners.filter((diner) => diner.id === dinerId)).map((diner) => <label key={diner.id}>{diner.name}<select aria-label={`Feedback for ${diner.name}`} value={personFeedback[diner.id] ?? ''} onChange={(event) => setPersonFeedback((current) => ({ ...current, [diner.id]: event.target.value as FeedbackChoice }))}><option value="">Not reported</option><option value="accepted">Ate it</option><option value="rejected">Refused it</option><option value="absent">Absent</option><option value="ate-separately">Ate separately</option><option value="not-hungry">Not hungry</option></select></label>)}
        {!leftoverConsumer(feedbackSlot) && feedbackSlot.mealId && <label>Active effort minutes<input aria-label="Active effort minutes" type="number" min="0" max="10080" value={activeEffortMinutes} onChange={(event) => setActiveEffortMinutes(event.target.value)} /></label>}
        {!leftoverConsumer(feedbackSlot) && feedbackSlot.mealId && <label>Leftover coverage<select aria-label="Leftover coverage" value={leftoverCoverage} onChange={(event) => setLeftoverCoverage(event.target.value as typeof leftoverCoverage)}><option value="">Not reported</option><option value="none">None</option><option value="some">Some, not a dinner</option><option value="one">One dinner</option><option value="more-than-one">More than one dinner</option></select></label>}
        <p className="actions"><button className="primary" onClick={submitFeedback}>Save feedback</button><button onClick={() => { setFeedbackTarget(undefined); setFeedbackCorrectionId(undefined); update((current) => ({ ...current, plans: current.plans.map((plan) => plan.id !== feedbackPlan.id ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id === feedbackSlot.id ? { ...slot, feedbackDismissed: true } : slot) }) })) }}>Not now</button></p>
      </section>
  const repairPanel = repairOpen && repairPlan && repairTarget && <DinnerRepair state={state} plan={repairPlan} slot={repairTarget} today={today} preview={repairPreview} acknowledged={perishableAcknowledged}
    onPick={pickRepair} onAcknowledge={setPerishableAcknowledged} onConfirm={() => confirmCurrent('repair')} onClose={closeRepair} />
  const failedRepairPanel = openFailure && failedRepair && <FailedLeftoverRepair key={`${openFailure.dependentSlotId}-${failedRepair.opened}`} state={state} failure={openFailure} today={today} focusHeading={failedRepair.focus} readyRef={failedRepairChoice} onConfirm={() => confirmCurrent('leftovers')} onClose={closeFailedRepair}
    onCorrect={() => { setFailedRepair(undefined); setDestination('Today', { opened: { planId: openFailure.planId, slotId: openFailure.sourceSlotId } }); openFeedback(openFailure.planId, openFailure.sourceSlotId, openFailure.outcomeId) }} />
  const editing = !canEdit ? undefined : openFailure && failedRepairPanel ? { planId: openFailure.planId, slotId: openFailure.dependentSlotId, panel: failedRepairPanel, close: closeFailedRepair }
    : repairPlan && repairTarget && repairPanel ? { planId: repairPlan.id, slotId: repairTarget.id, panel: repairPanel, close: closeRepair } : undefined
  const failedDinners = failedLeftovers.flatMap((item) => { const plan = weeks.find((candidate) => candidate.id === item.planId); const slot = plan?.slots.find((candidate) => candidate.id === item.dependentSlotId); return plan && slot ? [{ plan, slot }] : [] })
  const planning = canEdit && (weeks.length ? planningWeek : readyToPlan(state))
  const nextStep = canEdit && !weeks.length && <NextStep state={state} onBack={() => { navigate('Plan'); requestFocus(readyToPlan(state) ? 'week-setup-heading' : 'getting-started-heading') }} />
  const [title, description] = {
    Today: dinner && dinner.slot.date !== today ? ['Dinner record', `${fullDate(dinner.slot.date)} · Week of ${planDates(dinner.plan)}`] : ['Today', fullDate(today)],
    Plan: ['Your week', week ? planDates(week) : 'Start with the dinners your household already knows.'],
    Shop: ['Shopping', week ? `Week of ${planDates(week)}` : 'What the week’s dinners need.'],
    Recipes: shownMeal ? [shownMeal.name, 'One of your household’s meals'] : looseRecipe ? [looseRecipe.title, 'A saved recipe'] : ['Recipes', `${count(state.meals.filter((meal) => meal.active).length, 'meal')}. Meals are the dinners, and recipes are ways to make them.`],
    Household: ['Household', 'Who eats together, what they can’t have, and who can sign in.'],
  }[destination]

  return (
    <Shell destination={destination} page={destination === 'Recipes' && (shownMeal || looseRecipe) ? `Recipes ${entry?.kind} ${entry?.id}` : destination} onNavigate={navigate} title={title} description={description}>
      {shared ? <SharedSaveStatus shared={shared} blocked={blocked} onDropped={() => setMessage('Your unsaved change was dropped.')} onReapplied={reapplied} /> : <p className="save-status" aria-live="polite">{saveStatus === 'saved' ? 'Changes saved locally.' : 'Changes are not saved locally.'}</p>}
      {!canEdit && <p className="small muted">You can look at everything here and check off shopping. Ask the person who set up the household to change anything else.</p>}
      {message && (!shared || shared.snapshot.save === 'saved') && <p className="message" role="status">{message}</p>}
      {destination === 'Today' && <TodayView state={state} today={today} first={!weeks.length} upcoming={weeks.flatMap((plan) => plan.slots.map((slot) => ({ plan, slot }))).filter(({ slot }) => slot.date > today).sort((a, b) => a.slot.date.localeCompare(b.slot.date))[0]} dinners={dinners} dinner={dinner} issues={dinner ? issuesFor(dinner.plan, dinner.slot) : []}
        failed={failedDinners}
        repair={editing?.slotId === dinner?.slot.id && editing?.panel} feedback={feedbackPanel}
        actions={{
          onChoose: ({ plan, slot }) => { setDestination('Today', { opened: { planId: plan.id, slotId: slot.id } }); requestFocus('dinner-heading') },
          onStart: ({ plan, slot }) => { startCooking(plan.id, slot.id) },
          onReady: ({ plan, slot }) => { dinnerReady(plan.id, slot.id) },
          onRecordWithoutTiming: ({ plan, slot }) => { recordDinnerWithoutTiming(plan.id, slot.id) },
          onChange: ({ plan, slot }) => { if (slot.id !== dinner?.slot.id) setDestination('Plan'); openRepair(plan.id, slot.id) },
          onKeep: ({ plan, slot }) => keepDinner(plan.id, slot.id),
          onFeedback: ({ plan, slot }, correctionId) => openFeedback(plan.id, slot.id, correctionId),
          onReviewMeal: openMeal,
          onRecipe: openMeal,
          onPlan: () => navigate('Plan'),
        }} />}
      {destination === 'Plan' && <PlanView state={state} plans={weeks} plan={week} failed={failedDinners.filter((item) => item.plan.id !== week?.id)} issuesFor={issuesFor} editing={editing?.planId === week?.id ? editing : undefined}
        start={<GettingStarted state={state} onStep={(step) => {
          navigate(step === 'diners' || step === 'restrictions' ? 'Household' : 'Recipes')
          if (step === 'diners' || step === 'restrictions') requestFocus(`${step}-heading`)
          else setRecipeList({ ...listStart, filter: step === 'checks' ? 'check' : listStart.filter })
        }} />}
        setup={planning && <WeekSetup state={state} startDate={planStartDate} preview={weeklyPreview} takeoutDates={plannedTakeoutDates} optionalAction={optionalAction} full={full(state.plans.length, 100)}
          onStartDate={(date) => { setPlanStartDate(date); setWeeklyPreview(undefined) }} onPreview={previewWeeklyPlan} onTakeout={togglePlannedTakeout} onCapacity={setCapacity} onOptional={chooseOptionalMeal} onConfirm={() => confirmCurrent('week')}
          onCancel={weeks.length ? () => { setPlanningWeek(false); setWeeklyPreview(undefined); requestFocus('plan-another') } : undefined} />}
        onChoose={(planId) => { setWeekId(planId); setRepairOpen(false); setRepairPreview(undefined); setFailedRepair(undefined) }} onPlanAnother={planAnotherWeek} onShop={() => navigate('Shop')}
        onReplace={({ plan, slot }) => openRepair(plan.id, slot.id)} actions={{ onOpen: (slotId) => openDinner(week!.id, slotId), onChange: (slotId) => openRepair(week!.id, slotId), onStopChanging: () => editing?.close(), onKeep: (slotId) => keepDinner(week!.id, slotId), onReviewMeal: openMeal, onCapacity: setCapacity }} />}
      {destination === 'Shop' && <ShopView state={state} plans={weeks} plan={week} onChoose={setWeekId} onPlan={() => navigate('Plan')}
        actions={{
          onMark: (ids, availability) => { commit(setEachAvailability(state, week!.id, ids, availability), false) },
          onPerishable: (ids, perishable) => { commit(ids.reduce((next, id) => setPerishable(next, week!.id, id, perishable), state), false) },
          onCombine: (from, into) => {
            if (refused(combineProblem(state, from, into))) return false
            const labels = restrictionLabels(state)
            const doubts = combineDoubts(state, from, into)
            if (doubts.length && !window.confirm(`The app can’t tell whether these differ for ${new Intl.ListFormat('en').format(labels)}: ${new Intl.ListFormat('en').format([...doubts, into.product].map(nameText))}.\n\nCombine them only if you checked that they are the same for ${labels.length > 1 ? 'those' : 'that'}.`)) return false
            return nameItem(combineItems(state, from, into, crypto.randomUUID(), labels), `${sentence(nameSentence({ name: from.product, as: into.product }))} ${undoNote}`)
          },
          onListSeparately: ({ name, product }, group) => {
            const next = listSeparately(state, name, product, crypto.randomUUID())
            nameItem(next, next.household.groceryNames?.some((entry) => entry.name === name) ? `${sentence(nameText(name))} is listed separately ${undoNote}` : `${sentence(nameText(name))} is no longer listed as ${nameText(group.product)}.`)
          },
          onConfirm: () => confirmCurrent('shopping'),
          onChange: (slotId) => { setDestination('Plan'); openRepair(week!.id, slotId) },
        }} />}
      {destination === 'Recipes' && (shownMeal || looseRecipe
        ? <MealView key={`${entry?.kind} ${entry?.id}`} state={state} meal={shownMeal} recipeId={entry?.kind === 'meal' ? entry.recipeId : looseRecipe?.id} actions={{
          onBack: () => navigate('Recipes'), onChooseRecipe: (recipeId) => openMeal(shownMeal!.id, recipeId), onEdit: saveEdit, onEditLost: editLost,
          onReview: (review) => { if (commit(reviewMeal(state, shownMeal!.id, review)).applied) { setMessage(review === 'approved' ? 'Compatibility confirmed.' : 'Marked as not compatible. It won’t be planned.'); requestFocus('edit-recipe') } },
          onSwapLine: swapLineIn, onUndoSwap: undoSwap, onAlwaysSwap: keepSwap,
          onActive: changeActive, onLink: moveRecipe, onNewMeal: makeMeal, onRecovery: changeRecovery, onAdapt: saveAdaptation,
          onOpenPlan: (planId, slotId) => { navigate('Plan'); setWeekId(planId); requestFocus(`change-${slotId}`) }, onFocus: requestFocus,
        }} />
        : <>
          {nextStep}
          {entry && <p className="alert">That recipe isn’t in your library now.</p>}
          <RecipeList state={state} place={recipeList} onPlace={setRecipeList} onOpen={openEntry} onAdd={addNamedMeal} answers={ingredientAnswers && ingredientAnswers.restrictions === restrictions ? ingredientAnswers.answers : noAnswers} onAnswers={(answers) => { setIngredientAnswers({ restrictions, answers }); requestFocus('check-questions-heading') }} onReviewMany={reviewMany} onFocus={requestFocus} />
          {canEdit && <RecipeImport state={state} file={importFile} progress={importProgress} onFile={(file) => { if (file?.candidates !== importFile?.candidates) setLastImport(undefined); setImportFile(file) }} onAdd={importMany}
            onCheck={() => { setRecipeList({ ...listStart, filter: 'check' }); requestFocus('check-together-heading') }} onMessage={setMessage} onSave={importRecipe} onFocus={requestFocus} />}
        </>)}
      {destination === 'Household' && nextStep}
      {destination === 'Household' && <HouseholdView state={state} access={access}
        actions={{
          onAddDiner: (name) => !refused(dinerNameProblem(state, name)) && saveHousehold(addDiner(state, crypto.randomUUID(), name), `${name.trim()} added.`),
          onRenameDiner: (id, name) => !refused(dinerNameProblem(state, name, id)) && saveHousehold(renameDiner(state, id, name), 'Name changed.'),
          onRemoveDiner: takeAway,
          onRestoreDiner: (diner) => { if (saveHousehold(restoreDiner(state, diner.id), `${diner.name} is back.${state.household.hardRestrictions.length ? recheckNote : ''}`)) requestFocus('diners-heading') },
          onSaveRestriction: ({ id, ...restriction }) => {
            if (refused(restriction.label.trim() ? undefined : 'Enter the exact restriction.')) return false
            const current = state.household.hardRestrictions.find((item) => item.id === id)
            // A restriction for someone who is not at the table would apply to nobody.
            if (restriction.dinerId && restriction.dinerId !== current?.dinerId && refused(state.household.diners.some((diner) => diner.active && diner.id === restriction.dinerId) ? undefined : 'Choose who this restriction applies to.')) return false
            const next = saveRestriction(state, { id: id ?? crypto.randomUUID(), ...restriction })
            if (next === state) { setMessage('Nothing changed.'); return true }
            return saveHousehold(next, `Restriction ${id ? 'changed' : 'added'}.${recheckNote}`)
          },
          onRemoveRestriction: (item) => {
            const waiting = state.meals.filter((meal) => meal.active && meal.safetyReview !== 'approved').length
            if (!window.confirm(`Remove ${item.label}?\n\nYou won’t be asked to check meals against it. Meals you confirmed stay confirmed.${waiting && state.household.hardRestrictions.length > 1 ? ` ${count(waiting, 'other meal still needs', 'other meals still need')} a check.` : ''}`)) return
            if (saveHousehold(removeRestriction(state, item.id), 'Restriction removed. No meal was confirmed for you.', false)) requestFocus('restrictions-heading')
          },
          onSaveSwap: keepSwap,
          onRemoveSwap: (swap) => {
            const next = removeSwap(state, swap.id, today)
            if (!window.confirm(`Stop using ${swap.use} for ${swap.from}?\n\nRecipes and the shopping list go back to what each recipe says.${lostChecks(next)}`)) return
            if (saveHousehold(next, `Swap removed.${lostChecks(next)}${reopened(next)}`)) requestFocus('swaps-heading')
          },
          onRemoveName: (entry) => { if (saveHousehold(removeGroceryName(state, entry.id), `Removed. The shopping list goes by the recipes’ own words for ${nameText(entry.name)} again.`, false)) requestFocus('grocery-names-heading') },
          onReviewMeal: openMeal, onPlan: () => navigate('Plan'), onFocus: requestFocus,
        }}
        data={<>
          <p className="small muted">{shared ? 'Download a copy of everything your household has saved.' : 'Your data is kept in this browser only. Download a copy to keep it safe.'}</p>
          <p className="actions">
            <button onClick={() => download('whats-for-dinner-backup.json', exportAppState(state))}>Export backup</button>
            {!shared && <><label>Import backup<input type="file" accept="application/json" onChange={onImport} /></label><button onClick={reset}>Reset data</button></>}
          </p>
        </>} />}
    </Shell>
  )
}
