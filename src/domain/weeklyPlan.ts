import { mealEligibility } from './mealEligibility'
import { mealLearning } from './learning'
import { correctedOutcomes, observedElapsedMinutes } from './outcomes'
import { recipeUsesUnavailableIngredient } from './grocery'

export const PLAN_WEIGHTS = { acceptanceHistory: 32, effortTimeFit: 18, scheduleContext: 12, sharedAdaptation: 12, variety: 12, leftoverFit: 8, confidence: 6 } as const

type Adaptation = { id: string; recipeId?: string; solvesIssue?: true; coordinatedCooking?: true; noSecondEntree?: true; noUnplannedProtein?: true; noSeparateTimeline?: true; noExtraEffort?: true }
type Meal = { id: string; name: string; active: boolean; provisional?: boolean; plannedLeftoverDinner?: boolean; howOften?: 'weekly' | 'treat'; safetyReview?: 'unknown' | 'approved' | 'rejected'; adaptations?: Adaptation[]; recipeIds?: string[] }
type Recipe = { id: string; title?: string; mealId?: string; prepMinutes?: number; cookMinutes?: number; ingredients?: string[]; handsOffSlowCooker?: boolean }
type Outcome = { id?: string; mealId?: string; recipeId?: string; planSlotId?: string; correctionOfOutcomeId?: string; acceptance?: 'accepted' | 'rejected' | 'neutral' | 'unknown'; cookingStartedAt?: string; dinnerReadyAt?: string; activeEffortMinutes?: number; leftoverServing?: true; leftoverCoverage?: 'none' | 'some' | 'one' | 'more-than-one' }
type PlannerState = { household: { diners?: { id: string; active: boolean }[]; hardRestrictions: { id: string; dinerId?: string }[]; scheduleExceptions: { id?: string; date: string; constrained?: boolean; handsOff?: boolean }[] }; meals: Meal[]; recipes: Recipe[]; outcomes: Outcome[] }

type PlanSlot = { date: string; mealId: string; recipeId?: string; leftoverFrom?: number; kind?: 'cook' | 'leftover' | 'takeout'; score: number; confidence: 'Estimated' | 'Learning' | 'Established'; reasons: string[] }
type OptionalAction = 'fallback' | 'use' | 'adapt' | 'reject'
type Excluded = { mealId: string; reason: string }
type BlockedDate = { date: string; capacity: 'normal' | 'constrained' | 'hands-off' }
export type WeeklyPlan = { kind: 'plan'; slots: PlanSlot[]; excluded: Excluded[]; optional?: { mealId: string; fallbackMealId: string } }
  | { kind: 'guidance'; excluded: Excluded[]; nextStep: string }
  | { kind: 'no-eligible'; excluded: Excluded[]; nextStep: string; blockedDates: BlockedDate[] }

