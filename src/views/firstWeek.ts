import type { AppStateV4 } from '../state/schema'
import { mealCompatible } from '../domain/upkeep'
import { knownMeals } from '../domain/weeklyPlan'
import { count } from './dinners'

export type StepId = 'diners' | 'restrictions' | 'meals' | 'checks' | 'week'
type Step = { id: StepId; title: string; note: string; done: boolean; action: string; optional?: boolean }

/** What a household without a week still has to do. A useful week needs two dinners it knows. */
export function firstWeekSteps(state: AppStateV4): Step[] {
  const known = knownMeals(state).filter((meal) => meal.safetyReview !== 'rejected')
  const ready = known.filter((meal) => mealCompatible(state, meal)).length
  const diners = state.household.diners.filter((diner) => diner.active).length
  const restrictions = state.household.hardRestrictions.length
  return [
    { id: 'diners', title: 'Say who eats together', note: diners ? `${count(diners, 'person', 'people')} at the table.` : 'Dinner feedback is kept for each person.', done: diners > 0, action: 'Add people' },
    { id: 'restrictions', title: 'Add anything someone can’t have', note: restrictions ? `${count(restrictions, 'restriction')}. You check each meal against ${restrictions === 1 ? 'it' : 'them'}.` : 'Only if there is something, such as an allergy. Do it before you check meals.', done: restrictions > 0, action: 'Add a restriction', optional: true },
    { id: 'meals', title: 'Add at least two dinners you already make', note: `${known.length ? `${count(known.length, 'dinner')} so far. ` : ''}A name is enough, or bring them all from Recipe Keeper. Eight to twelve give a more varied week.`, done: known.length >= 2, action: 'Add dinners' },
    ...(restrictions ? [{ id: 'checks' as const, title: 'Check the dinners against your restrictions', note: `${ready} of ${count(known.length, 'dinner')} can be planned. At least two are needed.`, done: ready >= 2, action: 'Check dinners' }] : []),
    { id: 'week', title: 'Choose seven dinners', note: 'You see the whole week before you confirm it.', done: false, action: 'Plan the week' },
  ]
}

export const nextStep = (state: AppStateV4) => firstWeekSteps(state).find((step) => !step.done && !step.optional)!
export const readyToPlan = (state: AppStateV4) => firstWeekSteps(state).every((step) => step.done || step.optional || step.id === 'diners' || step.id === 'week')
