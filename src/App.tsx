import { useEffect, useReducer, useRef, useState, type ChangeEvent } from 'react'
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
import { mealEligibility } from './domain/mealEligibility'
import { buildWeeklyPlan } from './domain/weeklyPlan'
import { buildGroceryList } from './domain/grocery'
import { currentWeek } from './domain/currentWeek'
import { currentReviewSlots, dinnerIssues, leftoverConsumer } from './domain/dinnerIssues'
import { confirmTrip, setAvailability, setPerishable, wastesFreshFood } from './domain/shoppingList'
import { adaptSharedMeal, previewRepair, type RepairPreview } from './domain/repair'
import { confirmFailedLeftover, leftoversUncovered, unresolvedFailedLeftovers } from './domain/failedLeftovers'
import { FailedLeftoverRepair, type ReadyRepair } from './FailedLeftoverRepair'
import { classifyRecovery, correctedOutcomes, householdAcceptance, type NeutralReason } from './domain/outcomes'
import { readRecipeKeeperZip, type RecipeKeeperCandidate } from './import/recipeKeeper'
import { SharedHousehold, SharedSaveStatus, type Shared } from './SharedHousehold'
import type { CommitResult, HouseholdSession } from './state/sharedHousehold'
import { Shell } from './ui/Shell'
import { useDestination, type Destination } from './ui/useDestination'
import { fullDate, localToday } from './ui/dates'
import { useToday } from './ui/useToday'
import { PlanView, WeekSetup } from './views/PlanView'
import { ShopView } from './views/ShopView'
import { TodayView } from './views/TodayView'
import { planDates, type Dinner, type Capacity, type Issue, type Plan, type Slot } from './views/dinners'
import './app.css'

type Action = { type: 'replace'; state: AppStateV4 }
type FeedbackChoice = '' | 'accepted' | 'rejected' | NeutralReason

const refusals: Record<Exclude<Extract<CommitResult, { accepted: false }>['reason'], 'blocked'>, string> = {
  stale: 'Your household changed. Check the latest version, then try again.',
  invalid: 'Changes are invalid and were not applied.',
  removal: 'Shared household records cannot be deleted, so nothing was changed.',
  'too-large': 'That is too much to save at once, so nothing was changed.',
}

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
export default function App({ household }: { household?: HouseholdSession }) {
  if (household) return <SharedHousehold key={household.householdId} session={household}>{(shared) => <ReadyApp initialState={shared.snapshot.state} shared={shared} />}</SharedHousehold>
  return <BrowserApp />
}

function BrowserApp() {
  const [loaded] = useState(() => loadAppState(localStorage))
  if (loaded.kind === 'recovery') return <Recovery recovery={loaded} />

  return <ReadyApp initialState={loaded.state} initialUnsaved={loaded.unsaved} />
}

