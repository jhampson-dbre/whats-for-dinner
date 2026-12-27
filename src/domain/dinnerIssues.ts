import type { AppStateV4 } from '../state/schema'
import { leftoversUncovered } from './failedLeftovers'
import { mealEligibility } from './mealEligibility'
import { correctedOutcomes } from './outcomes'
import { waitsOnIngredient } from './shoppingList'
import { effectiveCapacity } from './weeklyPlan'

type Plan = AppStateV4['plans'][number]
type Slot = Plan['slots'][number]
export type DinnerIssue = 'leftovers' | 'inactive' | 'compatibility' | 'recipe' | 'ingredient' | 'capacity'

export function leftoverConsumer(slot: { leftoverFromSlotId?: string; leftoverLotIds?: string[] }): boolean {
  return Boolean(slot.leftoverFromSlotId || slot.leftoverLotIds?.length)
}

/** The recipe a dinner uses, whichever way the two are linked. */
export function dinnerRecipe(state: AppStateV4, slot: Pick<Slot, 'mealId' | 'recipeId'>) {
  const meal = state.meals.find((item) => item.id === slot.mealId)
  return state.recipes.find((item) => item.id === slot.recipeId) ?? state.recipes.find((item) => item.mealId === meal?.id) ?? state.recipes.find((item) => meal?.recipeIds?.includes(item.id))
}

/** Hands-on minutes as recorded by the household, or else as the recipe says. */
export function handsOnMinutes(state: AppStateV4, slot: Pick<Slot, 'mealId' | 'recipeId'>): { minutes?: number; recorded: boolean } {
  const recipe = dinnerRecipe(state, slot)
  const efforts = correctedOutcomes(state.outcomes).filter((item) => item.mealId === slot.mealId && item.recipeId === recipe?.id && !(item as { leftoverServing?: true }).leftoverServing && item.activeEffortMinutes !== undefined).map((item) => item.activeEffortMinutes!)
  return efforts.length ? { minutes: efforts.reduce((total, value) => total + value, 0) / efforts.length, recorded: true } : { minutes: recipe?.prepMinutes, recorded: false }
}

/** What stops this planned dinner from being cooked as it stands. */
export function dinnerIssues(state: AppStateV4, plan: Plan, slot: Slot): DinnerIssue[] {
  if (slot.dinnerReadyAt || !slot.mealId) return []
  const meal = state.meals.find((item) => item.id === slot.mealId)
  const recipe = dinnerRecipe(state, slot)
  const linked = (candidate: typeof recipe) => Boolean(candidate && (candidate.mealId === meal?.id || meal?.recipeIds?.includes(candidate.id)))
  const associated = recipe ? linked(recipe) : !meal?.recipeIds?.length && !state.recipes.some((item) => item.mealId === meal?.id)
  const selectedRecipe = state.recipes.find((item) => item.id === slot.recipeId)
  const { minutes } = handsOnMinutes(state, slot)
  const capacity = effectiveCapacity(state, slot.date)
  const issues: DinnerIssue[] = []
  if (slot.leftoverLotIds?.some((lotId) => state.leftoverLots.some((lot) => lot.id === lotId && lot.active === false)) || leftoversUncovered(state, plan, slot)) issues.push('leftovers')
  if (!meal?.active) issues.push('inactive')
  if (!mealEligibility({ hardRestrictions: state.household.hardRestrictions, diners: state.household.diners, safetyReview: meal?.safetyReview }).eligible) issues.push('compatibility')
  if (leftoverConsumer(slot)) return issues
  if (!associated) issues.push('recipe')
  if (waitsOnIngredient(state, plan, slot, recipe)) issues.push('ingredient')
  if (capacity === 'hands-off' ? !(linked(selectedRecipe) && selectedRecipe?.handsOffSlowCooker) : capacity === 'constrained' && (minutes === undefined || minutes > 30)) issues.push('capacity')
  return issues
}

/** Every dinner with an issue, as `planId:slotId`. */
export function currentReviewSlots(state: AppStateV4): Set<string> {
  return new Set(state.plans.filter((plan) => plan.confirmed).flatMap((plan) => plan.slots.filter((slot) => dinnerIssues(state, plan, slot).length).map((slot) => `${plan.id}:${slot.id}`)))
}
