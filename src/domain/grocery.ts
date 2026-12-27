type Meal = { id: string; name: string }
type Recipe = { id: string; mealId?: string; ingredients?: string[]; leftoverQuantityMultiplier?: 1.5 | 2 }
type Slot = { id: string; date: string; mealId?: string; recipeId?: string; cookingStartedAt?: string; dinnerReadyAt?: string; leftoverFromSlotId?: string; leftoverLotIds?: string[] }
type Plan = { id: string; confirmed?: boolean; slots: Slot[]; repairRevisions?: Array<{ createdAt: string; reason?: string }> }
type GroceryState = { meals: Meal[]; recipes: Recipe[]; plans: Plan[] }

export type GroceryItem = { id: string; label: string; sourceLines: string[]; sourceSlotIds: string[]; mealIds: string[]; manualQuantityAdjustment?: true }
export type GroceryList = { items: GroceryItem[]; incompleteMeals: { mealId: string; mealName: string }[]; complete: boolean }

const unitAliases: Record<string, string> = { cup: 'cup', cups: 'cup', tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb' }

function parsed(line: string): { quantity: number; unit: string; ingredient: string } | undefined {
  const match = line.trim().match(/^(\d+(?:\.\d+)?)\s+([a-zA-Z]+)\s+(.+)$/)
  if (!match) return undefined
  const unit = unitAliases[match[2].toLowerCase()]
  const ingredient = match[3].trim().toLowerCase().replace(/\s+/g, ' ')
  return unit && ingredient ? { quantity: Number(match[1]), unit, ingredient } : undefined
}

export function normalizedIngredientLine(line: string): string {
  const value = parsed(line)
  return value ? `${value.unit}:${value.ingredient}` : `raw:${line.trim().toLowerCase().replace(/\s+/g, ' ')}`
}

export function recipeUsesUnavailableIngredient(recipe: { ingredients?: string[] } | undefined, items: Array<{ availability: string; sourceLines: string[] }>): boolean {
  const unavailable = new Set(items.filter((item) => item.availability === 'unavailable').flatMap((item) => item.sourceLines.map(normalizedIngredientLine)))
  return recipe?.ingredients?.some((line) => unavailable.has(normalizedIngredientLine(line))) ?? false
}

function plural(unit: string, quantity: number): string {
  return quantity === 1 || ['tbsp', 'tsp', 'oz'].includes(unit) ? unit : `${unit}s`
}

/** One label for amounts of the same ingredient. Amounts that cannot be read are not added. */
export function combinedLabel(labels: string[]): string {
  const values = labels.map(parsed)
  const [first] = values
  if (labels.length === 1 || !first || values.some((value) => !value)) return labels[0]
  const quantity = Number(values.reduce((total, value) => total + value!.quantity, 0).toFixed(10))
  return `${quantity} ${plural(first.unit, quantity)} ${first.ingredient}`
}

/** Whether one amount is more than another. Amounts that cannot be read are not compared. */
export function exceeds(label: string, other: string): boolean {
  const [value, limit] = [parsed(label), parsed(other)]
  return Boolean(value && limit && value.quantity > limit.quantity)
}

/** The line at a larger batch size, or undefined when its amount cannot be read. */
export function scaledIngredientLine(line: string, multiplier: number): string | undefined {
  const value = parsed(line)
  if (!value) return undefined
  const quantity = Number((value.quantity * multiplier).toFixed(10))
  return `${quantity} ${plural(value.unit, quantity)} ${value.ingredient}`
}

/** Kept in repair history so a dinner cooked before the choice is not taken for one cooked at the new amount. */
export const batchReason = (recipeId: string, amount: 1 | 1.5 | 2) => `Next batch of ${recipeId}: ${amount}x`

/** The batch size a dinner was cooked at, or will be if nobody has started it. */
export function batchMultiplier(plans: Plan[], recipe: Recipe, slot: Slot): number {
  const current = recipe.leftoverQuantityMultiplier ?? 1
  if (!slot.cookingStartedAt && !slot.dinnerReadyAt) return current
  // A dinner recorded without timing may be recorded days late, so it counts as cooked by the end of its own day.
  const cookedAt = slot.cookingStartedAt ? Date.parse(slot.cookingStartedAt) : Math.min(Date.parse(slot.dinnerReadyAt!), new Date(`${slot.date}T23:59:59`).getTime())
  const choices = plans.flatMap((plan) => plan.repairRevisions ?? []).flatMap((revision) => {
    const amount = ([1, 1.5, 2] as const).find((value) => revision.reason === batchReason(recipe.id, value))
    return amount ? [{ amount, at: Date.parse(revision.createdAt) }] : []
  }).sort((a, b) => a.at - b.at)
  return choices.some((choice) => choice.at > cookedAt) ? choices.filter((choice) => choice.at <= cookedAt).at(-1)?.amount ?? 1 : current
}

export function buildGroceryList(state: GroceryState, planId: string): GroceryList {
  const plan = state.plans.find((item) => item.id === planId && item.confirmed)
  if (!plan) return { items: [], incompleteMeals: [], complete: true }
  const items: GroceryItem[] = []
  const merged = new Map<string, { quantity: number; item: GroceryItem }>()
  const incompleteMeals: GroceryList['incompleteMeals'] = []
  for (const slot of plan.slots) {
    if (slot.leftoverFromSlotId || slot.leftoverLotIds?.length) continue
    const meal = state.meals.find((item) => item.id === slot.mealId)
    if (!meal) continue
    const recipe = state.recipes.find((item) => item.id === slot.recipeId) ?? state.recipes.find((item) => item.mealId === meal.id)
    if (!recipe?.ingredients?.length) { incompleteMeals.push({ mealId: meal.id, mealName: meal.name }); continue }
    const multiplier = batchMultiplier(state.plans, recipe, slot)
    for (const [lineIndex, sourceLine] of recipe.ingredients.entries()) {
      const value = parsed(sourceLine)
      if (!value) { items.push({ id: `${slot.id}:${lineIndex}`, label: sourceLine, sourceLines: [sourceLine], sourceSlotIds: [slot.id], mealIds: [meal.id], ...(multiplier !== 1 && { manualQuantityAdjustment: true as const }) }); continue }
      const quantity = Number((value.quantity * multiplier).toFixed(10))
      const key = `${value.unit}:${value.ingredient}`
      const existing = merged.get(key)
      if (existing) { existing.quantity = Number((existing.quantity + quantity).toFixed(10)); existing.item.sourceLines.push(sourceLine); existing.item.sourceSlotIds.push(slot.id); if (!existing.item.mealIds.includes(meal.id)) existing.item.mealIds.push(meal.id); existing.item.label = `${existing.quantity} ${plural(value.unit, existing.quantity)} ${value.ingredient}` }
      else { const item = { id: `${slot.id}:${lineIndex}`, label: `${quantity} ${plural(value.unit, quantity)} ${value.ingredient}`, sourceLines: [sourceLine], sourceSlotIds: [slot.id], mealIds: [meal.id] }; merged.set(key, { quantity, item }); items.push(item) }
    }
  }
  return { items, incompleteMeals: incompleteMeals.filter((item, index, all) => all.findIndex((other) => other.mealId === item.mealId) === index), complete: incompleteMeals.length === 0 }
}
