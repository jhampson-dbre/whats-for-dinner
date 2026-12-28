type Change = { kind: string; id: string; planId?: string; value: unknown }
type Values = Record<string, unknown>

const object = (value: unknown): Values => value && typeof value === 'object' ? value as Values : {}

/**
 * Whether these changes only check or uncheck shopping items, which is all that someone who joined with a tablet code
 * may save. `before` gives a saved record's value. The records API separately keeps the rest of a saved item, and of a
 * confirmed plan, as it was. An unavailable mark also limits which dinners can be chosen, so it can be neither set nor cleared.
 */
export function onlyChecksShopping(changes: Change[], before: (key: string) => unknown): boolean {
  return changes.every(({ kind, id, planId, value }) => {
    const prior = before(`${kind}:${id}`)
    const [was, next] = [object(prior), object(value)]
    if (kind === 'shopping-item') return next.availability !== 'unavailable' && was.availability !== 'unavailable'
      && (prior ? next.perishable === was.perishable : next.perishable === false || next.availability === 'skipped')
    // The first check on a week starts its list.
    if (kind === 'plan') {
      const list = object(next.shopping)
      return was.confirmed === true && !was.shopping && Boolean(next.shopping) && list.confirmedAt === undefined
        && list.partial === false && Array.isArray(list.skippedIncompleteMealIds) && !list.skippedIncompleteMealIds.length
    }
    // A list confirmed before trips existed is copied to a trip by its first change. That is not a new confirmation.
    if (kind === 'shopping-trip') {
      const { confirmedAt } = object(object(before(`plan:${planId}`)).shopping)
      return !prior && confirmedAt !== undefined && next.confirmedAt === confirmedAt
    }
    return false
  })
}
