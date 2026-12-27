import type { AppStateV4 } from '../state/schema'

type Plan = AppStateV4['plans'][number]
const only = (plans: Plan[]) => plans.length === 1 ? plans[0] : undefined

/** The week to open when nobody has chosen one, or undefined when it is not clear which. */
export function currentWeek(plans: Plan[], today: string): Plan | undefined {
  return only(plans.filter((plan) => plan.slots.some((slot) => slot.date === today)))
    ?? only(plans.filter((plan) => plan.slots.some((slot) => !slot.dinnerReadyAt)))
    ?? only(plans)
}
