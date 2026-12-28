import type { Replacement } from './failedLeftovers'
import { replanRemainingWeek, type ReplanState } from './weeklyPlan'

type Slot = { id: string; date: string; mealId?: string; recipeId?: string; dinnerReadyAt?: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }
type Plan = { id: string; confirmed?: boolean; slots: Slot[] }
/** `others` says what each dinner that relied on this one's leftovers becomes, by slot id. Without it, a dinner that fits is picked for each. */
export type RepairChoice = { slotId: string; kind: 'simpler' | 'swap' | 'leftovers' | 'recovery' | 'takeout' | 'replan'; swapSlotId?: string; leftoverLotId?: string; adaptationId?: string; mealId?: string; recipeId?: string; reason?: string; takeoutContext?: 'planned' | 'unforeseeable-disruption' | 'predictable-planning-or-acceptance-failure'; others?: Record<string, Replacement> }
/** What the repair history records about one changed dinner. */
export type RevisionDraft = { planId: string; slotId: string; kind: Exclude<RepairChoice['kind'], 'replan'> } & Pick<RepairChoice, 'leftoverLotId' | 'adaptationId' | 'reason' | 'takeoutContext'>
export type RepairPreview = { plan: Plan; plans: Plan[]; changedSlotIds: string[]; choice: RepairChoice; leftoverLots: ReplanState['leftoverLots']; revisionDrafts: RevisionDraft[]; releasedLotIds: string[]; consumedLotIds: string[]; perishableRisks: Array<{ itemId?: string; sourceSlotId?: string; sourceLine: string }> }

function repairCore(state: ReplanState, plan: Plan, choice: RepairChoice, clearDependents: boolean) {
  const slot = plan.slots.find((item) => item.id === choice.slotId)
  if (!slot) throw new Error('Unknown plan slot.')
  const action = choice.kind === 'simpler' ? { kind: 'simpler' as const, recipeId: choice.recipeId ?? '', adaptationId: choice.adaptationId ?? '' }
    : choice.kind === 'swap' ? { kind: 'swap' as const, otherDate: plan.slots.find((item) => item.id === choice.swapSlotId)?.date ?? '' }
      : choice.kind === 'leftovers' ? { kind: 'leftovers' as const, leftoverLotId: choice.leftoverLotId ?? '' }
        : choice.kind === 'recovery' ? { kind: 'recovery' as const, mealId: choice.mealId ?? '' }
          : choice.kind === 'takeout' ? { kind: 'takeout' as const, takeoutContext: choice.takeoutContext ?? 'planned' }
            : { kind: 'replan' as const }
  const result = replanRemainingWeek(state, { kind: 'repair', planId: plan.id, targetDate: slot.date, action, clearDependents })
  if (result.kind !== 'repair') throw new Error(result.nextStep)
  return result
}

const withPlans = (state: ReplanState, result: Pick<RepairPreview, 'plans' | 'leftoverLots'>): ReplanState => ({ ...state, leftoverLots: result.leftoverLots, plans: state.plans.map((plan) => result.plans.find((item) => item.id === plan.id) as typeof plan | undefined ?? plan) })

/** The change on its own, with the dinners that relied on its leftovers left empty and listed. Throws when the change cannot be made. */
export function clearDependents(state: ReplanState, plan: Plan, choice: RepairChoice) {
  const result = repairCore(state, plan, choice, true)
  return { ...result, dependents: result.revisionDrafts.filter((draft) => draft.kind === 'replan' && draft.slotId !== choice.slotId).map(({ planId, slotId }) => ({ planId, slotId })) }
}

export const replacementChoice = (slotId: string, replacement: Replacement): RepairChoice => replacement.kind === 'meal' ? { slotId, kind: 'recovery', mealId: replacement.mealId } : { slotId, ...replacement }

export function previewRepair(state: ReplanState, plan: Plan, choice: RepairChoice): RepairPreview {
  const { leftoverLotId, adaptationId, reason, takeoutContext } = choice
  const own = { ...(leftoverLotId && { leftoverLotId }), ...(adaptationId && { adaptationId }), ...(reason && { reason }), ...(choice.kind === 'takeout' && takeoutContext && { takeoutContext }) }
  const describe = (drafts: ReturnType<typeof repairCore>['revisionDrafts']): RevisionDraft[] => drafts.map(({ planId, slotId, kind }) => {
    if (kind !== 'replan') return { planId, slotId, kind, ...own }
    const other = slotId !== choice.slotId ? choice.others?.[slotId] : undefined
    if (!other || other.kind === 'meal') return { planId, slotId, kind: 'recovery', reason: 'replan' }
    return { planId, slotId, ...other }
  })
  const finish = (result: ReturnType<typeof repairCore>): RepairPreview => ({ plan: result.plan, plans: result.plans, changedSlotIds: result.changedSlotIds, choice, leftoverLots: result.leftoverLots, revisionDrafts: describe(result.revisionDrafts), releasedLotIds: result.releasedLotIds, consumedLotIds: result.consumedLotIds, perishableRisks: result.perishableRisks })
  if (!choice.others) return finish(repairCore(state, plan, choice, false))

  const cleared = clearDependents(state, plan, choice)
  let result: ReturnType<typeof repairCore> = cleared
  for (const { planId, slotId } of cleared.dependents) {
    const other = choice.others[slotId]
    if (!other) throw new Error('Choose a new dinner for each night that relied on these leftovers.')
    if (other.kind === 'takeout') continue
    const current = withPlans(state, result)
    const step = repairCore(current, current.plans.find((item) => item.id === planId)!, replacementChoice(slotId, other), false)
    const plans = result.plans.map((item) => step.plans.find((changed) => changed.id === item.id) ?? item)
    result = { ...result, plan: plans[0], plans, leftoverLots: step.leftoverLots, consumedLotIds: [...result.consumedLotIds, ...step.consumedLotIds] }
  }
  return finish(result)
}

export function adaptSharedMeal(input: { dinerId?: string; issue?: string; name: string; solvesIssue: boolean; coordinatedCooking: boolean; secondEntree: boolean; unplannedProtein: boolean; separateTimeline: boolean; extraEffort: boolean }): { valid: boolean; reason?: string } {
  if (!input.dinerId || !input.issue) return { valid: false, reason: 'Choose a diner and issue first.' }
  if (!input.solvesIssue) return { valid: false, reason: 'The adaptation does not solve the recorded issue.' }
  if (!input.coordinatedCooking || input.secondEntree || input.separateTimeline) return { valid: false, reason: 'An adaptation keeps one coordinated cooking session.' }
  if (input.unplannedProtein) return { valid: false, reason: 'An adaptation cannot require an unplanned non-staple protein.' }
  if (input.extraEffort) return { valid: false, reason: 'Choose a simpler shared-meal adjustment.' }
  return { valid: true }
}
