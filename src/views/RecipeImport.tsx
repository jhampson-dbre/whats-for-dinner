import { useState, type ChangeEvent } from 'react'
import { readRecipeKeeperZip, type RecipeKeeperCandidate } from '../import/recipeKeeper'
import type { AppStateV4 } from '../state/schema'
import { count } from './dinners'

const pageSize = 10
export type ImportFile = { candidates: RecipeKeeperCandidate[]; skipped: number }
export type ImportChoice = { candidate: RecipeKeeperCandidate; destination: 'new' | 'existing' | 'recipe'; mealId: string; unfamiliar: boolean }

/** Reads a Recipe Keeper file on this device and saves the recipes the household picks, one at a time. */
export function RecipeImport({ state, file, onFile, onMessage, onSave, onFocus }: {
  state: AppStateV4
  /** The file that was read. It stays while the household looks at other screens. */
  file?: ImportFile
  onFile: (file: ImportFile | undefined) => void
  onMessage: (message: string) => void
  /** Returns whether the recipe was saved. */
  onSave: (choice: ImportChoice) => boolean
  onFocus: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const [chosenId, setChosenId] = useState<string>()
  const [destination, setDestination] = useState<ImportChoice['destination']>('new')
  const [mealId, setMealId] = useState('')
  const [unfamiliar, setUnfamiliar] = useState(false)

  const read = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const selected = input.files?.[0]
    if (!selected) return
    const finish = (next: ImportFile | undefined, message: string) => { onFile(next); setChosenId(undefined); setQuery(''); setLimit(pageSize); onMessage(message); input.value = '' }
    if (selected.size > 32 * 1024 * 1024) { finish(undefined, 'The ZIP file exceeds 32 MiB.'); return }
    void selected.arrayBuffer().then((buffer) => readRecipeKeeperZip(new Uint8Array(buffer))).then(
      (result) => finish(result, `Found ${count(result.candidates.length, 'recipe')}${result.skipped ? `; skipped ${result.skipped}.` : '.'}`),
      (error: unknown) => finish(undefined, error instanceof Error ? error.message : 'Could not read that Recipe Keeper ZIP.'))
  }

  const saved = new Set(state.recipes.map((recipe) => recipe.externalId))
  const waiting = file?.candidates.filter((candidate) => !saved.has(candidate.externalId)) ?? []
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = waiting.filter((candidate) => wanted.every((word) => candidate.title.toLowerCase().includes(word)))
  const chosen = waiting.find((candidate) => candidate.externalId === chosenId)
  const sameName = (name: string) => name.toLowerCase() === chosen?.title.toLowerCase()
  const meals = [...state.meals].sort((a, b) => Number(sameName(b.name)) - Number(sameName(a.name)) || a.name.localeCompare(b.name))
  const choose = (id?: string) => { setChosenId(id); setUnfamiliar(false); setMealId(''); onFocus(id ? 'import-recipe' : 'recipe-keeper-heading') }

  return <section className="surface" aria-labelledby="recipe-keeper-heading">
    <h2 id="recipe-keeper-heading" tabIndex={-1}>Bring your Recipe Keeper recipes</h2>
    <p>Pick recipes one at a time from an exported file. Nothing is saved until you choose it.</p>
    <label>Recipe Keeper ZIP<input type="file" accept="application/zip,.zip" onChange={read} /></label>
    {file && !chosen && <div className="recipe-import">
      {waiting.length ? <label>Search this file<input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(pageSize) }} /></label> : <p>Every recipe in this file is saved.</p>}
      {waiting.length > 0 && <p className="small muted">{matches.length ? `Showing ${Math.min(limit, matches.length)} of ${count(matches.length, 'recipe')} not saved yet.` : 'No recipe in this file matches.'}{file.skipped > 0 && ` ${count(file.skipped, 'recipe')} could not be read.`}</p>}
      <ul className="action-list">{matches.slice(0, limit).map((candidate) => <li key={candidate.externalId}><span><strong>{candidate.title}</strong>{candidate.category && <small>{candidate.category}</small>}</span><button aria-label={`Review ${candidate.title}`} onClick={() => choose(candidate.externalId)}>Review</button></li>)}</ul>
      {limit < matches.length && <button onClick={() => setLimit(limit + pageSize)}>Show more from this file</button>}
    </div>}
    {chosen && <div className="recipe-import">
      <h3 id="import-recipe" tabIndex={-1}>{chosen.title}</h3>
      <p className="muted">{[chosen.category, chosen.prepMinutes !== undefined && `${chosen.prepMinutes} min hands-on`, chosen.cookMinutes !== undefined && `${chosen.cookMinutes} min cooking`, chosen.ingredients?.length ? count(chosen.ingredients.length, 'ingredient') : 'No ingredient list'].filter(Boolean).join(' · ')}</p>
      {chosen.ingredients?.length ? <details><summary>Ingredients</summary><ul>{chosen.ingredients.map((line, index) => <li key={index}>{line}</li>)}</ul></details> : null}
      <fieldset><legend>Save it as</legend>
        <label><input type="radio" name="import-destination" checked={destination === 'new'} onChange={() => setDestination('new')} /> Add as a new meal</label>
        <label><input type="radio" name="import-destination" checked={destination === 'existing'} onChange={() => setDestination('existing')} /> Add as a version of an existing meal</label>
        <label><input type="radio" name="import-destination" checked={destination === 'recipe'} onChange={() => setDestination('recipe')} /> Save recipe only</label>
      </fieldset>
      {destination === 'new' && <label><input type="checkbox" checked={unfamiliar} onChange={(event) => setUnfamiliar(event.target.checked)} /> New to our household</label>}
      {destination === 'existing' && <label>Existing meal<select value={mealId} onChange={(event) => setMealId(event.target.value)}><option value="">Choose a meal</option>{meals.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}{sameName(meal.name) ? ' (same name)' : ''}{!meal.active && ' (removed)'}</option>)}</select></label>}
      <p className="actions"><button className="primary" onClick={() => { if (onSave({ candidate: chosen, destination, mealId, unfamiliar })) choose() }}>Save this recipe</button><button onClick={() => choose()}>Back to the file</button></p>
    </div>}
  </section>
}
