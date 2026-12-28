import type { Replacement } from '../domain/failedLeftovers'

export type TakeoutContext = Extract<Replacement, { kind: 'takeout' }>['takeoutContext']

/** Reads a menu's value back into a replacement. */
export function parseReplacement(picked: string, takeoutContext?: TakeoutContext): Replacement | undefined {
  const [kind, id] = [picked.slice(0, picked.indexOf(':')), picked.slice(picked.indexOf(':') + 1)]
  return picked === 'takeout' ? { kind: 'takeout', ...(takeoutContext && { takeoutContext }) }
    : kind === 'meal' ? { kind: 'meal', mealId: id }
      : kind === 'leftovers' ? { kind: 'leftovers', leftoverLotId: id } : undefined
}

export const valueOf = (replacement?: Replacement) => !replacement ? '' : replacement.kind === 'meal' ? `meal:${replacement.mealId}` : replacement.kind === 'leftovers' ? `leftovers:${replacement.leftoverLotId}` : 'takeout'
