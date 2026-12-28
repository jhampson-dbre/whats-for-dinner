import { useEffect, useRef, useState, type FormEvent } from 'react'
import { handsOnMinutes } from '../domain/dinnerIssues'
import { mealCompatible, mealRecipes, recipeMeal, type Meal, type Recipe } from '../domain/upkeep'
import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { Icon } from '../ui/Icon'
import type { OpenEntry } from '../ui/useDestination'
import type { Answers } from '../domain/restrictionSort'
import { CheckTogether, type BulkReview } from './CheckTogether'
import { count } from './dinners'
import { entryId, listStart, pageSize, type ListPlace } from './recipeEntries'

const separator = ' / '

type Entry = { open: OpenEntry; name: string; note: string; words: string; categories: string[]; slowCooker: boolean; meal?: Meal }

const categoriesOf = (recipes: Recipe[]) => [...new Set(recipes.flatMap((recipe) => recipe.category?.split(separator) ?? []).map((category) => category.trim()).filter(Boolean))]

function entriesOf(state: AppStateV4): Entry[] {
  const meals = state.meals.map((meal): Entry => {
    const recipes = mealRecipes(state, meal)
    const { minutes } = recipes.length ? handsOnMinutes(state, { mealId: meal.id, recipeId: recipes[0].id }) : {}
    return {
      open: { kind: 'meal', id: meal.id }, name: meal.name, meal, categories: categoriesOf(recipes), slowCooker: recipes.some((recipe) => recipe.handsOffSlowCooker),
      words: [meal.name, ...recipes.map((recipe) => recipe.title)].join(' ').toLowerCase(),
      note: !recipes.length ? 'No recipe yet' : [minutes === undefined ? 'Hands-on time unknown' : `${Math.round(minutes)} min hands-on`, ...(recipes.length > 1 ? [count(recipes.length, 'recipe')] : []), ...(recipes.every((recipe) => !recipe.ingredients?.length) ? ['no ingredient list'] : [])].join(' · '),
    }
  })
  const loose = state.recipes.filter((recipe) => !recipeMeal(state, recipe)).map((recipe): Entry => ({
    open: { kind: 'recipe', id: recipe.id }, name: recipe.title, categories: categoriesOf([recipe]), slowCooker: recipe.handsOffSlowCooker === true, words: recipe.title.toLowerCase(), note: 'Not part of a meal',
  }))
  return [...meals, ...loose].sort((a, b) => a.name.localeCompare(b.name))
}

function StatusBadge({ state, meal }: { state: AppStateV4; meal?: Meal }) {
  if (!meal) return <span className="badge">No meal yet</span>
  if (!meal.active) return <span className="badge">Removed</span>
  if (meal.safetyReview === 'rejected') return <span className="badge warning">Not compatible</span>
  if (!mealCompatible(state, meal)) return <span className="badge warning">Needs a check</span>
  return meal.safetyReview === 'approved' ? <span className="badge success">Compatible</span> : null
}

const shown: Record<string, (state: AppStateV4, entry: Entry) => boolean> = {
  meals: (_state, { meal }) => Boolean(meal?.active),
  check: (state, { meal }) => Boolean(meal?.active) && !mealCompatible(state, meal!),
  removed: (_state, { meal }) => Boolean(meal && !meal.active),
  loose: (_state, { meal }) => !meal,
  all: () => true,
}

