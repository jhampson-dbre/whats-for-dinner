import { handsOnMinutes, leftoverConsumer, type DinnerIssue } from '../domain/dinnerIssues'
import { effectiveCapacity } from '../domain/weeklyPlan'
import type { AppStateV4 } from '../state/schema'
import { dateRange } from '../ui/dates'

export type Plan = AppStateV4['plans'][number]
export type Slot = Plan['slots'][number]
export type Dinner = { plan: Plan; slot: Slot }
export type Capacity = ReturnType<typeof effectiveCapacity>

export const planDates = (plan: Plan) => dateRange(plan.slots.map((slot) => slot.date))
export const count = (value: number, one: string, many = `${one}s`) => `${value} ${value === 1 ? one : many}`

export function dinnerName(state: AppStateV4, slot: { mealId?: string }): string {
  return state.meals.find((meal) => meal.id === slot.mealId)?.name ?? 'Takeout'
}
export const dinnerTitle = (state: AppStateV4, slot: Slot) => `${dinnerName(state, slot)}${leftoverConsumer(slot) ? ' leftovers' : ''}`

const answers = { accepted: 'Ate it', rejected: 'Refused it', neutral: 'Not reported', absent: 'Absent', 'ate-separately': 'Ate separately', 'not-hungry': 'Not hungry' }
const coverage = { none: 'none', some: 'some, not a dinner', one: 'one dinner', 'more-than-one': 'more than one dinner' }
export function feedbackText(state: AppStateV4, outcome: AppStateV4['outcomes'][number]): string {
  const people = outcome.personFeedback?.map((item) => `${state.household.diners.find((diner) => diner.id === item.dinerId)?.name ?? 'Someone'}: ${answers[item.neutralReason ?? item.acceptance]}`) ?? []
  return [...people, ...(outcome.activeEffortMinutes === undefined ? [] : [`${outcome.activeEffortMinutes} min hands-on`]), ...(outcome.leftoverCoverage ? [`Leftovers: ${coverage[outcome.leftoverCoverage]}`] : [])].join(' · ') || 'Nothing reported'
}

export type Issue = DinnerIssue | 'failed-leftovers' | 'changed'

/** For someone who can only look. */
const lookText: Partial<Record<Issue, string>> = {
  'failed-leftovers': 'The dinner before this didn’t leave enough, so this one needs another plan.',
  leftovers: 'These leftovers are no longer available, so this one needs another plan.',
  compatibility: 'This meal still needs a check for your household.',
  changed: 'Something this dinner depends on has changed.',
}

export function issueText(state: AppStateV4, slot: Slot, issue: Issue, canEdit = true): string {
  if (!canEdit && issue in lookText) return lookText[issue]!
  const name = dinnerName(state, slot)
  const { minutes } = handsOnMinutes(state, slot)
  switch (issue) {
    case 'failed-leftovers': return 'The dinner before this didn’t leave enough. Choose another dinner.'
    case 'leftovers': return 'These leftovers are no longer available. Choose another dinner.'
    case 'inactive': return `${name} is no longer one of your active meals.`
    case 'compatibility': return `Check that ${name} is compatible with your household.`
    case 'recipe': return `This dinner’s recipe is no longer linked to ${name}.`
    case 'ingredient': return 'An ingredient for this dinner is marked unavailable.'
    case 'capacity': return effectiveCapacity(state, slot.date) === 'hands-off' ? 'This night is hands-off, so it needs leftovers or a slow-cooker recipe.'
      : minutes === undefined ? 'This is a quick night, and this dinner’s hands-on time isn’t known.' : `This is a quick night, and this dinner takes about ${Math.round(minutes)} minutes hands-on.`
    case 'changed': return 'Something this dinner depends on has changed. Check it, then keep it or change it.'
  }
}

/** The hard restrictions that apply now. Empty when none do. */
export const restrictionsText = (state: AppStateV4) => state.household.hardRestrictions.flatMap((restriction) => {
  const diner = state.household.diners.find((item) => item.id === restriction.dinerId)
  return diner && !diner.active ? [] : [`${restriction.label} (${diner?.name ?? 'everyone'})`]
}).join(', ')

export const howOftenNames = { '': 'Now and then', weekly: 'About once a week', treat: 'Once a month or less' } as const
