import { useMemo, useState, type ChangeEvent } from 'react'
import { importRows, type ImportNote, type ImportRow } from '../domain/recipeImport'
import { readRecipeKeeperZip, type RecipeKeeperCandidate } from '../import/recipeKeeper'
import type { AppStateV4 } from '../state/schema'
import { count, restrictionsText } from './dinners'

/** `ticks` holds only what the household changed. Every other recipe is ticked if it is a dinner with a name of its own. */
export type ImportFile = { candidates: RecipeKeeperCandidate[]; skipped: number; ticks?: Record<string, boolean> }
export type ImportChoice = { candidate: RecipeKeeperCandidate; destination: 'new' | 'existing' | 'recipe'; mealId: string; unfamiliar: boolean }
/** How the last long import stands. `saved` counts what the household really has, not what is on its way. */
export type ImportProgress = { saved: number; total: number; saving: boolean; toCheck: number }

const notes: Record<ImportNote['kind'], (name: string) => string> = {
  'same-meal': (name) => `You already have ${name}. Tick to add this recipe to it.`,
  repeat: (name) => `Another recipe in this file is also called ${name}. Tick to keep both in one meal.`,
  'removed-meal': (name) => `You removed ${name} earlier. Put it back from Removed meals first.`,
  'full-meal': (name) => `${name} already has the most recipes a meal can have.`,
  'too-long': () => 'This recipe is too long to save.',
}
const groupNames = { dinner: 'Dinners', unmarked: 'No course given', other: 'Other courses' }