/** Every meal and saved recipe, a page at a time. The details open one by one. */
export function RecipeList({ state, place, onPlace, onOpen, onAdd, answers, onAnswers, onReviewMany, onFocus }: {
  state: AppStateV4
  place: ListPlace
  onPlace: (place: ListPlace) => void
  onOpen: (entry: OpenEntry) => void
  /** Returns whether the meal was added. */
  onAdd: (name: string) => boolean
  answers: Answers
  onAnswers: (answers: Answers) => void
  /** `more` says whether other meals still wait. */
  onReviewMany: (mealIds: string[], review: BulkReview, more: boolean) => void
  onFocus: (id: string) => void
}) {
  const canEdit = useCanEdit()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const nextEntry = useRef<string>(undefined)
  const { query, filter, limit } = place
  useEffect(() => { if (nextEntry.current) document.getElementById(nextEntry.current)?.focus(); nextEntry.current = undefined }, [limit])

  const entries = entriesOf(state)
  const categories = [...new Set(entries.flatMap((entry) => entry.categories))].sort((a, b) => a.localeCompare(b))
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = entries.filter((entry) => wanted.every((word) => entry.words.includes(word)))
  const category = filter.startsWith('category:') ? filter.slice('category:'.length) : undefined
  const matches = found.filter((entry) => category !== undefined ? entry.categories.includes(category) && entry.meal?.active !== false : (shown[filter] ?? shown.meals)(state, entry))
  const page = matches.slice(0, limit)
  const toCheck = filter === 'check' ? matches.flatMap(({ meal }) => meal && meal.safetyReview !== 'rejected' ? [meal] : []) : []
  const elsewhere = wanted.length || !matches.length ? found.length - matches.length : 0
  const active = state.meals.filter((meal) => meal.active).length
  const set = (change: Partial<ListPlace>) => onPlace({ ...place, limit: pageSize, ...change })
  const add = (event: FormEvent) => { event.preventDefault(); if (onAdd(name)) setName('') }

  return <>
    {!canEdit && !entries.length && <p className="empty-state">No meals or recipes have been added yet.</p>}
    {canEdit && active < 8 && <p>{active ? `You have ${count(active, 'meal')}. ` : ''}For a useful first week, add 8 to 12 dinners your household already likes.</p>}
    {canEdit && <p><button className={active ? undefined : 'primary'} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add a meal'}</button></p>}
    {adding && <form className="surface upkeep-form" onSubmit={add}>
      <label>Meal name<input autoFocus maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <p className="small muted">A name is enough for a night with time to cook. Add its recipe later for shopping, quick nights and hands-off nights.</p>
      <button className="primary">Add meal</button>
    </form>}
    {entries.length > 0 && <section aria-labelledby="library-heading">
      <h2 id="library-heading" className="visually-hidden">Meals and saved recipes</h2>
      <div className="library-tools">
        <label>Search recipes<span className="search-input"><Icon name="search" /><input id="recipe-search" type="search" value={query} onChange={(event) => set({ query: event.target.value })} /></span></label>
        <label>Show<select value={filter} onChange={(event) => set({ filter: event.target.value })}>
          <option value="meals">Our meals</option>
          <option value="check">Meals to check</option>
          <option value="removed">Removed meals</option>
          <option value="loose">Recipes without a meal</option>
          <option value="all">Everything</option>
          {categories.length > 0 && <optgroup label="Category">{categories.map((item) => <option key={item} value={`category:${item}`}>{item}</option>)}</optgroup>}
        </select></label>
      </div>
      <p className="small muted" role="status">{!matches.length ? wanted.length ? 'Nothing here matches.' : 'Nothing in this list.' : page.length < matches.length ? `Showing ${page.length} of ${matches.length}.` : count(matches.length, 'result')}</p>
      {canEdit && toCheck.length > 0 && <CheckTogether state={state} meals={toCheck} answers={answers} onAnswers={onAnswers} onReview={onReviewMany} />}
      {page.length > 0 && <ul className="recipe-list">{page.map((entry) => <li key={entryId(entry.open)}>
        <span className="recipe-mark"><Icon name={entry.slowCooker ? 'clock' : 'Recipes'} /></span>
        <div>
          <button id={entryId(entry.open)} className="dinner-title" onClick={() => onOpen(entry.open)}>{entry.name}</button>
          <p className="row-notes">{entry.note}</p>
        </div>
        <StatusBadge state={state} meal={entry.meal} />
      </li>)}</ul>}
      <div className="actions">
        {page.length < matches.length && <button onClick={() => { nextEntry.current = entryId(matches[page.length].open); onPlace({ ...place, limit: limit + pageSize }) }}>Show more</button>}
        {elsewhere > 0 && <button onClick={() => { set({ filter: 'all' }); onFocus('recipe-search') }}>Show {wanted.length ? count(elsewhere, 'more match', 'more matches') : count(elsewhere, 'other entry', 'other entries')} outside this list</button>}
        {!matches.length && !elsewhere && <button onClick={() => { onPlace(listStart); onFocus('recipe-search') }}>Clear search</button>}
      </div>
    </section>}
  </>
}
