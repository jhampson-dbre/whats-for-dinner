import { recordFits } from '../state/records'
import type { AppStateV4 } from '../state/schema'
import { wordsOf } from './foods'
import { normalizedIngredientLine } from './grocery'
import { readIngredient, withoutAmount, type Amount } from './ingredientName'
import { restrictionDoubts, restrictionMarks } from './restrictionSort'
import { statusOf, type RowStatus, type ShoppingLine, type ShoppingRow } from './shoppingList'
import { restrictionLabels, shownGrocery, swapChecked } from './swaps'

type Plan = AppStateV4['plans'][number]
/** An item called `name` is listed as `as`. With the same text in both, it is listed on its own. */
export type GroceryName = NonNullable<AppStateV4['household']['groceryNames']>[number]

/**
 * One thing to buy, for every row of the list that asks for it. Only what is shown is put together. The rows, and what
 * is saved for them, stay as they are, so a better match reaches every week that was ever planned.
 */
export type GroceryGroup = {
  id: string
  title: string
  amount: string
  /** The whole item in one text. A row that is alone keeps the recipe's words, or those of its swap. */
  label: string
  /** What the recipes say, where the household uses something else. */
  was: string[]
  /** What the rows are listed as, for a name the household gives it. */
  product: string
  rows: ShoppingRow[]
  /** The rows without those that only repeat another, as when one recipe has a line twice. */
  own: ShoppingRow[]
  lines: Array<ShoppingLine & { row: ShoppingRow }>
  status: RowStatus
  /** All that was bought of it, or some of it, is marked as spoiling soon. */
  perishable: boolean
  partlyPerishable: boolean
  /** Every row has something marked unavailable. */
  marked: boolean
  avoid: string[]
  swapped: boolean
  /** All in it that matters to the household's restrictions. */
  marks: string
  /** What the rows call it, each with a row that does. Empty for a swap, which is changed in Our swaps. */
  names: Array<{ name: string; product: string; example: string }>
}

const namesOf = (state: AppStateV4): GroceryName[] => state.household.groceryNames ?? []
const entryFor = (names: GroceryName[], name: string, product: string) => names.find((entry) => entry.name === name) ?? names.find((entry) => entry.name === product)