function dateAfter(start: string, days: number): string {
  const date = new Date(`${start}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function recipeFor(meal: Meal, recipes: Recipe[]): Recipe | undefined {
  return meal.recipeIds?.map((id) => recipes.find((recipe) => recipe.id === id)).find((recipe): recipe is Recipe => recipe !== undefined) ?? recipes.find((recipe) => recipe.mealId === meal.id)
}

function sharedAdaptation(meal: Meal, recipes: Recipe[]): { adaptation: Adaptation; recipe: Recipe } | undefined {
  const normalRecipeId = recipeFor(meal, recipes)?.id
  return meal.adaptations?.flatMap((adaptation) => {
    const recipe = recipes.find((item) => item.id === adaptation.recipeId)
    return adaptation.solvesIssue && adaptation.coordinatedCooking && adaptation.noSecondEntree && adaptation.noUnplannedProtein && adaptation.noSeparateTimeline && adaptation.noExtraEffort && recipe && recipe.id !== normalRecipeId && (recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id)) ? [{ adaptation, recipe }] : []
  })[0]
}

export function effectiveCapacity(state: PlannerState, date: string): 'normal' | 'constrained' | 'hands-off' {
  const exceptions = state.household.scheduleExceptions.filter((item) => item.date === date)
  return exceptions.some((item) => item.handsOff) ? 'hands-off' : exceptions.some((item) => item.constrained) ? 'constrained' : 'normal'
}

function fitsCookingCapacity(state: PlannerState, meal: Meal, recipe: Recipe | undefined, date: string): boolean {
  const capacity = effectiveCapacity(state, date)
  return capacity === 'hands-off' ? recipe?.handsOffSlowCooker === true : capacity !== 'constrained' || ((selectedRecipeEffort(state, meal, recipe) ?? Infinity) <= 30)
}

/** Whether a meal can be cooked on a date: active, compatible, cookable with what was bought, and within that night's capacity. */
export function mealFitsDate(state: PlannerState, plan: { shopping?: { items: Array<{ availability: string; sourceLines: string[] }> } }, meal: Meal | undefined, recipe: Recipe | undefined, date: string): boolean {
  return Boolean(meal?.active && (!recipe ? !meal.recipeIds?.length && !state.recipes.some((item) => item.mealId === meal.id) : (recipe.mealId === meal.id || meal.recipeIds?.includes(recipe.id)) && !recipeUsesUnavailableIngredient(recipe, plan.shopping?.items ?? [])) && mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal.safetyReview }).eligible && fitsCookingCapacity(state, meal, recipe, date))
}

const leftoverSlot = (slot: { leftoverFromSlotId?: string; leftoverLotIds?: string[] }) => Boolean(slot.leftoverFromSlotId || slot.leftoverLotIds?.length)

export function normalizedLeftoverServing(state: { plans?: Array<{ slots: Array<{ id: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }> }> }, outcome: Outcome): boolean {
  return outcome.leftoverServing === true || Boolean(outcome.planSlotId && state.plans?.some((plan) => plan.slots.some((slot) => slot.id === outcome.planSlotId && (slot.leftoverFromSlotId || slot.leftoverLotIds?.length))))
}

function selectedRecipeEffort(state: PlannerState, meal: Meal, recipe: Recipe | undefined): number | undefined {
  const corrected = correctedOutcomes(state.outcomes).filter((outcome) => outcome.mealId === meal.id && !normalizedLeftoverServing(state as { plans?: Array<{ slots: Array<{ id: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }> }> }, outcome) && (recipe ? outcome.recipeId === recipe.id : outcome.recipeId === undefined)).flatMap((outcome) => outcome.activeEffortMinutes === undefined ? [] : [outcome.activeEffortMinutes])
  return corrected.length ? corrected.reduce((total, value) => total + value, 0) / corrected.length : recipe?.prepMinutes
}

export type InitialRequest = { kind: 'initial'; startDate: string; optionalAction?: OptionalAction; takeoutDates?: string[] }
export type ReplanState = PlannerState & { plans: Array<{ id: string; slots: Array<{ id: string; date: string; mealId?: string; recipeId?: string; cookingStartedAt?: string; dinnerReadyAt?: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }>; shopping?: { items: Array<{ id?: string; perishable: boolean; availability: string; mealIds: string[]; sourceLines: string[]; sourceSlotIds?: string[] }> } }>; leftoverLots: Array<{ id: string; active?: boolean; sourceMealId?: string; sourcePlanId?: string; sourceSlotId?: string }> }
export type RepairAction = { kind: 'replan' } | { kind: 'simpler'; recipeId: string; adaptationId: string } | { kind: 'swap'; otherDate: string } | { kind: 'leftovers'; leftoverLotId: string } | { kind: 'recovery'; mealId: string } | { kind: 'takeout'; takeoutContext: 'planned' | 'unforeseeable-disruption' | 'predictable-planning-or-acceptance-failure' }
export type RepairRequest = { kind: 'repair'; planId: string; targetDate: string; action: RepairAction }
export type RepairCorePreview = { kind: 'repair'; plan: ReplanState['plans'][number]; plans: ReplanState['plans']; leftoverLots: ReplanState['leftoverLots']; changedSlotIds: string[]; revisionDrafts: Array<{ planId: string; slotId: string; kind: RepairAction['kind'] }>; releasedLotIds: string[]; consumedLotIds: string[]; perishableRisks: Array<{ itemId?: string; sourceSlotId?: string; sourceLine: string }> }
type RepairFailure = Extract<WeeklyPlan, { kind: 'guidance' | 'no-eligible' }> | { kind: 'invalid-target'; nextStep: string }

/** Active meals the household already eats. A meal marked as new counts once someone has eaten it. */
export function knownMeals<M extends { id: string; active: boolean; provisional?: boolean }>(state: { meals: M[]; outcomes: PlannerState['outcomes'] }): M[] {
  const outcomes = correctedOutcomes(state.outcomes)
  return state.meals.filter((meal) => meal.active && !(meal.provisional && !outcomes.some((outcome) => outcome.mealId === meal.id && outcome.acceptance === 'accepted')))
}

const WEEK = 7 * 86_400_000

/** Days a dinner rests before it is preferred again. More dinners to choose from means a longer rest, unless the household said how often. */
function restDays(meal: Meal, dinners: number): number {
  const usual = Math.min(56, Math.max(14, Math.floor(dinners / 2)))
  return meal.howOften === 'weekly' ? 7 : meal.howOften === 'treat' ? Math.max(30, usual) : usual
}

/** Days between a date and the nearest other time each meal is confirmed for, or Infinity. Unfinished dinners in the week being planned do not count. */
function daysFromOtherWeeks(state: PlannerState, startDate: string, cookedOnly = false): (mealId: string, date: string) => number {
  const plans = (state as { plans?: Array<{ confirmed?: boolean; slots: Array<{ date: string; mealId?: string; dinnerReadyAt?: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }> }> }).plans ?? []
  const endDate = dateAfter(startDate, 6)
  const dates = new Map<string, number[]>()
  for (const slot of plans.flatMap((plan) => plan.confirmed ? plan.slots : [])) {
    if (!slot.mealId || (cookedOnly && leftoverSlot(slot)) || (!slot.dinnerReadyAt && slot.date >= startDate && slot.date <= endDate)) continue
    dates.set(slot.mealId, [...dates.get(slot.mealId) ?? [], Date.parse(slot.date)])
  }
  return (mealId, date) => Math.min(...(dates.get(mealId) ?? []).map((other) => Math.abs(Date.parse(date) - other) / 86_400_000), Infinity)
}

function initialPlan(state: PlannerState, startDate: string, optionalAction: OptionalAction = 'fallback', takeoutDates: string[] = [], rest = true, needLeftovers: string[] = [], anyLeftovers = false): WeeklyPlan {
  const outcomes = correctedOutcomes(state.outcomes)
  const excluded: Excluded[] = state.meals.flatMap((meal) => {
    if (!meal.active) return [{ mealId: meal.id, reason: 'Meal is inactive.' }]
    const eligibility = mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal.safetyReview })
    return eligibility.eligible ? [] : [{ mealId: meal.id, reason: eligibility.reason }]
  })
  const eligible = state.meals.filter((meal) => !excluded.some((item) => item.mealId === meal.id))
  const known = knownMeals(state)
  const familiar = eligible.filter((meal) => known.includes(meal))
  const unfamiliar = eligible.filter((meal) => !known.includes(meal))
  if (!familiar.length) return eligible.length ? { kind: 'guidance', excluded, nextStep: 'Add an active compatible familiar meal before planning unfamiliar meals.' } : { kind: 'no-eligible', excluded, nextStep: 'Activate or confirm a compatible meal, then try again.', blockedDates: [] }
  if (familiar.length === 1) return { kind: 'guidance', excluded, nextStep: 'Add another active compatible meal for a useful first plan.' }

  const daysAway = daysFromOtherWeeks(state, startDate)
  const daysFromCooking = daysFromOtherWeeks(state, startDate, true)
  const longestAway = (a: number, b: number) => a === b ? 0 : b - a
  const addedOrder = new Map(state.meals.map((meal, index) => [meal.id, index]))
  // A meal the household passes over must not hide the others, so those that have waited equally long take turns by week.
  // The golden ratio mixes the weeks, so a schedule that repeats, such as every other week, cannot always miss one.
  const mixed = (Math.floor(Date.parse(startDate) / WEEK) * 0.6180339887) % 1
  const furthest = Math.max(...unfamiliar.map((meal) => daysAway(meal.id, startDate)))
  const offers = unfamiliar.filter((meal) => daysAway(meal.id, startDate) === furthest).sort((a, b) => a.id.localeCompare(b.id))
  const optionalMeal: Meal | undefined = offers[Math.floor(mixed * offers.length)]
  const offeredId = optionalMeal?.id
  const optionalAdaptation = optionalMeal && sharedAdaptation(optionalMeal, state.recipes)
  const optionalSelection = optionalMeal && (optionalAction === 'use' || optionalAction === 'adapt' && optionalAdaptation)
  const candidates = [...familiar, ...(optionalSelection ? [optionalMeal] : [])]
  const counts = new Map(candidates.map((meal) => [meal.id, 0]))
  const slots: PlanSlot[] = []
  const reservations = new Map<number, number>()
  const turnWeek = mixed < 0.5
  const nightsOf = (kind: string) => [...Array(7)].filter((_, day) => { const date = dateAfter(startDate, day); return !takeoutDates.includes(date) && effectiveCapacity(state, date) === kind }).length
  const cookedNights = { normal: { weekly: 0, other: 0 }, constrained: { weekly: 0, other: 0 }, 'hands-off': { weekly: 0, other: 0 } }
  let fallbackMealId: string | undefined

  for (let day = 0; day < 7;) {
    const date = dateAfter(startDate, day)
    if (takeoutDates.includes(date)) {
      slots.push({ date, mealId: '', kind: 'takeout', score: 0, confidence: 'Estimated', reasons: ['Planned takeout.'] })
      day++
      continue
    }
    const capacity = effectiveCapacity(state, date)
    const constrained = capacity === 'constrained'
    const leftoverFrom = reservations.get(day)
    if (leftoverFrom !== undefined) {
      const source = slots[leftoverFrom]
      slots.push({ ...source, date, leftoverFrom, kind: 'leftover', reasons: ['Planned leftovers from an earlier dinner.', ...source.reasons] })
      day++
      continue
    }
    // A weekly dinner that is due claims a night, up to half the nights of a kind. The other nights alternate between score and
    // whatever has waited longest, however other dinners are liked. Weekly dinners and leftovers may leave only one other night,
    // so in turn weeks the first one goes to what has waited longest, before any weekly dinner. That way nothing is left out for good.
    const { weekly: weeklyNights, other: otherNights } = cookedNights[capacity]
    const weeklyMayClaim = weeklyNights < Math.ceil(nightsOf(capacity) / 2) && !(turnWeek && otherNights === 0)
    const takesTurn = (otherNights + (turnWeek ? 1 : 0)) % 2 === 1
    const ranked = candidates.filter((meal) => meal !== optionalMeal || day === 0).flatMap((meal) => {
      const adaptation = meal === optionalMeal && optionalAction === 'adapt' ? optionalAdaptation : sharedAdaptation(meal, state.recipes)
      const recipe = meal === optionalMeal && optionalAction === 'adapt' ? adaptation?.recipe : recipeFor(meal, state.recipes)
      const cookingOutcomes = outcomes.filter((outcome) => outcome.mealId === meal.id && !normalizedLeftoverServing(state as { plans?: Array<{ slots: Array<{ id: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }> }> }, outcome) && (!recipe || outcome.recipeId === recipe.id))
      const effort = selectedRecipeEffort(state, meal, recipe)
      const observed = cookingOutcomes.map(observedElapsedMinutes).filter((minutes): minutes is number => minutes !== undefined)
      if (!fitsCookingCapacity(state, meal, recipe, date)) {
        if (capacity === 'hands-off') {
          const reason = `Does not fit hands-off night on ${date}.`
          if (!excluded.some((item) => item.mealId === meal.id && item.reason === reason)) excluded.push({ mealId: meal.id, reason })
          return []
        }
        const reason = effort === undefined ? `Timing is unknown on constrained night ${date}.` : `Does not fit constrained night on ${date}.`
        if (!excluded.some((item) => item.mealId === meal.id && item.reason === reason)) excluded.push({ mealId: meal.id, reason })
        return []
      }
      const used = counts.get(meal.id) ?? 0
      const learning = mealLearning(state.outcomes, meal.id, (state as { plans?: Array<{ slots: Array<{ id: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }> }> }).plans?.flatMap((plan) => plan.slots) ?? [])
      const accepted = outcomes.filter((outcome) => outcome.mealId === meal.id && outcome.acceptance === 'accepted').length
      const rejected = outcomes.filter((outcome) => outcome.mealId === meal.id && outcome.acceptance === 'rejected').length
      const historyScore = accepted || rejected ? Math.round(PLAN_WEIGHTS.acceptanceHistory * accepted / (accepted + rejected)) : PLAN_WEIGHTS.acceptanceHistory / 2
      const confidenceScore = learning.confidence === 'Established' ? PLAN_WEIGHTS.confidence : learning.confidence === 'Learning' ? PLAN_WEIGHTS.confidence / 2 : 0
      const laterDays = [...Array(6 - day)].map((_, offset) => day + offset + 1).filter((candidateDay) => !takeoutDates.includes(dateAfter(startDate, candidateDay)) && !reservations.has(candidateDay))
      const leftoverDay = meal.plannedLeftoverDinner ? laterDays.find((candidateDay) => effectiveCapacity(state, dateAfter(startDate, candidateDay)) === 'hands-off') ?? laterDays.find((candidateDay) => effectiveCapacity(state, dateAfter(startDate, candidateDay)) === 'constrained') ?? laterDays[0] : undefined
      if (meal.plannedLeftoverDinner && leftoverDay === undefined) return []
      const plannedLeftovers = leftoverDay !== undefined
      const score = historyScore + (effort !== undefined ? PLAN_WEIGHTS.effortTimeFit : 0) + PLAN_WEIGHTS.scheduleContext + (adaptation ? PLAN_WEIGHTS.sharedAdaptation : 0) + (used ? 0 : PLAN_WEIGHTS.variety) + (plannedLeftovers ? PLAN_WEIGHTS.leftoverFit : 0) + confidenceScore
      const away = daysAway(meal.id, date)
      const weekly = meal.howOften === 'weekly'
      // Leftovers must not push a weekly dinner off its night.
      const turn = (weekly ? daysFromCooking(meal.id, date) : away) / restDays(meal, familiar.length)
      return [{ meal, recipe, score, band: learning.confidence, used, leftoverDay, away, turn, weekly, mostlyRejected: rejected > accepted, reasons: [
        accepted || rejected ? `Household outcomes contribute ${historyScore}/${PLAN_WEIGHTS.acceptanceHistory}.` : `No household outcome yet (${historyScore}/${PLAN_WEIGHTS.acceptanceHistory} starting point).`,
        capacity === 'hands-off' ? 'Fits this hands-off night with the selected slow-cooker recipe.' : constrained ? 'Fits this constrained night (18 effort/time + 12 schedule).' : 'Fits the household schedule.',
        ...(effort !== undefined ? observed.length ? [`Observed elapsed time is ${Math.round(observed.reduce((total, value) => total + value, 0) / observed.length)} minutes.`] : [] : ['Timing is unknown, so effort/time fit has no points.']),
        adaptation ? meal === optionalMeal && optionalAction === 'adapt' ? `Uses shared adaptation with ${adaptation.recipe.title ?? adaptation.recipe.id}.` : 'A saved shared-meal adaptation is available (12 adaptation).' : 'No saved shared-meal adaptation is needed.',
        used ? 'Used again after other options.' : 'Keeps this week varied (12 variety).',
        ...(rest && !used && turn < 1 && meal !== optionalMeal ? ['Comes back sooner than usual, because nothing better suited was available.'] : []),
        ...(rest && !used && weekly && weeklyMayClaim && turn >= 1 ? ['You plan this about once a week.'] : rest && !used && !weekly && takesTurn && away === Infinity && meal !== optionalMeal ? ['It has not been planned before, so it gets a turn.'] : []),
        ...(plannedLeftovers ? ['Planned leftovers reserve one later dinner (8 leftover fit).'] : []),
        `${learning.confidence}: ${learning.confidence === 'Estimated' ? 'no household outcomes yet.' : learning.confidence === 'Learning' ? 'one or two household outcomes.' : 'three or more household outcomes.'}`,
      ] }]
    })
    // A rested dinner may have taken the place of one whose leftovers would cover this night, so plan for that first.
    // Then try any planned leftovers, since a hands-off night may have to be covered before this one. Failing that, ignore rest.
    if (!ranked.length && rest) {
      const again = (keepRest: boolean, needed: string[], any: boolean) => initialPlan(state, startDate, optionalAction, takeoutDates, keepRest, needed, any)
      return !needLeftovers.includes(date) ? again(true, [...needLeftovers, date], anyLeftovers) : again(!anyLeftovers, anyLeftovers ? [] : needLeftovers, !anyLeftovers)
    }
    if (!ranked.length) return { kind: 'no-eligible', excluded, nextStep: 'Add or confirm a meal that fits every constrained or hands-off night.', blockedDates: [{ date, capacity }] }
    const uncovered = needLeftovers.filter((needed) => needed > date && ![...reservations.keys()].some((reserved) => dateAfter(startDate, reserved) === needed))
    // A treat that is not due waits, even if something else is cooked twice, as long as two others can take turns.
    // Leftovers that only it can provide are the exception.
    const covers = (item: typeof ranked[number]) => uncovered.length > 0 && item.leftoverDay !== undefined && (anyLeftovers || uncovered.includes(dateAfter(startDate, item.leftoverDay)))
    const isTreat = (item: typeof ranked[number]) => item.meal.howOften === 'treat'
    const needsTreat = uncovered.length > 0 && !familiar.some((meal) => meal.plannedLeftoverDinner && meal.howOften !== 'treat' && [...Array(7 - day)].some((_, offset) => {
      const cooking = dateAfter(startDate, day + offset)
      return cooking < uncovered[0] && !takeoutDates.includes(cooking) && !reservations.has(day + offset) && fitsCookingCapacity(state, meal, recipeFor(meal, state.recipes), cooking)
    }))
    const withoutTreats = ranked.filter((item) => !isTreat(item) || item.meal === optionalMeal || (needsTreat && covers(item)) || (item.turn >= 1 && !item.used))
    const offered = rest && withoutTreats.filter((item) => item.meal !== optionalMeal).length > 1 ? withoutTreats : ranked
    const leastUsed = Math.min(...offered.map((item) => item.used))
    const pool = offered.filter((item) => item.used === leastUsed)
    const lastCooking = [...slots].reverse().find((slot) => slot.leftoverFrom === undefined)?.mealId
    const byScore = (a: typeof pool[number], b: typeof pool[number]) => b.score - a.score
    // Liked dinners outscore untried ones, so rest comes before score. Resting never helps a disliked dinner.
    const best = (items: typeof pool) => [...items].sort((a, b) => {
      const first = Number(covers(b)) - Number(covers(a)) || Number(a.meal.id === lastCooking) - Number(b.meal.id === lastCooking)
      if (first || !rest) return first || byScore(a, b) || a.meal.id.localeCompare(b.meal.id)
      const tier = (item: typeof pool[number]) => item.turn < 1 ? 0 : !item.weekly ? 1 : weeklyMayClaim ? 2 : 0
      const byWait = longestAway(a.turn, b.turn)
      const inTier = [byWait || byScore(a, b), takesTurn ? byWait || addedOrder.get(b.meal.id)! - addedOrder.get(a.meal.id)! : byScore(a, b) || byWait, byWait || byScore(a, b)]
      return Number(a.away <= 1) - Number(b.away <= 1)
        || Number(a.mostlyRejected) - Number(b.mostlyRejected)
        || tier(b) - tier(a)
        || inTier[tier(a)]
        || a.meal.id.localeCompare(b.meal.id)
    })[0]
    if (day === 0 && optionalMeal) fallbackMealId = best(pool.filter((item) => item.meal !== optionalMeal))?.meal.id
    const selected = (optionalSelection && day === 0 ? pool.find((item) => item.meal === optionalMeal) : undefined) ?? best(pool)
    slots.push({ date, mealId: selected.meal.id, kind: 'cook', ...(selected.recipe && { recipeId: selected.recipe.id }), score: selected.score, confidence: selected.band, reasons: selected.reasons })
    counts.set(selected.meal.id, selected.used + 1)
    // A dinner that the household chose, or that is placed for its leftovers, was not chosen by turn or score, so it uses up neither.
    const chosen = selected.meal.id === offeredId
    if (!chosen && (selected.weekly || !covers(selected))) cookedNights[capacity][selected.weekly ? 'weekly' : 'other']++
    if (selected.leftoverDay !== undefined) reservations.set(selected.leftoverDay, slots.length - 1)
    day++
  }
  // Name the dinner that taking no action really plans, which can need different leftovers.
  if (optionalSelection && fallbackMealId) {
    const noAction = initialPlan(state, startDate, 'fallback', takeoutDates)
    if (noAction.kind === 'plan') fallbackMealId = noAction.slots[0].mealId
  }
  return { kind: 'plan', slots, excluded, ...(optionalMeal && fallbackMealId && { optional: { mealId: optionalMeal.id, fallbackMealId } }) }
}

export function replanRemainingWeek(state: PlannerState, request: InitialRequest): WeeklyPlan
export function replanRemainingWeek(state: ReplanState, request: RepairRequest): RepairCorePreview | RepairFailure
export function replanRemainingWeek(state: PlannerState | ReplanState, request: InitialRequest | RepairRequest): WeeklyPlan | RepairCorePreview | RepairFailure {
  if (request.kind === 'initial') return initialPlan(state, request.startDate, request.optionalAction, request.takeoutDates)
  const repairState = state as ReplanState
  const plan = repairState.plans.find((item) => item.id === request.planId)
  const target = plan?.slots.find((item) => item.date === request.targetDate)
  if (!plan || !target || (target.dinnerReadyAt && request.action.kind !== 'takeout')) return { kind: 'invalid-target', nextStep: 'Choose an unfinished slot, or correct a completed dinner to takeout.' }
  const sourceLotIds = new Set(request.action.kind === 'takeout' ? repairState.leftoverLots.filter((lot) => lot.sourcePlanId === plan.id && lot.sourceSlotId === target.id).map((lot) => lot.id) : [])
  if (request.action.kind === 'takeout' && (plan.slots.some((slot) => slot.leftoverFromSlotId === target.id && slot.dinnerReadyAt) || repairState.plans.some((candidate) => candidate.slots.some((slot) => slot.dinnerReadyAt && slot.leftoverLotIds?.some((lotId) => sourceLotIds.has(lotId)))))) return { kind: 'invalid-target', nextStep: 'Correct the completed dependent dinner first, then correct its leftover source.' }
  if (plan.slots.some((slot) => plan.slots.filter((other) => other.leftoverFromSlotId === slot.id).length > 1) || repairState.plans.some((candidate) => candidate.slots.some((slot) => (slot.leftoverLotIds?.length ?? 0) > 1) || repairState.leftoverLots.some((lot) => repairState.plans.flatMap((candidate) => candidate.slots).filter((slot) => slot.leftoverLotIds?.includes(lot.id)).length > 1))) return { kind: 'invalid-target', nextStep: 'Repair malformed leftover links before replanning.' }
  const slots = plan.slots.map((slot) => ({ ...slot }))
  const changed = new Set<string>()
  const replace = (next: Partial<typeof target>) => { Object.assign(slots.find((slot) => slot.id === target.id)!, next); changed.add(target.id) }
  const validRecipe = (meal: Meal | undefined, recipe: Recipe | undefined, date: string) => mealFitsDate(state, plan, meal, recipe, date)
  const releasedLotIds = target.leftoverLotIds ?? []
  const deactivatedLotIds = request.action.kind === 'takeout' ? repairState.leftoverLots.filter((lot) => sourceLotIds.has(lot.id) && lot.active !== false).map((lot) => lot.id) : []
  let consumedLotIds: string[] = []
  if (request.action.kind === 'simpler') {
    const meal = state.meals.find((item) => item.id === target.mealId)
    const action = request.action as Extract<RepairAction, { kind: 'simpler' }>
    const recipe = state.recipes.find((item) => item.id === action.recipeId)
    if (target.leftoverFromSlotId || target.leftoverLotIds?.length || !action.adaptationId || action.recipeId === target.recipeId || action.recipeId === recipeFor(meal!, state.recipes)?.id || !meal?.adaptations?.some((item) => item.id === action.adaptationId && item.recipeId === action.recipeId && item.solvesIssue && item.coordinatedCooking && item.noSecondEntree && item.noUnplannedProtein && item.noSeparateTimeline && item.noExtraEffort) || !validRecipe(meal, recipe, target.date)) return { kind: 'invalid-target', nextStep: 'Choose a saved compatible simpler recipe.' }
    replace({ recipeId: action.recipeId })
  } else if (request.action.kind === 'recovery') {
    const meal = state.meals.find((item) => item.id === (request.action as Extract<RepairAction, { kind: 'recovery' }>).mealId)
    const recipe = meal && recipeFor(meal, state.recipes)
    if (!validRecipe(meal, recipe, target.date)) return { kind: 'invalid-target', nextStep: 'Choose an eligible recovery meal.' }
    replace({ mealId: meal!.id, recipeId: recipe?.id, leftoverFromSlotId: undefined, leftoverLotIds: undefined })
  }
  else if (request.action.kind === 'takeout') {
    replace({ mealId: undefined, recipeId: undefined, leftoverFromSlotId: undefined, leftoverLotIds: undefined })
    const targetSlot = slots.find((slot) => slot.id === target.id)!
    delete targetSlot.cookingStartedAt
  }
  else if (request.action.kind === 'leftovers') {
    const lot = repairState.leftoverLots.find((item) => item.id === (request.action as Extract<RepairAction, { kind: 'leftovers' }>).leftoverLotId && item.active !== false)
    if (!lot || repairState.plans.some((candidate) => candidate.slots.some((slot) => slot.id !== target.id && slot.leftoverLotIds?.includes(lot.id)))) return { kind: 'invalid-target', nextStep: 'Choose an available leftover lot.' }
    const sourceMeal = repairState.meals.find((meal) => meal.id === lot.sourceMealId)
    if (!sourceMeal?.active || !mealEligibility({ hardRestrictions: repairState.household.hardRestrictions, diners: repairState.household.diners, safetyReview: sourceMeal.safetyReview }).eligible) return { kind: 'invalid-target', nextStep: 'Choose an eligible leftover source.' }
    consumedLotIds = [lot.id]
    replace({ mealId: sourceMeal.id, recipeId: undefined, leftoverFromSlotId: undefined, leftoverLotIds: [lot.id] })
  } else if (request.action.kind === 'swap') {
    const other = slots.find((item) => item.date === (request.action as Extract<RepairAction, { kind: 'swap' }>).otherDate)
    if (!other || other.dinnerReadyAt || target.leftoverFromSlotId || other.leftoverFromSlotId || plan.slots.some((slot) => slot.leftoverFromSlotId === other.id && !slot.dinnerReadyAt)) return { kind: 'invalid-target', nextStep: 'Choose another unfinished unlinked slot.' }
    const targetMeal = state.meals.find((meal) => meal.id === target.mealId)
    const otherMeal = state.meals.find((meal) => meal.id === other.mealId)
    const targetRecipe = state.recipes.find((recipe) => recipe.id === target.recipeId) ?? (targetMeal && recipeFor(targetMeal, state.recipes))
    const otherRecipe = state.recipes.find((recipe) => recipe.id === other.recipeId) ?? (otherMeal && recipeFor(otherMeal, state.recipes))
    if (!validRecipe(otherMeal, otherRecipe, target.date) || !validRecipe(targetMeal, targetRecipe, other.date)) return { kind: 'invalid-target', nextStep: 'Both swapped meals must fit their dates.' }
    const original = { mealId: target.mealId, recipeId: target.recipeId }
    replace({ mealId: other.mealId, recipeId: other.recipeId }); Object.assign(other, original); changed.add(other.id)
  } else if (request.action.kind === 'replan') {
    const meal = state.meals.find((item) => item.id === target.mealId)
    if (!meal) return { kind: 'invalid-target', nextStep: 'Choose a meal to replan.' }
    replace({ recipeId: recipeFor(meal, state.recipes)?.id })
  }
  const dependents = plan.slots.filter((slot) => !slot.dinnerReadyAt && (slot.leftoverFromSlotId === target.id || slot.leftoverLotIds?.some((lotId) => sourceLotIds.has(lotId))))
  const closure = request.action.kind === 'replan' ? [target, ...dependents] : dependents
  const candidateFor = (candidatePlan: typeof plan, slot: typeof target) => {
    const fits = (meal: Meal) => {
    if (!meal.active || !mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal.safetyReview }).eligible) return false
    const recipe = recipeFor(meal, state.recipes)
    if (recipeUsesUnavailableIngredient(recipe, candidatePlan.shopping?.items ?? [])) return false
    return fitsCookingCapacity(state, meal, recipe, slot.date)
    }
    // Replanning a leftover dinner means a different dinner whenever one fits. A changed source may move its meal here.
    return state.meals.find((meal) => fits(meal) && !(request.action.kind === 'replan' && slot.id === target.id && leftoverSlot(slot) && meal.id === slot.mealId)) ?? state.meals.find(fits)
  }
  for (const slot of closure) {
    const candidate = candidateFor(plan, slot)
    if (!candidate) return { kind: 'no-eligible', excluded: [], nextStep: 'No eligible replacement fits this repair.', blockedDates: [] }
    const recipe = recipeFor(candidate, state.recipes)
    const next = slots.find((item) => item.id === slot.id)!
    if (slot.id !== target.id || request.action.kind === 'replan') Object.assign(next, { mealId: candidate.id, recipeId: recipe?.id, leftoverFromSlotId: undefined, leftoverLotIds: undefined })
    changed.add(slot.id)
  }
  const repairedPlans = [{ ...plan, slots }]
  for (const candidatePlan of repairState.plans) {
    if (candidatePlan.id === plan.id || request.action.kind !== 'takeout') continue
    const dependentSlots = candidatePlan.slots.filter((slot) => !slot.dinnerReadyAt && slot.leftoverLotIds?.some((lotId) => sourceLotIds.has(lotId)))
    if (!dependentSlots.length) continue
    const nextSlots = candidatePlan.slots.map((slot) => ({ ...slot }))
    for (const slot of dependentSlots) {
      const candidate = candidateFor(candidatePlan, slot)
      if (!candidate) return { kind: 'no-eligible', excluded: [], nextStep: 'No eligible replacement fits this repair.', blockedDates: [] }
      const recipe = recipeFor(candidate, state.recipes)
      Object.assign(nextSlots.find((item) => item.id === slot.id)!, { mealId: candidate.id, recipeId: recipe?.id, leftoverFromSlotId: undefined, leftoverLotIds: undefined })
    }
    repairedPlans.push({ ...candidatePlan, slots: nextSlots })
  }
  for (const candidatePlan of repairedPlans) for (const slot of candidatePlan.slots) {
    const original = repairState.plans.find((item) => item.id === candidatePlan.id)?.slots.find((item) => item.id === slot.id)
    if (!slot.dinnerReadyAt && original?.cookingStartedAt && (slot.mealId !== original.mealId || slot.recipeId !== original.recipeId)) delete slot.cookingStartedAt
  }
  const changedSlotIds = repairedPlans.flatMap((candidatePlan) => candidatePlan.slots.filter((slot, index) => JSON.stringify(slot) !== JSON.stringify(repairState.plans.find((item) => item.id === candidatePlan.id)!.slots[index])).map((slot) => slot.id))
  const replannedSlotIds = new Set(closure.map((slot) => slot.id))
  const revisionDrafts = repairedPlans.flatMap((candidatePlan) => candidatePlan.slots.filter((slot, index) => JSON.stringify(slot) !== JSON.stringify(repairState.plans.find((item) => item.id === candidatePlan.id)!.slots[index])).map((slot) => ({ planId: candidatePlan.id, slotId: slot.id, kind: candidatePlan.id !== plan.id || (slot.id !== target.id && replannedSlotIds.has(slot.id)) ? 'replan' as const : request.action.kind })))
  const perishableRisks = revisionDrafts.flatMap((draft) => {
    const candidatePlan = repairState.plans.find((item) => item.id === draft.planId)!
    const priorSlot = candidatePlan.slots.find((slot) => slot.id === draft.slotId)
    return candidatePlan.shopping?.items.flatMap((item) => item.perishable && item.availability === 'available' && (item.sourceSlotIds?.includes(draft.slotId) || (!item.sourceSlotIds && priorSlot?.mealId && item.mealIds.includes(priorSlot.mealId))) ? item.sourceLines.flatMap((sourceLine, index) => !item.sourceSlotIds || item.sourceSlotIds[index] === draft.slotId ? [{ itemId: item.id, sourceSlotId: item.sourceSlotIds?.[index], sourceLine }] : []) : []) ?? []
  })
  // Lots used to be switched off when reserved. Bring one back only if its source still reports it and no newer lot replaced it.
  const stillReported = (lot: ReplanState['leftoverLots'][number]) => {
    const outcome = correctedOutcomes(state.outcomes).find((item) => lot.sourceSlotId && item.planSlotId === lot.sourceSlotId)
    const newer = lot.sourceSlotId && repairState.leftoverLots.slice(repairState.leftoverLots.indexOf(lot) + 1).some((item) => item.sourceSlotId === lot.sourceSlotId)
    return !newer && (!outcome || outcome.leftoverCoverage === 'one' || outcome.leftoverCoverage === 'more-than-one')
  }
  return { kind: 'repair', plan: repairedPlans[0], plans: repairedPlans, leftoverLots: repairState.leftoverLots.map((lot) => deactivatedLotIds.includes(lot.id) ? { ...lot, active: false } : releasedLotIds.includes(lot.id) && stillReported(lot) ? { ...lot, active: true } : lot), changedSlotIds, revisionDrafts, releasedLotIds, consumedLotIds, perishableRisks }
}

export function buildWeeklyPlan(state: PlannerState, startDate: string, optionalAction: OptionalAction = 'fallback', takeoutDates: string[] = []): WeeklyPlan {
  return replanRemainingWeek(state, { kind: 'initial', startDate, optionalAction, takeoutDates })
}
