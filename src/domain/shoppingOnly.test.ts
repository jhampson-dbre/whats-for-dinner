import { describe, expect, it } from 'vitest'
import { onlyChecksShopping } from './shoppingOnly'

const item = (value: object) => ({ kind: 'shopping-item', id: 'milk', planId: 'week', value: { id: 'milk', perishable: false, ...value } })
const week = (shopping?: object, confirmed = true) => ({ kind: 'plan', id: 'week', value: { id: 'week', confirmed, ...(shopping && { shopping }) } })
const trip = (confirmedAt: string) => ({ kind: 'shopping-trip', id: 'trip', planId: 'week', value: { id: 'trip', confirmedAt } })
const allowed = (change: { kind: string; id: string; value: unknown }, ...saved: Array<{ kind: string; id: string; value: unknown }>) =>
  onlyChecksShopping([change], (key) => saved.find((row) => `${row.kind}:${row.id}` === key)?.value)
const list = { partial: false, skippedIncompleteMealIds: [] }

describe('what a tablet code may save', () => {
  it('allows checking and unchecking items', () => {
    expect(allowed(item({ availability: 'available' }))).toBe(true)
    expect(allowed(item({ availability: 'available' }), item({ availability: 'skipped' }))).toBe(true)
    expect(allowed(item({ availability: 'skipped' }), item({ availability: 'available' }))).toBe(true)
    // Unchecking food that another date's purchase had covered records that this dinner's is not bought.
    expect(allowed(item({ availability: 'skipped', perishable: true }))).toBe(true)
  })

  it('refuses unavailable marks and spoils-soon marks', () => {
    expect(allowed(item({ availability: 'unavailable' }))).toBe(false)
    expect(allowed(item({ availability: 'unavailable' }), item({ availability: 'skipped' }))).toBe(false)
    expect(allowed(item({ availability: 'available' }), item({ availability: 'unavailable' }))).toBe(false)
    expect(allowed(item({ availability: 'available', perishable: true }), item({ availability: 'available' }))).toBe(false)
    expect(allowed(item({ availability: 'available', perishable: true }))).toBe(false)
  })

  it('allows starting a confirmed week’s list, and nothing else about a plan', () => {
    expect(allowed(week(list), week())).toBe(true)
    expect(allowed(week(list))).toBe(false)
    expect(allowed(week(list), week(undefined, false))).toBe(false)
    expect(allowed(week(), week())).toBe(false)
    expect(allowed(week(list), week(list))).toBe(false)
    expect(allowed(week({ ...list, confirmedAt: '2026-01-01T00:00:00Z' }), week())).toBe(false)
  })

  it('copies an older confirmation, but does not make one', () => {
    const older = week({ ...list, confirmedAt: '2026-01-01T00:00:00Z' })
    expect(allowed(trip('2026-01-01T00:00:00Z'), older)).toBe(true)
    expect(allowed(trip('2026-01-02T00:00:00Z'), older)).toBe(false)
    expect(allowed(trip('2026-01-02T00:00:00Z'), week(list))).toBe(false)
  })

  it('refuses every other kind of record', () => {
    for (const kind of ['settings', 'meal', 'recipe', 'slot', 'repair', 'outcome', 'leftover-lot']) expect(allowed({ kind, id: 'x', value: {} })).toBe(false)
  })
})