/** Reads a Recipe Keeper file on this device. Its dinners are ticked, and one press adds them all as meals. */
export function RecipeImport({ state, file, progress, onFile, onMessage, onAdd, onCheck, onSave, onFocus }: {
  state: AppStateV4
  /** The file that was read. It stays while the household looks at other screens. */
  file?: ImportFile
  progress?: ImportProgress
  onFile: (file: ImportFile | undefined) => void
  onMessage: (message: string) => void
  onAdd: (candidates: RecipeKeeperCandidate[], checked: boolean) => void
  /** Goes to the meals that wait for a compatibility check. */
  onCheck: () => void
  /** Returns whether the recipe was saved. */
  onSave: (choice: ImportChoice) => boolean
  onFocus: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<ImportRow['group']>()
  const [chosenId, setChosenId] = useState<string>()
  const [destination, setDestination] = useState<ImportChoice['destination']>('new')
  const [mealId, setMealId] = useState('')
  const [unfamiliar, setUnfamiliar] = useState(false)
  /** The household that the restriction check was made for. Any change to it or to the ticks asks again. */
  const [checkedFor, setCheckedFor] = useState<AppStateV4>()

  const read = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const selected = input.files?.[0]
    if (!selected) return
    const finish = (next: ImportFile | undefined, message: string) => { onFile(next); setChosenId(undefined); setQuery(''); setGroup(undefined); setCheckedFor(undefined); onMessage(message); input.value = '' }
    if (selected.size > 32 * 1024 * 1024) { finish(undefined, 'The ZIP file exceeds 32 MiB.'); return }
    void selected.arrayBuffer().then((buffer) => readRecipeKeeperZip(new Uint8Array(buffer))).then(
      (result) => finish(result, `Found ${count(result.candidates.length, 'recipe')}${result.skipped ? `; skipped ${result.skipped}.` : '.'}`),
      (error: unknown) => finish(undefined, error instanceof Error ? error.message : 'Could not read that Recipe Keeper ZIP.'))
  }

  const candidates = file?.candidates
  // Recipes that need a decision come first, so a glance at the top finds them.
  const rows = useMemo(() => importRows(state, candidates ?? []).sort((a, b) => Number(Boolean(b.note)) - Number(Boolean(a.note)) || a.candidate.title.localeCompare(b.candidate.title)), [state, candidates])
  const ticked = ({ candidate, group, note, canAdd }: ImportRow) => canAdd && (file?.ticks?.[candidate.externalId] ?? (group === 'dinner' && !note))
  const adding = rows.filter(ticked)
  const groups = (['dinner', 'unmarked', 'other'] as const).filter((name) => rows.some((row) => row.group === name))
  const shownGroup = group && groups.includes(group) ? group : groups[0]
  const inGroup = rows.filter((row) => row.group === shownGroup)
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = inGroup.filter(({ candidate }) => wanted.every((word) => candidate.title.toLowerCase().includes(word)))
  const dinners = rows.filter((row) => row.group === 'dinner')
  const leftOut = dinners.filter((row) => row.note && !ticked(row)).length
  const already = (candidates?.length ?? 0) - rows.length
  const restrictions = restrictionsText(state)
  const checked = checkedFor === state
  const unfinished = progress !== undefined && progress.saved < progress.total
  const saving = unfinished && progress.saving

  const chosen = rows.find(({ candidate }) => candidate.externalId === chosenId)?.candidate
  const sameName = (name: string) => name.toLowerCase() === chosen?.title.toLowerCase()
  const meals = [...state.meals].sort((a, b) => Number(sameName(b.name)) - Number(sameName(a.name)) || a.name.localeCompare(b.name))
  const choose = (id?: string) => { setChosenId(id); setUnfamiliar(false); setMealId(''); onFocus(id ? 'import-recipe' : 'recipe-keeper-heading') }
  const tick = (id: string, on: boolean) => { setCheckedFor(undefined); onFile({ ...file!, ticks: { ...file!.ticks, [id]: on } }) }

  return <section className="surface" aria-labelledby="recipe-keeper-heading">
    <h2 id="recipe-keeper-heading" tabIndex={-1}>Bring your Recipe Keeper dinners</h2>
    <p>Choose the file you exported. Your dinners and main dishes are ticked for you, and everything else stays out. Nothing is saved until you add them.</p>
    <label>Recipe Keeper ZIP<input type="file" accept="application/zip,.zip" onChange={read} /></label>
    <div role="status">{progress && <p>{saving ? `Saving your recipes: ${progress.saved} of ${progress.total} so far. Keep this page open.`
      : unfinished ? `Saved so far: ${progress.saved} of ${count(progress.total, 'recipe')}. The rest ${progress.total - progress.saved === 1 ? 'is' : 'are'} not saved.`
      : `${progress.total === 1 ? 'The recipe is' : `All ${progress.total} recipes are`} saved.${progress.toCheck ? ` ${count(progress.toCheck, 'meal waits', 'meals wait')} for a compatibility check before you can plan ${progress.toCheck === 1 ? 'it' : 'them'}.` : ''}`}</p>}</div>
    {progress && !unfinished && progress.toCheck > 0 && <p><button onClick={onCheck}>Check them together</button></p>}
    {file && !chosen && <div className="recipe-import">
      {rows.length ? <>
        <h3>{dinners.length ? `From your file: ${dinners.filter(ticked).length} of ${count(dinners.length, 'dinner')} ticked` : 'No dinners to add'}</h3>
        <p>{dinners.length ? `${!leftOut ? 'Untick any you don’t want.' : `${count(leftOut, 'recipe')} at the top of the list ${leftOut === 1 ? 'is' : 'are'} not ticked, because of ${leftOut === 1 ? 'its name or length' : 'their names or length'}.${leftOut < dinners.length ? ' Untick any others you don’t want.' : ''}`}` : 'No recipe left in this file is filed under dinner or main dish. Tick any you want from the list.'}{already > 0 && !unfinished && ` ${count(already, 'recipe')} from this file ${already === 1 ? 'is' : 'are'} already saved.`}{file.skipped > 0 && ` ${count(file.skipped, 'recipe')} could not be read.`}</p>
        {restrictions && adding.length > 0 && <div>
          <label className="check-label"><input type="checkbox" checked={checked} onChange={(event) => setCheckedFor(event.target.checked ? state : undefined)} /><span>I have checked every ticked recipe, and it works for everyone in our household: {restrictions}.</span></label>
          <p className="small muted">This is your own check. The app does not certify allergy safety. If you leave it, the meals are still added, and you can check them together afterwards.</p>
        </div>}
        <button className="primary" disabled={!adding.length || saving} onClick={() => { onAdd(adding.map((row) => row.candidate), checked); setCheckedFor(undefined) }}>{adding.length ? `Add ${count(adding.length, 'recipe')} as ${adding.length === 1 ? 'a meal' : 'meals'}` : 'Nothing is ticked'}</button>
        <div className="library-tools">
          <label>Search this file<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>From this file<select value={shownGroup} onChange={(event) => setGroup(event.target.value as ImportRow['group'])}>{groups.map((name) => <option key={name} value={name}>{groupNames[name]} ({rows.filter((row) => row.group === name).length})</option>)}</select></label>
        </div>
        {matches.length ? <ul className="tick-list" tabIndex={0} aria-label={groupNames[shownGroup]}>{matches.map((row) => {
          const { externalId, title, category } = row.candidate
          return <li key={externalId}>
            <label className="check-label"><input type="checkbox" disabled={!row.canAdd} checked={ticked(row)} onChange={(event) => tick(externalId, event.target.checked)} /><span>{title}{category && <small className="muted">{category}</small>}{row.note && <small className="tick-note">{notes[row.note.kind](row.note.name)}{row.note.kind === 'same-meal' && restrictions && ' The meal will need a new compatibility check.'}</small>}</span></label>
            <button className="text-button" aria-label={`Review ${title}`} onClick={() => choose(externalId)}>Review</button>
          </li>
        })}</ul> : <p className="small muted">No recipe here matches.</p>}
      </> : !unfinished && <p>Every recipe in this file is saved.</p>}
    </div>}
    {chosen && <div className="recipe-import">
      <h3 id="import-recipe" tabIndex={-1}>{chosen.title}</h3>
      <p className="muted">{[chosen.category, chosen.prepMinutes !== undefined && `${chosen.prepMinutes} min hands-on`, chosen.cookMinutes !== undefined && `${chosen.cookMinutes} min cooking`, chosen.ingredients?.length ? count(chosen.ingredients.length, 'ingredient') : 'No ingredient list'].filter(Boolean).join(' · ')}</p>
      {chosen.ingredients?.length ? <details><summary>Ingredients</summary><ul>{chosen.ingredients.map((line, index) => <li key={index}>{line}</li>)}</ul></details> : null}
      <fieldset><legend>Save only this one, as</legend>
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