function ReadyApp({ initialState, initialUnsaved = false, shared }: { initialState: AppStateV4; initialUnsaved?: boolean; shared?: Shared }) {
  const initialFailedLeftover = unresolvedFailedLeftovers(initialState)[0]
  const [browserState, dispatch] = useReducer(reducer, initialState)
  const state = shared?.snapshot.state ?? browserState
  const [saveStatus, setSaveStatus] = useState<'saved' | 'unsaved'>(initialUnsaved ? 'unsaved' : 'saved')
  const [message, setMessage] = useState('')
  const [dinerName, setDinerName] = useState('')
  const [restriction, setRestriction] = useState('')
  const [restrictionDinerId, setRestrictionDinerId] = useState('')
  const [exceptionDate, setExceptionDate] = useState('')
  const [exceptionNote, setExceptionNote] = useState('')
  const [exceptionConstrained, setExceptionConstrained] = useState(false)
  const [exceptionHandsOff, setExceptionHandsOff] = useState(false)
  const [mealName, setMealName] = useState('')
  const [plannedLeftoverDinner, setPlannedLeftoverDinner] = useState(false)
  const [candidates, setCandidates] = useState<RecipeKeeperCandidate[]>([])
  const [skipped, setSkipped] = useState(0)
  const [candidateQuery, setCandidateQuery] = useState('')
  const [selectedCandidate, setSelectedCandidate] = useState('')
  const [importDestination, setImportDestination] = useState<'new' | 'existing' | 'recipe'>('new')
  const [existingMealId, setExistingMealId] = useState('')
  const [newToHousehold, setNewToHousehold] = useState(false)
  const [planStartDate, setPlanStartDate] = useState(localToday)
  const [weeklyPreview, setWeeklyPreview] = useState<ReturnType<typeof buildWeeklyPlan>>()
  const [optionalAction, setOptionalAction] = useState<'fallback' | 'use' | 'adapt' | 'reject'>('fallback')
  const [plannedTakeoutDates, setPlannedTakeoutDates] = useState<string[]>([])
  const [{ destination, opened }, setDestination] = useDestination()
  const today = useToday()
  const [weekId, setWeekId] = useState(initialFailedLeftover?.planId)
  const [planningWeek, setPlanningWeek] = useState(false)
  const [focusRequest, setFocusRequest] = useState({ id: '', count: 0 })
  useEffect(() => { if (focusRequest.id) document.getElementById(focusRequest.id)?.focus() }, [focusRequest])
  const requestFocus = (id: string) => setFocusRequest((current) => ({ id, count: current.count + 1 }))
  const [perishableAcknowledged, setPerishableAcknowledged] = useState(false)
  const [repairOpen, setRepairOpen] = useState(false)
  const [repairPreview, setRepairPreview] = useState<RepairPreview>()
  const [adaptationMealId, setAdaptationMealId] = useState('')
  const [adaptationRecipeId, setAdaptationRecipeId] = useState('')
  const [adaptationDinerId, setAdaptationDinerId] = useState('')
  const [adaptationIssue, setAdaptationIssue] = useState('')
  const [adaptationName, setAdaptationName] = useState('')
  const [recoveryMealId, setRecoveryMealId] = useState('')
  const [recoveryTargetId, setRecoveryTargetId] = useState('')
  const [adaptationChecks, setAdaptationChecks] = useState({ solvesIssue: false, coordinatedCooking: false, noSecondEntree: false, noUnplannedProtein: false, noSeparateTimeline: false, noExtraEffort: false })
  const [takeoutContext, setTakeoutContext] = useState<'planned' | 'unforeseeable-disruption' | 'predictable-planning-or-acceptance-failure'>('planned')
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
  const commit = (next: AppStateV4, markReview = true): { saved: boolean; applied: boolean } => {
    let saved = true
    if (shared) {
      if (unmarksPlannedLeftovers(state, next)) { setMessage('This meal still covers a planned leftover dinner. Finish that dinner and its feedback, or change it, first.'); return { saved: false, applied: false } }
      const result = shared.household.commit(next, state)
      if (!result.accepted) { if (result.reason === 'blocked') setBlocked((count) => count + 1); else setMessage(refusals[result.reason]); return { saved: false, applied: false } }
    } else {
      if (!appStateV4Schema.safeParse(next).success) { setSaveStatus('unsaved'); setMessage('Changes are invalid and were not applied.'); return { saved: false, applied: false } }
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
  const addDiner = () => {
    const name = dinerName.trim()
    if (!name || name.length > 160 || state.household.diners.length >= 20) return
    if (!update((current) => ({ ...current, household: { ...current.household, diners: [...current.household.diners, { id: crypto.randomUUID(), name, active: true }] } })).applied) return
    setDinerName('')
  }
  const addRestriction = () => {
    const label = restriction.trim()
    if (!label || label.length > 160 || state.household.hardRestrictions.length >= 50) return
    const { applied } = update((current) => ({ ...current, household: { ...current.household, hardRestrictions: [...current.household.hardRestrictions, { id: crypto.randomUUID(), label, ...(restrictionDinerId && { dinerId: restrictionDinerId }) }] }, meals: current.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) }))
    if (!applied) return
    setRestriction('')
    setRestrictionDinerId('')
  }
  const addException = () => {
    if (!exceptionDate || (state.household.scheduleExceptions.length >= 100 && !state.household.scheduleExceptions.some((item) => item.date === exceptionDate))) return
    const note = exceptionNote.trim()
    if (note.length > 500) return
    const { applied } = update((current) => {
      const priorNote = [...current.household.scheduleExceptions].reverse().find((item) => item.date === exceptionDate && item.note)?.note
      const capacity = exceptionHandsOff ? { handsOff: true as const } : exceptionConstrained ? { constrained: true } : {}
      const nextNote = note || (Object.keys(capacity).length ? priorNote : undefined)
      return { ...current, household: { ...current.household, scheduleExceptions: [...current.household.scheduleExceptions.filter((item) => item.date !== exceptionDate), ...(nextNote || Object.keys(capacity).length ? [{ id: crypto.randomUUID(), date: exceptionDate, ...(nextNote && { note: nextNote }), ...capacity }] : [])] } }
    })
    if (!applied) return
    setExceptionDate('')
    setExceptionNote('')
    setExceptionConstrained(false)
    setExceptionHandsOff(false)
  }
  const addMeal = () => {
    const name = mealName.trim()
    if (!name || name.length > 160 || full(state.meals.length, 500)) return
    const { applied } = update((current) => ({ ...current, meals: [...current.meals, { id: crypto.randomUUID(), name, active: true, safetyReview: 'unknown', ...(plannedLeftoverDinner && { plannedLeftoverDinner: true }) }] }))
    if (!applied) return
    setMealName('')
    setPlannedLeftoverDinner(false)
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
          const next: AppStateV4 = sameRestrictions(state.household.hardRestrictions, imported.household.hardRestrictions) ? imported : { ...imported, meals: imported.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) }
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
  const onRecipeKeeperImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 32 * 1024 * 1024) { setCandidates([]); setSelectedCandidate(''); setNewToHousehold(false); setMessage('The ZIP file exceeds 32 MiB.'); event.target.value = ''; return }
    void file.arrayBuffer().then((buffer) => readRecipeKeeperZip(new Uint8Array(buffer))).then((result) => {
      setCandidates(result.candidates); setSkipped(result.skipped); setSelectedCandidate(result.candidates[0].externalId); setNewToHousehold(false); setMessage(`Found ${result.candidates.length} recipes${result.skipped ? `; skipped ${result.skipped}.` : '.'}`)
    }).catch((error: unknown) => {
      setCandidates([]); setSelectedCandidate(''); setNewToHousehold(false); setMessage(error instanceof Error ? error.message : 'Could not read that Recipe Keeper ZIP.')
    }).finally(() => { event.target.value = '' })
  }
  const setRecipeAssociation = (recipeId: string, mealId: string) => {
    const recipe = state.recipes.find((item) => item.id === recipeId)
    const target = mealId ? state.meals.find((item) => item.id === mealId) : undefined
    if (!recipe || (mealId && !target)) return
    if (target && target.recipeIds?.filter((id) => id !== recipeId).length === 50) { setMessage('That meal already has the maximum number of recipes.'); return }
    update((current) => {
      const currentRecipe = current.recipes.find((item) => item.id === recipeId)!
      const affected = new Set(current.meals.filter((meal) => meal.recipeIds?.includes(recipeId)).map((meal) => meal.id))
      if (currentRecipe.mealId) affected.add(currentRecipe.mealId)
      if (mealId) affected.add(mealId)
      return {
        ...current,
        recipes: current.recipes.map((item) => {
          if (item.id !== recipeId) return item
          const next = { ...item }
          if (mealId) next.mealId = mealId
          else delete next.mealId
          return next
        }),
        meals: current.meals.map((meal) => {
          if (!affected.has(meal.id)) return meal
          const recipeIds = (meal.recipeIds ?? []).filter((id) => id !== recipeId)
          if (meal.id === mealId) recipeIds.push(recipeId)
          const next = { ...meal, safetyReview: 'unknown' as const }
          if (recipeIds.length) next.recipeIds = recipeIds
          else delete next.recipeIds
          return next
        }),
      }
    })
  }
  const saveCandidate = () => {
    const candidate = chosenCandidate
    if (!candidate) return
    if (state.recipes.some((recipe) => recipe.externalId === candidate.externalId)) { setMessage('That Recipe Keeper recipe is already saved.'); return }
    const targetMeal = importDestination === 'existing' ? state.meals.find((meal) => meal.id === existingMealId) : undefined
    if (importDestination === 'existing' && !targetMeal) { setMessage('Choose an existing meal first.'); return }
    if (importDestination === 'new' && candidate.title.length > 160) { setMessage('Save recipe only or choose an existing meal; this title is too long for a new meal.'); return }
    if (full(state.recipes.length, 1000)) { setMessage('Recipe storage is full; remove a recipe before importing.'); return }
    if (importDestination === 'new' && full(state.meals.length, 500)) { setMessage('Meal storage is full; save recipe only or choose an existing meal.'); return }
    if (targetMeal && (targetMeal.recipeIds?.length ?? 0) >= 50) { setMessage('That meal already has the maximum number of recipes.'); return }
    if (!window.confirm(`Save ${candidate.title}?`)) return
    const recipeId = crypto.randomUUID(); const mealId = targetMeal?.id ?? (importDestination === 'new' ? crypto.randomUUID() : undefined)
    const recipe = { id: recipeId, externalId: candidate.externalId, title: candidate.title, ...(mealId && { mealId }), source: { provider: 'Recipe Keeper', ...(candidate.source && { reference: candidate.source }) }, ...(candidate.category && { category: candidate.category }), ...(candidate.prepMinutes !== undefined && { prepMinutes: candidate.prepMinutes }), ...(candidate.cookMinutes !== undefined && { cookMinutes: candidate.cookMinutes }), ...(candidate.yield && { yield: candidate.yield }), ...(candidate.ingredients && { ingredients: candidate.ingredients }), ...(candidate.instructions && { instructions: candidate.instructions }) }
    const { applied } = update((current) => ({ ...current, recipes: [...current.recipes, recipe], meals: importDestination === 'new' ? [...current.meals, { id: mealId!, name: candidate.title, active: true, ...(newToHousehold && { provisional: true }), safetyReview: 'unknown', recipeIds: [recipeId] }] : targetMeal ? current.meals.map((meal) => meal.id === targetMeal.id ? { ...meal, recipeIds: [...(meal.recipeIds ?? []), recipeId], safetyReview: 'unknown' } : meal) : current.meals }))
    if (!applied) return
    setMessage(importDestination === 'recipe' ? 'Recipe saved without a meal.' : 'Recipe saved. Confirm compatibility before planning.')
    const remainingCandidates = candidates.filter((item) => item.externalId !== candidate.externalId)
    setCandidates(remainingCandidates); setSelectedCandidate(remainingCandidates[0]?.externalId ?? ''); setNewToHousehold(false)
  }
  const visibleCandidates = candidates.filter((candidate) => candidate.title.toLowerCase().includes(candidateQuery.trim().toLowerCase()))
  const chosenCandidate = visibleCandidates.find((candidate) => candidate.externalId === selectedCandidate) ?? visibleCandidates[0]
  const repairPlan = state.plans.find((plan) => plan.id === repairPlanId && plan.confirmed)
  const repairTarget = repairPlan?.slots.find((slot) => slot.id === repairSlotId)
  const repairWastesFood = (preview: RepairPreview) => wastesFreshFood(state, { ...state, plans: state.plans.map((plan) => preview.plans.find((repaired) => repaired.id === plan.id) ?? plan) }, preview.perishableRisks)
  const repairGroceryChanges = repairPreview && repairPlan ? (() => {
    const planIds = repairPreview.plans.map((plan) => plan.id)
    const before = planIds.flatMap((planId) => buildGroceryList(state, planId).items.map((item) => item.label))
    const afterState = { ...state, plans: state.plans.map((plan) => repairPreview.plans.find((repaired) => repaired.id === plan.id) ?? plan) }
    const after = planIds.flatMap((planId) => buildGroceryList(afterState, planId).items)
    return { added: after.filter((item) => !before.includes(item.label)).map((item) => `${item.label}${item.manualQuantityAdjustment ? ' (Manual quantity adjustment)' : ''}`), removed: before.filter((item) => !after.some((candidate) => candidate.label === item)), manual: after.filter((item) => item.manualQuantityAdjustment).map((item) => item.label) }
  })() : undefined
  const repairMeal = state.meals.find((meal) => meal.id === repairTarget?.mealId)
  const repairNormalRecipeId = repairMeal?.recipeIds?.map((id) => state.recipes.find((recipe) => recipe.id === id)?.id).find(Boolean) ?? state.recipes.find((recipe) => recipe.mealId === repairMeal?.id)?.id
  const repairSlotHasLeftoverLink = (slotId: string) => {
    const slot = repairPlan?.slots.find((item) => item.id === slotId)
    return Boolean(slot?.leftoverFromSlotId || slot?.leftoverLotIds?.length || repairPlan?.slots.some((item) => !item.dinnerReadyAt && item.leftoverFromSlotId === slotId))
  }
  const showRepair = (kind: 'simpler' | 'swap' | 'leftovers' | 'recovery' | 'takeout' | 'replan', mealId?: string, recipeId?: string, swapSlotId?: string, leftoverLotId?: string, adaptationId?: string) => {
    if (!repairPlan || !repairTarget) return
    setPerishableAcknowledged(false)
    try { setRepairPreview(previewRepair(state, repairPlan, { slotId: repairTarget.id, kind, ...(mealId && { mealId }), ...(recipeId && { recipeId }), ...(swapSlotId && { swapSlotId }), ...(leftoverLotId && { leftoverLotId }), ...(adaptationId && { adaptationId }), ...(kind === 'takeout' && { takeoutContext }) })) }
    catch (error) { setRepairPreview(undefined); setMessage(error instanceof Error ? error.message : 'That repair is no longer valid.') }
  }
  // In shared mode the dinner's link is what marks leftovers as used, so using or releasing them leaves the lot itself alone.
  const confirmRepair = () => {
    if (!repairPreview) return
    if (!repairPlan || !repairTarget) return
    let verified: RepairPreview
    try { verified = previewRepair(state, repairPlan, repairPreview.choice) }
    catch { setRepairPreview(undefined); setMessage('Plan changes invalidated this preview. Review the options again.'); return }
    const perishableRisk = repairWastesFood(verified)
    if (perishableRisk && !perishableAcknowledged) { setMessage('Acknowledge the confirmed perishable groceries before replacing this meal.'); return }
    if (!window.confirm('Apply this repair?')) return
    const priorOutcome = correctedOutcomes(state.outcomes).find((outcome) => outcome.planId === repairPlan.id && outcome.planSlotId === repairTarget.id)
    const retroactiveTakeoutOutcome = verified.choice.kind === 'takeout' && repairTarget.dinnerReadyAt && priorOutcome ? { id: crypto.randomUUID(), planId: repairPlan.id, planSlotId: repairTarget.id, correctionOfOutcomeId: priorOutcome.id, recordedAt: new Date().toISOString(), dinnerReadyAt: repairTarget.dinnerReadyAt, acceptance: priorOutcome.acceptance, personFeedback: priorOutcome.personFeedback, recoveryClassification: classifyRecovery({ acceptance: priorOutcome.acceptance, repairKind: 'takeout', takeoutContext: verified.choice.takeoutContext }) } : undefined
    const next: AppStateV4 = { ...state, plans: state.plans.map((plan) => { const repaired = verified.plans.find((item) => item.id === plan.id); const drafts = verified.revisionDrafts.filter((draft) => draft.planId === plan.id); return !repaired ? plan : { ...repaired, repairRevisions: [...(plan.repairRevisions ?? []), ...drafts.map((draft) => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), slotId: draft.slotId, kind: draft.kind, ...(perishableRisk && { perishableDisposition: 'acknowledged-preservation-risk' as const }), ...(verified.choice.leftoverLotId && { leftoverLotId: verified.choice.leftoverLotId }), ...(verified.choice.adaptationId && { adaptationId: verified.choice.adaptationId }), ...(draft.kind === 'recovery' && verified.choice.kind !== 'recovery' && { reason: 'replan' }), ...(verified.choice.reason && { reason: verified.choice.reason }), ...(draft.kind === 'takeout' && verified.choice.takeoutContext && { takeoutContext: verified.choice.takeoutContext }) }))] } }), outcomes: retroactiveTakeoutOutcome ? [...state.outcomes, retroactiveTakeoutOutcome] : state.outcomes, leftoverLots: shared ? state.leftoverLots.map((lot) => verified.leftoverLots.find((item) => item.id === lot.id)?.active === false && !verified.consumedLotIds.includes(lot.id) ? { ...lot, active: false } : lot) : verified.leftoverLots }
    if (!valid(next)) { setMessage('Changes are invalid and were not applied.'); return }
    if (!commit(next, false).applied) return
    setRepairPreview(undefined); setRepairPlanId(''); setRepairSlotId(undefined); setRepairOpen(false); requestFocus(`change-${repairTarget.id}`); setReviewNeeded((notices) => { const next = new Set(notices); verified.revisionDrafts.forEach((draft) => next.delete(`${draft.planId}:${draft.slotId}`)); return next }); setMessage('Plan repair confirmed.')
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
  const saveAdaptation = () => {
    const result = adaptSharedMeal({ dinerId: adaptationDinerId, issue: adaptationIssue.trim(), name: adaptationName.trim(), solvesIssue: adaptationChecks.solvesIssue, coordinatedCooking: adaptationChecks.coordinatedCooking, secondEntree: !adaptationChecks.noSecondEntree, unplannedProtein: !adaptationChecks.noUnplannedProtein, separateTimeline: !adaptationChecks.noSeparateTimeline, extraEffort: !adaptationChecks.noExtraEffort })
    const meal = state.meals.find((item) => item.id === adaptationMealId)
    const normalRecipeId = meal?.recipeIds?.map((id) => state.recipes.find((recipe) => recipe.id === id)?.id).find(Boolean) ?? state.recipes.find((recipe) => recipe.mealId === meal?.id)?.id
    const recipe = state.recipes.find((item) => item.id === adaptationRecipeId)
    if (!result.valid || !meal || !adaptationName.trim() || !recipe || recipe.id === normalRecipeId || !(recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id))) { setMessage(result.reason ?? 'Choose a meal, distinct linked recipe, and adaptation name first.'); return }
    const { applied } = update((current) => ({ ...current, meals: current.meals.map((item) => item.id !== adaptationMealId ? item : { ...item, adaptations: [...(item.adaptations ?? []), { id: crypto.randomUUID(), name: adaptationName.trim(), recipeId: adaptationRecipeId, dinerId: adaptationDinerId, issue: adaptationIssue.trim(), solvesIssue: true, coordinatedCooking: true, noSecondEntree: true, noUnplannedProtein: true, noSeparateTimeline: true, noExtraEffort: true }] }) }))
    if (!applied) return
    setAdaptationName(''); setAdaptationIssue(''); setAdaptationRecipeId(''); setMessage('Shared-meal adaptation saved.')
  }
  const linkRecovery = (mealId: string, recoveryMealId: string) => {
    if (mealId === recoveryMealId || (state.meals.find((meal) => meal.id === mealId)?.recoveryMealIds?.length ?? 0) >= 50) return
    update((current) => ({ ...current, meals: current.meals.map((meal) => meal.id !== mealId || meal.recoveryMealIds?.includes(recoveryMealId) ? meal : { ...meal, recoveryMealIds: [...(meal.recoveryMealIds ?? []), recoveryMealId] }) }))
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
  const openDinner = (planId: string, slotId: string) => { setMessage(''); setDestination('Today', { planId, slotId }) }
  /** One dinner is changed at a time. A shortfall has its own review. */
  const openRepair = (planId: string, slotId: string) => {
    if (failedLeftovers.some((item) => item.planId === planId && item.dependentSlotId === slotId)) { openFailedRepair(planId, slotId); return }
    setFailedRepair(undefined); setWeekId(planId); setRepairPlanId(planId); setRepairSlotId(slotId); setRepairPreview(undefined); setRepairOpen(true); requestFocus('repair-heading')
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

  const feedbackPanel = feedbackPlan && feedbackSlot && feedbackSlot.id === dinner?.slot.id && <section className="feedback" aria-labelledby="feedback-heading">
        <h3 id="feedback-heading" tabIndex={-1}>Dinner feedback</h3>
        <p className="muted">How did {feedbackMeal?.name ?? 'dinner'} go? Being away or not hungry doesn’t count against it.</p>
        {(feedbackSlot.expectedDinerIds ?? state.household.diners.filter((diner) => diner.active).map((diner) => diner.id)).flatMap((dinerId) => state.household.diners.filter((diner) => diner.id === dinerId)).map((diner) => <label key={diner.id}>{diner.name}<select aria-label={`Feedback for ${diner.name}`} value={personFeedback[diner.id] ?? ''} onChange={(event) => setPersonFeedback((current) => ({ ...current, [diner.id]: event.target.value as FeedbackChoice }))}><option value="">Not reported</option><option value="accepted">Ate it</option><option value="rejected">Refused it</option><option value="absent">Absent</option><option value="ate-separately">Ate separately</option><option value="not-hungry">Not hungry</option></select></label>)}
        {!leftoverConsumer(feedbackSlot) && feedbackSlot.mealId && <label>Active effort minutes<input aria-label="Active effort minutes" type="number" min="0" max="10080" value={activeEffortMinutes} onChange={(event) => setActiveEffortMinutes(event.target.value)} /></label>}
        {!leftoverConsumer(feedbackSlot) && feedbackSlot.mealId && <label>Leftover coverage<select aria-label="Leftover coverage" value={leftoverCoverage} onChange={(event) => setLeftoverCoverage(event.target.value as typeof leftoverCoverage)}><option value="">Not reported</option><option value="none">None</option><option value="some">Some, not a dinner</option><option value="one">One dinner</option><option value="more-than-one">More than one dinner</option></select></label>}
        <p className="actions"><button className="primary" onClick={submitFeedback}>Save feedback</button><button onClick={() => { setFeedbackTarget(undefined); setFeedbackCorrectionId(undefined); update((current) => ({ ...current, plans: current.plans.map((plan) => plan.id !== feedbackPlan.id ? plan : { ...plan, slots: plan.slots.map((slot) => slot.id === feedbackSlot.id ? { ...slot, feedbackDismissed: true } : slot) }) })) }}>Not now</button></p>
      </section>
  const repairPanel = repairOpen && repairTarget && <div className="repair-options">
          <h3 id="repair-heading" tabIndex={-1}>{repairTarget.dinnerReadyAt ? 'Correct' : 'Change'} dinner for {fullDate(repairTarget.date)}</h3>
          <p className="muted">You’ll see every effect before anything is saved.</p>
          {repairPlan && leftoversUncovered(state, repairPlan, repairTarget) && <p>The leftovers planned for this dinner are no longer being made. Choose another dinner, then confirm the change.</p>}
          <p className="actions">{!repairTarget.dinnerReadyAt && <>{repairTarget.mealId && <button onClick={() => showRepair('replan')}>Replan with eligible meal</button>}{!leftoverConsumer(repairTarget) && repairMeal?.adaptations?.filter((adaptation) => adaptation.solvesIssue && adaptation.coordinatedCooking && adaptation.noSecondEntree && adaptation.noUnplannedProtein && adaptation.noSeparateTimeline && adaptation.noExtraEffort && adaptation.recipeId && adaptation.recipeId !== repairTarget.recipeId && adaptation.recipeId !== repairNormalRecipeId && state.recipes.some((recipe) => recipe.id === adaptation.recipeId && (recipe.mealId === repairTarget.mealId || repairMeal.recipeIds?.includes(recipe.id)))).map((adaptation) => <button key={adaptation.id} onClick={() => showRepair('simpler', repairTarget.mealId, adaptation.recipeId, undefined, undefined, adaptation.id)}>Use {adaptation.name}</button>)}{!repairSlotHasLeftoverLink(repairTarget.id) && repairPlan!.slots.filter((slot) => slot.id !== repairTarget.id && slot.mealId && !slot.dinnerReadyAt && !repairSlotHasLeftoverLink(slot.id)).map((slot) => <button key={slot.id} onClick={() => showRepair('swap', undefined, undefined, slot.id)}>Swap with {state.meals.find((meal) => meal.id === slot.mealId)?.name}</button>)}{state.leftoverLots.filter((lot) => lot.active !== false && (lot.dinnerCoverage === 'one' || lot.dinnerCoverage === 'more-than-one') && lot.sourceMealId && !state.plans.some((plan) => plan.slots.some((slot) => slot.leftoverLotIds?.includes(lot.id)))).map((lot) => <button key={lot.id} onClick={() => showRepair('leftovers', lot.sourceMealId, undefined, undefined, lot.id)}>Use confirmed leftovers</button>)}{repairMeal?.recoveryMealIds?.map((mealId) => <button key={mealId} onClick={() => showRepair('recovery', mealId)}>Use recovery {state.meals.find((meal) => meal.id === mealId)?.name}</button>)}</>}<label>Takeout context<select value={takeoutContext} onChange={(event) => setTakeoutContext(event.target.value as typeof takeoutContext)}><option value="planned">Planned</option><option value="unforeseeable-disruption">Unforeseeable disruption</option><option value="predictable-planning-or-acceptance-failure">Predictable planning or acceptance failure</option></select></label><button onClick={() => showRepair('takeout')}>Choose takeout</button></p>
          {repairPreview && <div><p>Repair preview: {repairPreview.choice.adaptationId ? `${state.meals.find((meal) => meal.id === repairTarget.mealId)?.name} uses ${repairMeal?.adaptations?.find((adaptation) => adaptation.id === repairPreview.choice.adaptationId)?.name}` : `${state.meals.find((meal) => meal.id === repairTarget.mealId)?.name} becomes ${repairPreview.choice.kind === 'takeout' ? 'takeout' : state.meals.find((meal) => meal.id === repairPreview.plan.slots.find((slot) => slot.id === repairTarget.id)?.mealId)?.name}`}. Unaffected days stay unchanged.</p>{repairPreview.changedSlotIds.length > 0 && <ul>{repairPreview.revisionDrafts.map((draft) => { const before = state.plans.find((plan) => plan.id === draft.planId)?.slots.find((slot) => slot.id === draft.slotId); const after = repairPreview.plans.find((plan) => plan.id === draft.planId)?.slots.find((slot) => slot.id === draft.slotId); return <li key={`${draft.planId}:${draft.slotId}`}>{before?.date}: {state.meals.find((meal) => meal.id === before?.mealId)?.name ?? 'Takeout'} → {state.meals.find((meal) => meal.id === after?.mealId)?.name ?? 'Takeout'}{before?.leftoverFromSlotId !== after?.leftoverFromSlotId && ' (planned leftover dependency changed)'}{JSON.stringify(before?.leftoverLotIds ?? []) !== JSON.stringify(after?.leftoverLotIds ?? []) && ` (confirmed leftover lots: ${(before?.leftoverLotIds ?? []).join(', ') || 'none'} → ${(after?.leftoverLotIds ?? []).join(', ') || 'none'})`}</li> })}</ul>}{repairPreview.consumedLotIds.length > 0 && <p>Confirmed leftover lots consumed: {repairPreview.consumedLotIds.join(', ')}.</p>}{repairPreview.releasedLotIds.length > 0 && <p>Confirmed leftover lots released: {repairPreview.releasedLotIds.join(', ')}.</p>}{repairGroceryChanges && <><p>Grocery changes: {repairGroceryChanges.added.length ? `add ${repairGroceryChanges.added.join(', ')}` : 'no additions'}; {repairGroceryChanges.removed.length ? `remove ${repairGroceryChanges.removed.join(', ')}` : 'no removals'}.</p>{repairGroceryChanges.manual.length > 0 && <p>Manual quantity adjustment: {repairGroceryChanges.manual.join(', ')}.</p>}</>}{repairWastesFood(repairPreview) && <label><input aria-label="Acknowledge perishable grocery risk" type="checkbox" checked={perishableAcknowledged} onChange={(event) => setPerishableAcknowledged(event.target.checked)} /> I understand this replaces meals with confirmed perishables.</label>}<button className="primary" onClick={() => confirmCurrent('repair')}>Confirm repair</button> <button onClick={() => setRepairPreview(undefined)}>See other options</button></div>}
          <p><button className="text-button" onClick={closeRepair}>Keep this dinner</button></p>
        </div>
  const failedRepairPanel = openFailure && failedRepair && <FailedLeftoverRepair key={`${openFailure.dependentSlotId}-${failedRepair.opened}`} state={state} failure={openFailure} today={today} focusHeading={failedRepair.focus} readyRef={failedRepairChoice} onConfirm={() => confirmCurrent('leftovers')} onClose={closeFailedRepair}
    onCorrect={() => { setFailedRepair(undefined); setDestination('Today', { planId: openFailure.planId, slotId: openFailure.sourceSlotId }); openFeedback(openFailure.planId, openFailure.sourceSlotId, openFailure.outcomeId) }} />
  const editing = openFailure && failedRepairPanel ? { planId: openFailure.planId, slotId: openFailure.dependentSlotId, panel: failedRepairPanel, close: closeFailedRepair }
    : repairPlan && repairTarget && repairPanel ? { planId: repairPlan.id, slotId: repairTarget.id, panel: repairPanel, close: closeRepair } : undefined
  const failedDinners = failedLeftovers.flatMap((item) => { const plan = weeks.find((candidate) => candidate.id === item.planId); const slot = plan?.slots.find((candidate) => candidate.id === item.dependentSlotId); return plan && slot ? [{ plan, slot }] : [] })
  const planning = planningWeek || !weeks.length
  const [title, description] = {
    Today: dinner && dinner.slot.date !== today ? ['Dinner record', `${fullDate(dinner.slot.date)} · Week of ${planDates(dinner.plan)}`] : ['Today', fullDate(today)],
    Plan: ['Your week', week ? planDates(week) : 'Start with the dinners your household already knows.'],
    Shop: ['Shopping', week ? `Week of ${planDates(week)}` : 'What the week’s dinners need.'],
    Recipes: ['Recipes', 'The meals your household cooks.'],
    Household: ['Household', 'Who is eating, what to avoid, and which nights are busy.'],
  }[destination]

  return (
    <Shell destination={destination} onNavigate={navigate} title={title} description={description}>
      {shared ? <SharedSaveStatus shared={shared} blocked={blocked} onDropped={() => setMessage('Your unsaved change was dropped.')} /> : <p className="save-status" aria-live="polite">{saveStatus === 'saved' ? 'Changes saved locally.' : 'Changes are not saved locally.'}</p>}
      {message && (!shared || shared.snapshot.save === 'saved') && <p className="message" role="status">{message}</p>}
      {destination === 'Today' && <TodayView state={state} today={today} dinners={dinners} dinner={dinner} issues={dinner ? issuesFor(dinner.plan, dinner.slot) : []}
        failed={failedDinners}
        repair={editing?.slotId === dinner?.slot.id && editing?.panel} feedback={feedbackPanel}
        actions={{
          onChoose: ({ plan, slot }) => { setDestination('Today', { planId: plan.id, slotId: slot.id }); requestFocus('dinner-heading') },
          onStart: ({ plan, slot }) => { startCooking(plan.id, slot.id) },
          onReady: ({ plan, slot }) => { dinnerReady(plan.id, slot.id) },
          onRecordWithoutTiming: ({ plan, slot }) => { recordDinnerWithoutTiming(plan.id, slot.id) },
          onChange: ({ plan, slot }) => { if (slot.id !== dinner?.slot.id) setDestination('Plan'); openRepair(plan.id, slot.id) },
          onKeep: ({ plan, slot }) => keepDinner(plan.id, slot.id),
          onFeedback: ({ plan, slot }, correctionId) => openFeedback(plan.id, slot.id, correctionId),
          onReviewMeal: () => navigate('Recipes'),
          onPlan: () => navigate('Plan'),
        }} />}
      {destination === 'Plan' && <PlanView state={state} plans={weeks} plan={week} failed={failedDinners.filter((item) => item.plan.id !== week?.id)} issuesFor={issuesFor} editing={editing?.planId === week?.id ? editing : undefined}
        setup={planning && <WeekSetup state={state} startDate={planStartDate} preview={weeklyPreview} takeoutDates={plannedTakeoutDates} optionalAction={optionalAction} full={full(state.plans.length, 100)}
          onStartDate={(date) => { setPlanStartDate(date); setWeeklyPreview(undefined) }} onPreview={previewWeeklyPlan} onTakeout={togglePlannedTakeout} onCapacity={setCapacity} onOptional={chooseOptionalMeal} onConfirm={() => confirmCurrent('week')}
          onCancel={weeks.length ? () => { setPlanningWeek(false); setWeeklyPreview(undefined); requestFocus('plan-another') } : undefined} />}
        onChoose={(planId) => { setWeekId(planId); setRepairOpen(false); setRepairPreview(undefined); setFailedRepair(undefined) }} onPlanAnother={planAnotherWeek} onShop={() => navigate('Shop')}
        onReplace={({ plan, slot }) => openRepair(plan.id, slot.id)} actions={{ onOpen: (slotId) => openDinner(week!.id, slotId), onChange: (slotId) => openRepair(week!.id, slotId), onStopChanging: () => editing?.close(), onKeep: (slotId) => keepDinner(week!.id, slotId), onReviewMeal: () => navigate('Recipes'), onCapacity: setCapacity }} />}
      {destination === 'Shop' && <ShopView state={state} plans={weeks} plan={week} onChoose={setWeekId} onPlan={() => navigate('Plan')}
        actions={{
          onMark: (id, availability) => { commit(setAvailability(state, week!.id, id, availability), false) },
          onPerishable: (id, perishable) => { commit(setPerishable(state, week!.id, id, perishable), false) },
          onConfirm: () => confirmCurrent('shopping'),
          onChange: (slotId) => { setDestination('Plan'); openRepair(week!.id, slotId) },
        }} />}
      {destination === 'Household' && <>
      <section aria-labelledby="household-heading">
        <h2 id="household-heading">Diners and nights</h2>
        <form className="actions" onSubmit={(event) => { event.preventDefault(); addDiner() }}>
          <label>Diner name<input maxLength={160} value={dinerName} onChange={(event) => setDinerName(event.target.value)} /></label>
          <button disabled={state.household.diners.length >= 20}>Add diner</button>
        </form>
        {state.household.diners.length > 0 && <ul>{state.household.diners.map((diner) => <li key={diner.id}>{diner.name}<label>Diner name {diner.name}<input aria-label={`Diner name ${diner.name}`} maxLength={160} value={diner.name} onChange={(event) => update((current) => ({ ...current, household: { ...current.household, diners: current.household.diners.map((item) => item.id === diner.id ? { ...item, name: event.target.value } : item) } }))} /></label><label><input aria-label={`Active ${diner.name}`} type="checkbox" checked={diner.active} onChange={(event) => update((current) => ({ ...current, household: { ...current.household, diners: current.household.diners.map((item) => item.id === diner.id ? { ...item, active: event.target.checked } : item) }, ...(event.target.checked && !diner.active ? { meals: current.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) } : {}) }))} /> Active</label></li>)}</ul>}
        <form className="actions" onSubmit={(event) => { event.preventDefault(); addRestriction() }}>
          <label>Hard restriction<input maxLength={160} value={restriction} onChange={(event) => setRestriction(event.target.value)} /></label>
          <label>Applies to<select value={restrictionDinerId} onChange={(event) => setRestrictionDinerId(event.target.value)}><option value="">Everyone</option>{state.household.diners.map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}</select></label>
          <button disabled={state.household.hardRestrictions.length >= 50}>Add restriction</button>
        </form>
        {state.household.hardRestrictions.length > 0 && <ul>{state.household.hardRestrictions.map((item) => <li key={item.id}>{item.label}{item.dinerId && ` — ${state.household.diners.find((diner) => diner.id === item.dinerId)?.name}`} <button aria-label={`Remove restriction ${item.label}`} onClick={() => update((current) => ({ ...current, household: { ...current.household, hardRestrictions: current.household.hardRestrictions.filter((restriction) => restriction.id !== item.id) }, meals: current.meals.map((meal) => ({ ...meal, safetyReview: 'unknown' })) }))}>Remove</button></li>)}</ul>}
        <form className="actions" onSubmit={(event) => { event.preventDefault(); addException() }}>
          <label>Exception date<input type="date" value={exceptionDate} onChange={(event) => setExceptionDate(event.target.value)} /></label>
          <label>Exception note<input maxLength={500} value={exceptionNote} onChange={(event) => setExceptionNote(event.target.value)} /></label>
          <label><input aria-label="Constrained night" type="checkbox" checked={exceptionConstrained} onChange={(event) => { setExceptionConstrained(event.target.checked); if (event.target.checked) setExceptionHandsOff(false) }} /> Quick-cook night (30 minutes hands-on)</label>
          <label><input aria-label="Hands-off night" type="checkbox" checked={exceptionHandsOff} onChange={(event) => { setExceptionHandsOff(event.target.checked); if (event.target.checked) setExceptionConstrained(false) }} /> Hands-off night (planned leftovers or your marked slow-cooker recipe)</label>
          <button disabled={state.household.scheduleExceptions.length >= 100 && !state.household.scheduleExceptions.some((item) => item.date === exceptionDate)}>Add exception</button>
        </form>
        {state.household.scheduleExceptions.length > 0 && <ul>{state.household.scheduleExceptions.map((item) => <li key={item.id}>{item.date}: {item.handsOff ? 'Hands-off' : item.constrained ? 'Quick-cook' : 'Normal'}{item.note && ` — ${item.note}`}</li>)}</ul>}
      </section>
      <p className="actions">
        <button onClick={() => download('whats-for-dinner-backup.json', exportAppState(state))}>Export backup</button>
        {!shared && <><label>
          Import backup
          <input type="file" accept="application/json" onChange={onImport} />
        </label>
        <button onClick={reset}>Reset data</button></>}
      </p>
      </>}
      {destination === 'Recipes' && <>
      <section aria-labelledby="meals-heading">
        <h2 id="meals-heading">Meal library</h2>
        <p>{state.meals.filter((meal) => meal.active).length} selected. For a useful first plan, select 8–12 active meals.</p>
        <form className="actions" onSubmit={(event) => { event.preventDefault(); addMeal() }}>
          <label>Meal name<input maxLength={160} value={mealName} onChange={(event) => setMealName(event.target.value)} /></label>
          <label><input aria-label={`Plan one leftover dinner for ${mealName}`} type="checkbox" checked={plannedLeftoverDinner} onChange={(event) => setPlannedLeftoverDinner(event.target.checked)} /> Plan one leftover dinner</label>
          <button disabled={full(state.meals.length, 500)}>Add meal</button>
        </form>
        {state.meals.length > 0 && state.household.diners.length > 0 && <form className="actions" onSubmit={(event) => { event.preventDefault(); saveAdaptation() }}>
          <label>Adapt meal<select value={adaptationMealId} onChange={(event) => { setAdaptationMealId(event.target.value); setAdaptationRecipeId('') }}><option value="">Choose a meal</option>{state.meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}</option>)}</select></label>
          <label>Adaptation recipe<select value={adaptationRecipeId} onChange={(event) => setAdaptationRecipeId(event.target.value)}><option value="">Choose a distinct linked recipe</option>{state.recipes.filter((recipe) => { const meal = state.meals.find((item) => item.id === adaptationMealId); const normalRecipeId = meal?.recipeIds?.map((id) => state.recipes.find((item) => item.id === id)?.id).find(Boolean) ?? state.recipes.find((item) => item.mealId === meal?.id)?.id; return recipe.id !== normalRecipeId && (recipe.mealId === adaptationMealId || meal?.recipeIds?.includes(recipe.id)) }).map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}</select></label>
          <label>Diner<select value={adaptationDinerId} onChange={(event) => setAdaptationDinerId(event.target.value)}><option value="">Choose a diner</option>{state.household.diners.map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}</select></label>
          <label>Issue<input maxLength={500} value={adaptationIssue} onChange={(event) => setAdaptationIssue(event.target.value)} /></label>
          <label>Shared adaptation<input maxLength={160} value={adaptationName} onChange={(event) => setAdaptationName(event.target.value)} /></label><button>Add shared adaptation</button>
          {Object.entries({ solvesIssue: 'Solves the issue', coordinatedCooking: 'One coordinated cooking session', noSecondEntree: 'No second entree', noUnplannedProtein: 'No unplanned non-staple protein', noSeparateTimeline: 'No separate timeline', noExtraEffort: 'No needless extra effort' }).map(([key, label]) => <label key={key}><input aria-label={label} type="checkbox" checked={adaptationChecks[key as keyof typeof adaptationChecks]} onChange={(event) => setAdaptationChecks((current) => ({ ...current, [key]: event.target.checked }))} /> {label}</label>)}
        </form>}
        {state.meals.length > 1 && <p className="actions"><label>Meal needing recovery<select aria-label="Meal needing recovery" value={recoveryMealId} onChange={(event) => setRecoveryMealId(event.target.value)}><option value="">Choose a meal</option>{state.meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}</option>)}</select></label><label>Recovery meal<select aria-label="Recovery meal" value={recoveryTargetId} onChange={(event) => setRecoveryTargetId(event.target.value)}><option value="">Choose a recovery meal</option>{state.meals.filter((meal) => meal.id !== recoveryMealId).map((meal) => <option key={meal.id} value={meal.id}>{meal.name}</option>)}</select></label><button disabled={!recoveryMealId || !recoveryTargetId || (state.meals.find((meal) => meal.id === recoveryMealId)?.recoveryMealIds?.length ?? 0) >= 50} onClick={() => { linkRecovery(recoveryMealId, recoveryTargetId); setRecoveryTargetId('') }}>Link recovery meal</button></p>}
        <ul className="meal-list">
          {state.meals.map((meal) => {
            const recipes = state.recipes.filter((recipe) => recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id))
            const eligibility = mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal.safetyReview })
            return <li key={meal.id}>
              <label>Meal name {meal.name}<input maxLength={160} value={meal.name} onChange={(event) => { if (event.target.value.trim() && event.target.value.length <= 160) update((current) => ({ ...current, meals: current.meals.map((currentMeal) => currentMeal.id === meal.id ? { ...currentMeal, name: event.target.value } : currentMeal) })) }} /></label>
              <label><input aria-label={`Active ${meal.name}`} type="checkbox" checked={meal.active} onChange={(event) => update((current) => ({ ...current, meals: current.meals.map((currentMeal) => currentMeal.id === meal.id ? { ...currentMeal, active: event.target.checked } : currentMeal) }))} /> Active</label>
              <label><input aria-label={`Plan one leftover dinner for ${meal.name}`} type="checkbox" checked={meal.plannedLeftoverDinner === true} onChange={(event) => update((current) => ({ ...current, meals: current.meals.map((currentMeal) => currentMeal.id === meal.id ? { ...currentMeal, plannedLeftoverDinner: event.target.checked || undefined } : currentMeal) }))} /> Plan one leftover dinner</label>
              <label>Safety review for {meal.name}<select value={meal.safetyReview ?? 'unknown'} onChange={(event) => update((current) => ({ ...current, meals: current.meals.map((currentMeal) => currentMeal.id === meal.id ? { ...currentMeal, safetyReview: event.target.value as 'unknown' | 'approved' | 'rejected' } : currentMeal) }))}><option value="unknown">Unknown</option><option value="approved">Compatibility confirmed</option><option value="rejected">Not compatible</option></select></label>
              {recipes.map((recipe) => <div key={recipe.id}><p>Recipe: {recipe.title}</p><label><input aria-label={`Hands-off slow cooker ${recipe.title}`} type="checkbox" checked={recipe.handsOffSlowCooker === true} onChange={(event) => update((current) => ({ ...current, recipes: current.recipes.map((item) => item.id === recipe.id ? { ...item, handsOffSlowCooker: event.target.checked || undefined } : item) }))} /> I can start this slow-cooker recipe before the hands-off window</label>{recipe.ingredients?.length ? <section aria-label={`Ingredients for ${recipe.title}`}><ul>{recipe.ingredients.map((ingredient, index) => <li key={index}>{ingredient}</li>)}</ul></section> : null}</div>)}
              <p>{recipes.length === 0 ? 'No linked recipe. Grocery ingredients are incomplete.' : `${recipes.length} linked recipe${recipes.length === 1 ? '' : 's'}. ${recipes.some((recipe) => !recipe.ingredients?.length) ? 'Grocery ingredients are incomplete.' : 'Grocery ingredients are available.'}`}</p>
              <p>{eligibility.eligible ? 'Eligible to plan.' : eligibility.reason}</p>
              {state.household.hardRestrictions.length > 0 && <p className="hint">Compatibility confirmation is your review; this app does not certify allergy safety.</p>}
            </li>
          })}
        </ul>
        {state.recipes.length > 0 && <section aria-label="Saved recipes"><h3>Saved recipes</h3><ul>{state.recipes.map((recipe) => {
          const mealId = recipe.mealId ?? state.meals.find((meal) => meal.recipeIds?.includes(recipe.id))?.id ?? ''
          return <li key={recipe.id}><label>Meal association for {recipe.title}<select value={mealId} onChange={(event) => setRecipeAssociation(recipe.id, event.target.value)}><option value="">Unlinked</option>{state.meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}</option>)}</select></label></li>
        })}</ul></section>}
      </section>
      <section aria-labelledby="recipe-keeper-heading">
        <h2 id="recipe-keeper-heading">Recipe Keeper import</h2>
        <label>Recipe Keeper ZIP<input aria-label="Recipe Keeper ZIP" type="file" accept="application/zip,.zip" onChange={onRecipeKeeperImport} /></label>
        {candidates.length > 0 && <div className="recipe-import">
          <label>Search recipes<input value={candidateQuery} onChange={(event) => { setCandidateQuery(event.target.value); setNewToHousehold(false) }} /></label>
          <label>Recipe<select value={chosenCandidate?.externalId ?? ''} onChange={(event) => { setSelectedCandidate(event.target.value); setNewToHousehold(false) }}>{visibleCandidates.map((candidate) => <option key={candidate.externalId} value={candidate.externalId}>{candidate.title}</option>)}</select></label>
          {chosenCandidate && <p>Preview: {chosenCandidate.title}{chosenCandidate.category && ` — ${chosenCandidate.category}`}{chosenCandidate.ingredients && ` (${chosenCandidate.ingredients.length} ingredients)`}</p>}
          <fieldset><legend>Save destination</legend><label><input type="radio" checked={importDestination === 'new'} onChange={() => { setImportDestination('new'); setNewToHousehold(false) }} /> Add as a new meal</label><label><input type="radio" checked={importDestination === 'existing'} onChange={() => { setImportDestination('existing'); setNewToHousehold(false) }} /> Add as a version of an existing meal</label><label><input type="radio" checked={importDestination === 'recipe'} onChange={() => { setImportDestination('recipe'); setNewToHousehold(false) }} /> Save recipe only</label></fieldset>
          {importDestination === 'new' && <label><input aria-label="New to our household" type="checkbox" checked={newToHousehold} onChange={(event) => setNewToHousehold(event.target.checked)} /> New to our household</label>}
          {importDestination === 'existing' && <label>Existing meal<select value={existingMealId} onChange={(event) => setExistingMealId(event.target.value)}><option value="">Choose a meal</option>{state.meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}{meal.name.toLowerCase() === chosenCandidate?.title.toLowerCase() ? ' (title match)' : ''}</option>)}</select></label>}
          <button onClick={saveCandidate} disabled={!chosenCandidate}>Confirm import</button>
          {skipped > 0 && <p>{skipped} recipes were skipped.</p>}
        </div>}
      </section>
      </>}
    </Shell>
  )
}
