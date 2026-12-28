import { z } from 'zod'
import { appStateV4Schema, type AppStateV4 } from './schema'

export const recordKinds = ['settings', 'meal', 'recipe', 'plan', 'slot', 'shopping-item', 'shopping-trip', 'repair', 'outcome', 'leftover-lot'] as const
export type RecordKind = typeof recordKinds[number]
export type RecordChange = { kind: RecordKind; id: string; planId?: string; position?: number; value: unknown }

const maxChanges = 100
const maxRecordBytes = 32 * 1024
// The server allows 256 KiB for the whole request; leave room for its envelope.
const maxBatchBytes = 255 * 1024

export const recordKey = ({ kind, id }: { kind: string; id: string }) => `${kind}:${id}`
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

// Shared history outlives the browser-only document caps, as in api/records.ts.
const plan = appStateV4Schema.shape.plans.element
const shopping = plan.shape.shopping.unwrap()
const sharedStateSchema = appStateV4Schema.safeExtend({
  meals: z.array(appStateV4Schema.shape.meals.element),
  recipes: z.array(appStateV4Schema.shape.recipes.element),
  plans: z.array(plan.safeExtend({
    repairRevisions: z.array(plan.shape.repairRevisions.unwrap().element).optional(),
    shopping: shopping.safeExtend({ items: z.array(shopping.shape.items.element), trips: z.array(shopping.shape.trips.unwrap().element).optional() }).optional(),
  })),
  leftoverLots: z.array(appStateV4Schema.shape.leftoverLots.element),
  outcomes: z.array(appStateV4Schema.shape.outcomes.element),
})

export function validSharedState(state: AppStateV4): boolean {
  return sharedStateSchema.safeParse(state).success
}

export function toRecords(state: AppStateV4): Map<string, RecordChange> {
  const rows: RecordChange[] = [{ kind: 'settings', id: 'settings', value: state.household }]
  const add = (kind: RecordKind, values: Array<{ id?: string }>, planId?: string) => values.forEach((value, position) => rows.push({ kind, id: value.id ?? '', ...(planId !== undefined && { planId, position }), value }))
  add('meal', state.meals)
  add('recipe', state.recipes)
  for (const { slots, repairRevisions, shopping, ...header } of state.plans) {
    const { items, trips, ...evidence } = shopping ?? { items: [] }
    rows.push({ kind: 'plan', id: header.id, value: { ...header, ...(shopping && { shopping: evidence }) } })
    add('slot', slots, header.id)
    add('shopping-item', items, header.id)
    add('shopping-trip', trips ?? [], header.id)
    add('repair', repairRevisions ?? [], header.id)
  }
  add('leftover-lot', state.leftoverLots)
  add('outcome', state.outcomes)
  // JSON drops the undefined fields that the app uses to clear a value.
  return new Map(rows.map((row) => [recordKey(row), JSON.parse(JSON.stringify(row)) as RecordChange]))
}