const plurals: Record<string, string> = { box: 'boxes', bunch: 'bunches', pinch: 'pinches', dash: 'dashes', inch: 'inches' }
const short = new Set(['tbsp', 'tsp', 'oz', 'fl oz', 'lb', 'g', 'kg', 'ml', 'l', 'dozen'])
function unitText(unit: string, value: number): string {
  const [name, size] = unit.split(/ (?=\()/)
  return `${value > 1 && name && !short.has(name) ? plurals[name] ?? `${name}s` : name}${size ? ` ${size}` : ''}`
}
const parts = [[1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8']] as const
/** Cups are measured in fractions. More than one of something is easier to read as 1.5. */
function numberText(value: number): string {
  const whole = Math.floor(value + 0.004)
  const part = parts.find(([size]) => Math.abs(value - whole - size) < 0.004)
  if (!part || whole && Number.isInteger(part[0] * 4)) return String(Number(value.toFixed(2)))
  return whole ? `${whole} ${part[1]}` : part[1]
}

/** Amounts of one thing, one for each row. Only the same unit is added up, and nothing is converted but ounces to pounds. */
export function amountText(rows: Amount[][]): string {
  const all = rows.flat()
  const pounds = all.some(({ unit }) => unit === 'lb')
  const totals = new Map<string, { from: number; to: number }>()
  for (const { from, to = from, unit, liquid } of all) {
    const [key, size] = pounds && unit === 'oz' && !liquid ? ['lb', 16] : [unit, 1]
    const total = totals.get(key) ?? { from: 0, to: 0 }
    totals.set(key, { from: total.from + from / size, to: total.to + to / size })
  }
  const text = [...totals].map(([unit, { from, to }]) => `${numberText(from)}${numberText(to) === numberText(from) ? '' : ` to ${numberText(to)}`}${unit && ` ${unitText(unit, to).trim()}`}`).join(' + ')
  return text && rows.some((amounts) => !amounts.length || amounts.some((amount) => amount.more)) ? `${text}, plus some more` : text
}

/** A name as people write it. Names are kept as plain words, so that they can be compared. */
export const nameText = (name: string) => name.replace(/\b(?:non(?= \w)|all(?= purpose)|bone(?= in)|\w+(?= free\b)) /g, (word) => `${word.trim()}-`)
/** What the household said about a name. */
export const nameSentence = ({ name, as }: Omit<GroceryName, 'id'>) => as === name ? `${nameText(name)} is listed on its own` : `${nameText(name)} is listed as ${nameText(as)}`
const titled = (name: string) => { const text = nameText(name); return text.charAt(0).toUpperCase() + text.slice(1) }

/**
 * Whether a saved match is followed, for a line with these marks. Never where the two are known to differ in something
 * that matters to a restriction, and where that cannot be told, only while a person has checked them against every
 * restriction there is. To list something on its own needs nothing.
 */
function followed(state: AppStateV4): (entry: GroceryName, marks?: string) => boolean {
  const labels = restrictionLabels(state)
  const [marksOf, doubtful] = [restrictionMarks(labels), restrictionDoubts(labels)]
  return (entry, marks = marksOf(entry.name)) => entry.as === entry.name || marksOf(entry.as) === marks && (swapChecked(state, entry) || !doubtful(entry.name, entry.as))
}
/** The saved names that a restriction sets aside for now. */
export const unusedNames = (state: AppStateV4): GroceryName[] => { const follows = followed(state); return namesOf(state).filter((entry) => !follows(entry)) }

/** The rows of a week's list, with those that ask for one thing together, in the order of the list. */
export function groceryGroups(state: AppStateV4, plan: Plan, rows: ShoppingRow[]): GroceryGroup[] {
  const names = namesOf(state)
  const marksOf = restrictionMarks(restrictionLabels(state))
  const follows = followed(state)
  const read = rows.map((row) => {
    const shown = shownGrocery(state, plan.slots.filter((slot) => row.lines.some((line) => line.slotId === slot.id)), row.label)
    const { name, product: called } = readIngredient(shown.said)
    const { amounts } = readIngredient(row.label)
    const marks = marksOf(row.label)
    const avoid = [...shown.avoid].sort()
    const swapped = Boolean(shown.own) || shown.used.length > 0
    // A recipe's own version is exactly what it says, so it is only the same as another in the same words.
    if (shown.own) { const product = withoutAmount(shown.text) || shown.text; return { row, shown, key: JSON.stringify(['own', product.toLowerCase(), avoid]), title: titled(product), product, amounts, marks, avoid, swapped } }
    // A line that names more than what is swapped is its own thing to buy.
    if (swapped && (shown.used.length > 1 || !readIngredient(shown.rest).unnamed)) return { row, shown, key: row.id, title: shown.text, product: called, amounts: [], marks, avoid, swapped }
    const entry = swapped ? undefined : entryFor(names, name, called)
    const product = swapped ? shown.used[0].use : entry && follows(entry, marks) ? entry.as : called
    return { row, shown, key: JSON.stringify([swapped ? product.trim().toLowerCase().replace(/\s+/g, ' ') : wordsOf(product).join(' ') || product, avoid, marks, swapped]), title: titled(product), product, amounts, marks, avoid, swapped, ...(!swapped && { called: { name, product: called, example: shown.text } }) }
  })
  return [...new Set(read.map(({ key }) => key))].map((key): GroceryGroup => {
    const items = read.filter((item) => item.key === key)
    const [{ row: first, shown, title, product, avoid, swapped, marks }] = items
    const amount = amountText(items.map(({ amounts }) => amounts))
    const own = items.map(({ row }) => row).filter((row, index, all) => !all.slice(0, index).some((other) => normalizedIngredientLine(other.label) === normalizedIngredientLine(row.label) && row.lines.every((line) => other.lines.some(({ slotId }) => slotId === line.slotId))))
    const bought = own.filter((row) => row.lines.some((line) => line.checked))
    const lines = own.flatMap((row) => row.lines.map((line) => ({ ...line, row })))
    return {
      id: first.id, title, product, avoid, swapped, marks, own, lines, amount, rows: items.map(({ row }) => row),
      label: items.length > 1 ? [title, amount].filter(Boolean).join(', ') : shown.text, was: [...new Set(items.flatMap((item) => item.shown.was ?? []))],
      status: statusOf(lines), perishable: bought.length > 0 && bought.every((row) => row.perishable), partlyPerishable: bought.some((row) => row.perishable), marked: own.every((row) => row.marked),
      names: items.flatMap(({ called }) => called ?? []).filter((called, index, all) => all.findIndex((other) => other.name === called.name) === index),
    }
  })
}

/** A name that two entries list in different ways, or that something is listed as while it is itself listed as another. */
export const namesClash = (names: GroceryName[]): GroceryName | undefined => names.find((entry) => names.some((other) => other !== entry && (other.name === entry.name || other.as === entry.name && entry.as !== entry.name)))

/** Absent when there are none. */
function withNames(state: AppStateV4, names: GroceryName[]): AppStateV4 {
  const household = { ...state.household, groceryNames: names }
  if (!names.length) delete (household as { groceryNames?: GroceryName[] }).groceryNames
  return { ...state, household }
}

/** What is listed as `product` once it is listed as something else. */
const moved = (state: AppStateV4, product: string) => [...new Set([product, ...namesOf(state).filter((entry) => entry.as === product).map((entry) => entry.name)])]
/** The names that would be listed as `into`, where this cannot tell whether they differ for a restriction. */
export const combineDoubts = (state: AppStateV4, from: Pick<GroceryGroup, 'product'>, into: Pick<GroceryGroup, 'product'>): string[] => {
  const doubtful = restrictionDoubts(restrictionLabels(state))
  return moved(state, from.product).filter((name) => doubtful(name, into.product))
}

/** Lists one item as another from now on, with all that was listed as it before. `checkedFor` is what a person checked all `combineDoubts` against. */
export function combineItems(state: AppStateV4, from: Pick<GroceryGroup, 'product'>, into: Pick<GroceryGroup, 'product'>, newId: string, checkedFor: string[] = []): AppStateV4 {
  const [all, doubts] = [moved(state, from.product), combineDoubts(state, from, into)]
  // A check that was about another pair says nothing about this one.
  const listed = (id: string, name: string): GroceryName => ({ id, name, as: into.product, ...(checkedFor.length && doubts.includes(name) && { checkedFor }) })
  const names = namesOf(state).map((entry) => all.includes(entry.name) ? listed(entry.id, entry.name) : entry)
  return withNames(state, names.some((entry) => entry.name === from.product) ? names : [...names, listed(newId, from.product)])
}

/** Makes one name its own item. `product` is what it is listed as when nobody says otherwise. */
export function listSeparately(state: AppStateV4, name: string, product: string, newId: string): AppStateV4 {
  const names = namesOf(state)
  const others = names.filter((entry) => entry.name !== name)
  const listed = (entries: GroceryName[]) => entryFor(entries, name, product)?.as ?? product
  return withNames(state, others.length < names.length && listed(others) !== listed(names) ? others : [...others, { id: names.find((entry) => entry.name === name)?.id ?? newId, name, as: name }])
}

export const removeGroceryName = (state: AppStateV4, id: string) => withNames(state, namesOf(state).filter((entry) => entry.id !== id))

/** Whether these names can be saved, or what stops it. */
export function namesProblem({ household }: AppStateV4): string | undefined {
  const names = household.groceryNames ?? []
  if (names.some((entry) => entry.name.length > 160 || entry.as.length > 160)) return 'That name is too long to remember.'
  if (names.length > 200) return 'You already have the most names there can be. Remove one in Household first.'
  return recordFits(household) ? undefined : 'There is no room to remember more. Remove a name you don’t need in Household first.'
}

export function combineProblem(state: AppStateV4, from: GroceryGroup, into: GroceryGroup): string | undefined {
  if (from.id === into.id) return 'Choose two different items.'
  if ([from, into].some((group) => group.swapped || group.avoid.length)) return 'One of these is something you swap, with its own product to buy. Change it in Our swaps in Household instead.'
  const labels = restrictionLabels(state)
  const differ = (about: string[]) => { const marksOf = restrictionMarks(about); return new Set([from.rows[0].label, into.rows[0].label, into.product].map(marksOf)).size > 1 }
  if (differ(labels)) {
    const which = labels.filter((label) => differ([label]))
    return `These may differ in a way that matters for ${which.length ? new Intl.ListFormat('en').format(which) : 'one of your hard restrictions'}. They stay separate.`
  }
  return namesProblem(combineItems(state, from, into, crypto.randomUUID()))
}