/** Rebuilds the working state. Rows of one kind must be in server order. Throws if they do not form a valid household. */
export function fromRecords(rows: RecordChange[]): AppStateV4 {
  const values = (kind: RecordKind, planId?: string) => rows.filter((row) => row.kind === kind && row.planId === planId)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((row) => row.value)
  const plans = values('plan').map((value) => {
    const header = value as { id: string; shopping?: object }
    const repairRevisions = values('repair', header.id)
    const trips = values('shopping-trip', header.id)
    return {
      ...header, slots: values('slot', header.id),
      ...(repairRevisions.length && { repairRevisions }),
      ...(header.shopping && { shopping: { ...header.shopping, items: values('shopping-item', header.id), ...(trips.length && { trips }) } }),
    }
  })
  return sharedStateSchema.parse({
    schemaVersion: 4,
    household: values('settings')[0] ?? { diners: [], hardRestrictions: [], scheduleExceptions: [] },
    meals: values('meal'), recipes: values('recipe'), plans, leftoverLots: values('leftover-lot'), outcomes: values('outcome'),
  }) as AppStateV4
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

const emptySettings = { diners: [], hardRestrictions: [], scheduleExceptions: [] }

export function changedRecords(before: Map<string, RecordChange>, after: Map<string, RecordChange>): RecordChange[] {
  return [...after].filter(([key, row]) => !sameValue(before.get(key)?.value ?? (row.kind === 'settings' ? emptySettings : undefined), row.value))
    .map(([key, row]) => { const prior = before.get(key); return prior?.planId === undefined ? row : { ...row, planId: prior.planId, position: prior.position } })
}

/** Clearing a compatibility check is always safe on its own, so these may be saved ahead of the rest. */
function clearsSafetyReview(before: Map<string, RecordChange>, row: RecordChange): boolean {
  const prior = before.get(recordKey(row))
  return row.kind === 'meal' && Boolean(prior) && (row.value as { safetyReview?: string }).safetyReview === 'unknown'
    && sameValue({ ...(prior!.value as object), safetyReview: 'unknown' }, row.value)
}

/** List items mean nothing more than what they say, so a long list may be saved ahead of the trip that refers to it. */
export function startsShoppingList(before: Map<string, RecordChange>, row: RecordChange): boolean {
  const prior = before.get(recordKey(row))?.value as { shopping?: unknown } | undefined
  return row.kind === 'shopping-item' || (row.kind === 'plan' && Boolean(prior) && !prior!.shopping
    && sameValue({ ...prior, shopping: undefined }, { ...(row.value as object), shopping: undefined }))
}

const mayGoFirst = (before: Map<string, RecordChange>, row: RecordChange) => clearsSafetyReview(before, row) || startsShoppingList(before, row)

const fits = (changes: RecordChange[]) => changes.length <= maxChanges && bytes(changes) <= maxBatchBytes
export const recordFits = (value: unknown) => bytes(value) <= maxRecordBytes

/**
 * What a long import adds, and answers to compatibility checks: each meal with the recipes that come with it.
 * No other record needs them yet and every group is whole, so the groups may be saved one after another.
 */
function libraryGroups(before: Map<string, RecordChange>, changes: RecordChange[]): RecordChange[][] {
  type MealValue = { id: string; recipeIds?: string[]; safetyReview?: string; adaptations?: unknown; recoveryMealIds?: unknown }
  const added = (row: RecordChange) => row.kind === 'recipe' && !before.has(recordKey(row))
  const byMeal = new Map<string | undefined, RecordChange[]>()
  for (const row of changes.filter(added)) { const { mealId } = row.value as { mealId?: string }; byMeal.set(mealId, [...byMeal.get(mealId) ?? [], row]) }
  // An answer given beside a changed restriction, swap or recipe was about that change, so it must not be saved without it.
  type Settings = { diners: { id: string; active: boolean }[]; hardRestrictions: unknown[]; swaps?: unknown[] }
  const askedAbout = ({ diners, hardRestrictions, swaps = [] }: Settings) => ({ hardRestrictions, swaps, away: diners.filter((diner) => !diner.active).map((diner) => diner.id) })
  const settings = changes.find((row) => row.kind === 'settings')
  const sameQuestion = !settings || sameValue(askedAbout((before.get(recordKey(settings))?.value ?? emptySettings) as Settings), askedAbout(settings.value as Settings))
  const edited = changes.filter((row) => row.kind === 'recipe' && !added(row))
  const recipeOf = new Set(edited.flatMap((row) => [row.value, before.get(recordKey(row))?.value].map((value) => (value as { mealId?: string }).mealId)))
  const editedIds = new Set(edited.map((row) => row.id))
  const settled = (meal: MealValue) => sameQuestion && !recipeOf.has(meal.id) && !meal.recipeIds?.some((id) => editedIds.has(id))
  const others = (meal: MealValue) => ({ ...meal, recipeIds: undefined, safetyReview: undefined })
  return [...(byMeal.get(undefined) ?? []).map((row) => [row]), ...changes.filter((row) => row.kind === 'meal').flatMap((row) => {
    const meal = row.value as MealValue
    const prior = before.get(recordKey(row))?.value as MealValue | undefined
    const recipes = byMeal.get(meal.id) ?? []
    const known = new Set([...prior?.recipeIds ?? [], ...recipes.map((recipe) => recipe.id)])
    const onlyAdds = (prior ? sameValue(others(prior), others(meal)) : !meal.adaptations && !meal.recoveryMealIds)
      && (prior?.recipeIds ?? []).every((id) => meal.recipeIds?.includes(id)) && (meal.recipeIds ?? []).every((id) => known.has(id))
    return onlyAdds && (settled(meal) || meal.safetyReview !== 'approved') ? [[row, ...recipes]] : []
  })]
}

/** As many whole groups as one write can hold. */
function pack(groups: RecordChange[][]): RecordChange[] {
  const batch: RecordChange[] = []
  let size = 2
  for (const group of groups) {
    size += group.reduce((total, row) => total + bytes(row) + 1, 0)
    if (batch.length + group.length > maxChanges || size > maxBatchBytes) break
    batch.push(...group)
  }
  return batch
}

/**
 * The next write. A changeset is atomic, except that what one write cannot hold goes first when it is safe
 * alone: additions to the library, then cleared compatibility checks, so a new restriction is never saved beside
 * an old approval, and list items.
 */
export function nextBatch(before: Map<string, RecordChange>, changes: RecordChange[]): RecordChange[] {
  if (fits(changes)) return changes
  for (const groups of [libraryGroups(before, changes), changes.filter((row) => mayGoFirst(before, row)).map((row) => [row])]) {
    const batch = pack(groups)
    if (batch.length) return batch
  }
  return changes
}

export function canSave(before: Map<string, RecordChange>, changes: RecordChange[]): boolean {
  if (!changes.every((row) => recordFits(row.value))) return false
  if (fits(changes)) return true
  const groups = libraryGroups(before, changes)
  const grouped = new Set(groups.flat())
  return groups.every(fits) && fits(changes.filter((row) => !grouped.has(row) && !mayGoFirst(before, row)))
}
