import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { handsOnMinutes, leftoverConsumer } from '../domain/dinnerIssues'
import { scaledIngredientLine } from '../domain/grocery'
import { mealCompatible, mealRecipes, plannedDinners, recipeFields, type FieldProblems, type Meal, type Recipe, type RecipeFields, type EditTarget, type FormStart } from '../domain/upkeep'
import { nameToSwap, recipeSwaps, shownLine, usedLines, type LineSwap, type RecipeSwap } from '../domain/swaps'
import type { AppStateV4 } from '../state/schema'
import { howOftenNames, restrictionsText } from './dinners'
import { IngredientText, LineForm, SwapForm, type SwapDraft } from './Swaps'
import { useCanEdit } from '../ui/canEdit'
import { fullDate } from '../ui/dates'
import { Icon } from '../ui/Icon'

export type AdaptationDraft = { recipeId: string; dinerId: string; issue: string; name: string; checks: Record<keyof typeof adaptationChecks, boolean> }
const adaptationChecks = { solvesIssue: 'Solves the issue', coordinatedCooking: 'One coordinated cooking session', noSecondEntree: 'No second entree', noUnplannedProtein: 'No unplanned non-staple protein', noSeparateTimeline: 'No separate timeline', noExtraEffort: 'No needless extra effort' }

/** `start` is there when the change is held as unsaved, so it may still land. `noticed` means that the notice at the top of the page has the explanation, and the focus. */
export type Stopped = { problems?: FieldProblems; reason?: string; noticed?: true; start?: FormStart }

export type MealActions = {
  onBack: () => void
  onChooseRecipe: (recipeId: string) => void
  /** Saves an edit. Gives what stopped it, or undefined once it is saved. */
  onEdit: (target: EditTarget, start: FormStart, fields: RecipeFields) => Stopped | undefined | Promise<Stopped | undefined>
  /** The form was left before its save was refused. */
  onEditLost: (name: string, stopped: Stopped) => void
  onReview: (review: 'approved' | 'rejected') => void
  /** Each of these returns whether it was saved. */
  onSwapLine: (recipe: Recipe, line: string, swap: LineSwap) => boolean
  onUndoSwap: (recipe: Recipe, swap: RecipeSwap) => boolean
  onAlwaysSwap: (swap: SwapDraft) => boolean
  onActive: (active: boolean) => void
  /** Moves a recipe to a meal, or to none. */
  onLink: (recipe: Recipe, mealId?: string) => void
  onNewMeal: (recipe: Recipe) => void
  onRecovery: (mealId: string, linked: boolean) => boolean
  onAdapt: (draft: AdaptationDraft) => boolean
  onOpenPlan: (planId: string, slotId: string) => void
  onFocus: (id: string) => void
}

function Editor({ meal, recipe, onSave, onLost, onSaved, onCancel }: { meal?: Meal; recipe?: Recipe; onSave: MealActions['onEdit']; onLost: MealActions['onEditLost']; onSaved: () => void; onCancel: () => void }) {
  // What the form started with. It stays about the same meal and recipe, and only fields that differ are saved,
  // so another person's changes are kept.
  const [{ base, target }] = useState(() => ({ base: recipeFields(meal, recipe), target: { mealId: meal?.id, recipeId: recipe?.id, newRecipeId: crypto.randomUUID() } }))
  const [start, setStart] = useState<FormStart>({ base })
  const [fields, setFields] = useState(base)
  const [stopped, setStopped] = useState<Stopped>()
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.querySelector('input')?.focus() }, [])
  useEffect(() => { if (stopped && !stopped.noticed) (form.current?.querySelector<HTMLElement>('[aria-invalid]') ?? form.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus() }, [stopped])
  const finish = (result: Stopped | undefined) => { setSaving(false); if (result?.start) setStart(result.start); if (result) setStopped(result); else onSaved() }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const result = onSave(target, start, fields)
    if (!(result instanceof Promise)) { finish(result); return }
    setSaving(true)
    // The form may be gone by then, for example because someone opened another screen.
    void result.then((value) => { if (form.current) finish(value); else if (value) onLost(meal?.name ?? recipe?.title ?? '', value) })
  }
  const problem = (key: keyof RecipeFields) => stopped?.problems?.[key]
  const invalid = (key: keyof RecipeFields) => problem(key) ? { 'aria-invalid': true, 'aria-describedby': `problem-${key}` } : {}
  const field = (key: Exclude<keyof RecipeFields, 'slowCooker' | 'leftovers' | 'howOften'>, label: string, control: 'line' | 'minutes' | 'list' = 'line') => {
    const props = { id: `field-${key}`, value: fields[key], onChange: (event: { target: { value: string } }) => setFields({ ...fields, [key]: event.target.value }), ...invalid(key) }
    return <div><label htmlFor={props.id}>{label}</label>
      {control === 'list' ? <textarea rows={8} {...props} /> : <input maxLength={key === 'name' ? 160 : 1024} inputMode={control === 'minutes' ? 'numeric' : undefined} placeholder={control === 'minutes' || key === 'makes' ? 'Unknown' : undefined} {...props} />}
      {problem(key) && <p className="field-error" id={`problem-${key}`}>{problem(key)}</p>}</div>
  }
  return <form className="surface upkeep-form" aria-label={`Edit ${meal?.name ?? recipe?.title}`} noValidate onSubmit={save} ref={form}>
    {stopped && <p className="field-error" role="alert" tabIndex={-1}>{stopped.reason ?? 'Fix the marked fields. Nothing has been saved.'}</p>}
    {/* Nothing may be typed after Save is pressed, because the form closes once that is saved. */}
    <div className="form-fields" inert={saving}>
    {target.mealId && field('name', 'Meal name')}
    {target.recipeId && field('title', 'Recipe title')}
    {target.mealId && <div><label htmlFor="field-howOften">How often</label><select id="field-howOften" value={fields.howOften} onChange={(event) => setFields({ ...fields, howOften: event.target.value as RecipeFields['howOften'] })}>{(Object.keys(howOftenNames) as RecipeFields['howOften'][]).map((key) => <option key={key} value={key}>{howOftenNames[key]}</option>)}</select></div>}
    <div className="number-fields">{field('prep', 'Hands-on minutes', 'minutes')}{field('cook', 'Cooking minutes', 'minutes')}{field('makes', 'Makes')}</div>
    {field('ingredients', 'Ingredients, one per line', 'list')}
    <p className="small muted">Changing ingredients means checking compatibility again. Recorded dinners keep their results, but show the recipe as it is now.{recipe?.leftoverQuantityMultiplier && ` Enter the amounts for one batch. Shopping makes them ${recipe.leftoverQuantityMultiplier}×.`}</p>
    {field('method', 'Method, one step per line', 'list')}
    <label className="check-label"><input type="checkbox" checked={fields.slowCooker} onChange={(event) => setFields({ ...fields, slowCooker: event.target.checked })} /><span>Slow-cooker recipe we can start before a hands-off night</span></label>
    {target.mealId && <label className="check-label"><input type="checkbox" checked={fields.leftovers} onChange={(event) => setFields({ ...fields, leftovers: event.target.checked })} /><span>Makes one extra dinner to plan as leftovers</span></label>}
    </div>
    <p className="actions"><button className="primary" aria-disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>{!saving && <button type="button" onClick={onCancel}>Cancel</button>}</p>
  </form>
}

/** The household's own assertion. The app never infers it. */
function Compatibility({ state, meal, recipes, onReview }: { state: AppStateV4; meal: Meal; recipes: Recipe[]; onReview: MealActions['onReview'] }) {
  const canEdit = useCanEdit()
  const [reviewed, setReviewed] = useState(false)
  const restrictions = restrictionsText(state)
  const rejected = meal.safetyReview === 'rejected'
  if (!canEdit) return <section className="alert"><h2>{rejected ? 'This meal is marked not compatible' : 'This meal still needs a check'}</h2><p>{restrictions ? `${restrictions}. ` : ''}It is left out of plans for now.</p></section>
  return <section className="alert" aria-labelledby="compatibility-heading">
    <h2 id="compatibility-heading">{rejected ? 'You marked this meal not compatible' : 'Check the hard restrictions first'}</h2>
    <p>{restrictions ? `${restrictions}. ` : 'No hard restrictions apply now. '}{rejected ? 'It is left out of plans until you confirm it.' : 'This meal is left out of plans until you confirm it.'}{recipes.length > 1 && ` Your answer covers all ${recipes.length} of its recipes.`}</p>
    <p className="small">This is your own check. The app does not certify allergy safety.</p>
    <label className="check-label"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} /><span>I have checked this meal, and it works for everyone in our household.</span></label>
    <p className="actions"><button disabled={!reviewed} onClick={() => onReview('approved')}>Confirm compatibility</button>{!rejected && <button onClick={() => onReview('rejected')}>Not compatible</button>}</p>
  </section>
}

function Adaptation({ state, recipes, onSave }: { state: AppStateV4; recipes: Recipe[]; onSave: MealActions['onAdapt'] }) {
  const empty: AdaptationDraft = { recipeId: '', dinerId: '', issue: '', name: '', checks: { solvesIssue: false, coordinatedCooking: false, noSecondEntree: false, noUnplannedProtein: false, noSeparateTimeline: false, noExtraEffort: false } }
  const [draft, setDraft] = useState(empty)
  return <form className="upkeep-form" onSubmit={(event) => { event.preventDefault(); if (onSave(draft)) setDraft(empty) }}>
    <label>Adaptation recipe<select value={draft.recipeId} onChange={(event) => setDraft({ ...draft, recipeId: event.target.value })}><option value="">Choose one of this meal’s other recipes</option>{recipes.slice(1).map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}</select></label>
    <label>Diner<select value={draft.dinerId} onChange={(event) => setDraft({ ...draft, dinerId: event.target.value })}><option value="">Choose a diner</option>{state.household.diners.filter((diner) => diner.active).map((diner) => <option key={diner.id} value={diner.id}>{diner.name}</option>)}</select></label>
    <label>Issue<input maxLength={500} value={draft.issue} onChange={(event) => setDraft({ ...draft, issue: event.target.value })} /></label>
    <label>Name for this version<input maxLength={160} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
    <fieldset><legend>It still works as one shared dinner</legend>{(Object.keys(adaptationChecks) as (keyof typeof adaptationChecks)[]).map((key) => <label className="check-label" key={key}><input type="checkbox" checked={draft.checks[key]} onChange={(event) => setDraft({ ...draft, checks: { ...draft.checks, [key]: event.target.checked } })} /><span>{adaptationChecks[key]}</span></label>)}</fieldset>
    <button>Add shared adaptation</button>
  </form>
}

function MealSelect({ label, action, meals, placeholder, onChoose }: { label: string; action: string; meals: Meal[]; placeholder: string; onChoose: (mealId: string) => void }) {
  const [mealId, setMealId] = useState('')
  const options = [...meals].sort((a, b) => a.name.localeCompare(b.name))
  return <form className="upkeep-form" onSubmit={(event) => { event.preventDefault(); if (mealId) { onChoose(mealId); setMealId('') } }}>
    <label>{label}<select value={mealId} onChange={(event) => setMealId(event.target.value)}><option value="">{placeholder}</option>{options.map((meal) => <option key={meal.id} value={meal.id}>{meal.name}{!meal.active && ' (removed)'}</option>)}</select></label>
    <button disabled={!mealId}>{action}</button>
  </form>
}

const howOftenNotes: Record<RecipeFields['howOften'], string> = { '': 'Takes turns with your other dinners.', weekly: 'Planned about once a week.', treat: 'A treat, planned once a month or less.' }

const minutesText = (value?: number) => value === undefined ? 'Unknown' : `${Math.round(value)} min`

/** Where a swap counts: in this recipe, or in every recipe that names the same thing. */
function SwapLine({ state, recipe, line, own, actions, onDone }: { state: AppStateV4; recipe: Recipe; line: string; own?: RecipeSwap; actions: MealActions; onDone: () => void }) {
  const [always, setAlways] = useState(false)
  const done = (saved: boolean) => { if (saved) onDone(); return saved }
  return <div className="swap-line">
    <fieldset><legend>Swap {line}</legend>
      <label className="check-label"><input type="radio" name="swap-where" checked={!always} onChange={() => setAlways(false)} /><span>Only in this recipe</span></label>
      <label className="check-label"><input type="radio" name="swap-where" checked={always} onChange={() => setAlways(true)} /><span>In every recipe</span></label>
    </fieldset>
    {always ? <SwapForm state={state} start={{ from: nameToSwap(line) }} onSave={(swap) => done(actions.onAlwaysSwap(swap))} onCancel={onDone} /> : <LineForm state={state} line={line} start={own} onSave={(swap) => done(actions.onSwapLine(recipe, line, swap))} onCancel={onDone} />}
  </div>
}

function RecipeText({ state, recipe, actions }: { state: AppStateV4; recipe: Recipe; actions: MealActions }) {
  const canEdit = useCanEdit()
  const [swapping, setSwapping] = useState(false)
  const [open, setOpen] = useState<string>()
  const swaps = recipeSwaps(recipe)
  const omitted = swaps.filter((swap) => swap.use === undefined)
  const done = () => { setOpen(undefined); actions.onFocus('swap-ingredient') }
  const undo = (swap: RecipeSwap) => <button className="text-button" aria-label={`Go back to ${swap.was}`} onClick={() => { if (actions.onUndoSwap(recipe, swap)) done() }}>Undo</button>
  const batch = recipe.leftoverQuantityMultiplier
  return <section aria-label={`Recipe: ${recipe.title}`}>
    <h2>Ingredients</h2>
    {batch && <p className="small">Amounts are for {batch}× the recipe, so there is enough for an extra dinner.</p>}
    {recipe.ingredients?.length ? <ul className="ingredients">{recipe.ingredients.map((line, index) => {
      const scaled = batch ? scaledIngredientLine(line, batch) : line
      const own = swaps.find((swap) => swap.use === line)
      return <li key={index}>
        <div className="ingredient-line"><span><IngredientText line={shownLine(state, scaled ?? line, own)} />{!scaled && <small className="muted"> · adjust by hand</small>}</span>
          {swapping && open !== line && <span className="row-actions">{own && undo(own)}<button className="text-button" aria-label={`Swap ${line}`} onClick={() => setOpen(line)}>Swap</button></span>}</div>
        {swapping && open === line && <SwapLine state={state} recipe={recipe} line={line} own={own} actions={actions} onDone={done} />}
      </li>
    })}{omitted.map((swap) => <li key={`without ${swap.was}`}><div className="ingredient-line"><span className="muted">Left out: {swap.was}</span>{swapping && <span className="row-actions">{undo(swap)}</span>}</div></li>)}</ul> : <p className="muted">No ingredient list, so shopping can’t include this recipe.</p>}
    {canEdit && Boolean(recipe.ingredients?.length) && <p><button id="swap-ingredient" aria-expanded={swapping} onClick={() => { setSwapping(!swapping); setOpen(undefined) }}>{swapping ? 'Done swapping' : 'Swap an ingredient'}</button></p>}
    <h2>Method</h2>
    {(swaps.length > 0 || usedLines(state, recipe).join() !== recipe.ingredients?.join()) && Boolean(recipe.instructions?.length) && <p className="small muted">The method is as it was written, so it may still name what you swapped.</p>}
    {recipe.instructions?.length ? <ol className="steps">{recipe.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol> : <p className="muted">No method has been added.</p>}
    {recipe.source?.reference && <p className="small muted">Source: {recipe.source.reference}</p>}
  </section>
}

function Facts({ minutes, recorded, recipe }: { minutes?: number; recorded?: boolean; recipe: Recipe }) {
  return <dl className="recipe-facts">
    <div><dt>{recorded ? 'Hands-on, as you’ve recorded' : 'Hands-on'}</dt><dd>{minutesText(minutes)}</dd></div>
    <div><dt>Cooking</dt><dd>{minutesText(recipe.cookMinutes)}</dd></div>
    <div><dt>Makes</dt><dd>{recipe.yield ?? (recipe.servings ? `${recipe.servings} servings` : 'Unknown')}</dd></div>
  </dl>
}

/** Everything about one meal and one of its recipes, or about a recipe that has no meal. */
export function MealView({ state, meal, recipeId, actions }: { state: AppStateV4; meal?: Meal; recipeId?: string; actions: MealActions }) {
  const canEdit = useCanEdit()
  /** The recipe that was open when editing began. Opening another one, also with Back, ends the edit. */
  const [editing, setEditing] = useState<{ recipeId?: string }>()
  if (editing && editing.recipeId !== recipeId) setEditing(undefined)
  const recipes = meal ? mealRecipes(state, meal) : state.recipes.filter((item) => item.id === recipeId)
  const recipe = recipes.find((item) => item.id === recipeId) ?? recipes[0]
  const close = () => { setEditing(undefined); actions.onFocus('edit-recipe') }
  const back = <p><button className="text-button back" onClick={actions.onBack}><Icon name="back" />All recipes</button></p>
  if (editing) return <Editor meal={meal} recipe={recipe} onCancel={close} onSaved={close} onSave={actions.onEdit} onLost={actions.onEditLost} />

  const edit = canEdit && <button id="edit-recipe" onClick={() => setEditing({ recipeId })}>{!meal ? 'Edit recipe' : recipe ? 'Edit meal and recipe' : 'Edit or add a recipe'}</button>
  if (!meal) return <>
    {back}
    <p className="actions">{edit}</p>
    <Facts recipe={recipe} minutes={recipe.prepMinutes} />
    <div className="recipe-body">
      <RecipeText key={recipe.id} state={state} recipe={recipe} actions={actions} />
      <aside aria-label="Meal"><section className="surface">
        <h2>Not part of a meal yet</h2>
        <p>Only meals can be planned.{canEdit && ' Make this recipe a meal, or add it to one you have.'}</p>
        {canEdit && <p><button onClick={() => actions.onNewMeal(recipe)}>Make it a new meal</button></p>}
        {canEdit && state.meals.length > 0 && <MealSelect label="Existing meal" action="Add to this meal" placeholder="Choose a meal" meals={state.meals} onChoose={(mealId) => actions.onLink(recipe, mealId)} />}
      </section></aside>
    </div>
  </>

  const { minutes, recorded } = handsOnMinutes(state, { mealId: meal.id, recipeId: recipe?.id })
  const dinners = plannedDinners(state, meal.id)
  const unchecked = !mealCompatible(state, meal)
  const recovery = (meal.recoveryMealIds ?? []).flatMap((id) => state.meals.filter((item) => item.id === id))
  const canRecover = state.meals.filter((item) => item.id !== meal.id && item.active && !meal.recoveryMealIds?.includes(item.id))
  let body: ReactNode = <section className="empty-state">
    <h2>This meal has no recipe</h2>
    <p>It can still be planned on a night with time to cook.{canEdit && ' Add a recipe for shopping, quick nights and hands-off nights.'}</p>
  </section>
  if (recipe) body = <><Facts recipe={recipe} minutes={minutes} recorded={recorded} /><RecipeText key={recipe.id} state={state} recipe={recipe} actions={actions} /></>
  return <>
    {back}
    {!meal.active && <section className="alert"><h2>Removed from your meals</h2><p>It isn’t planned any more. Its recipes and history are kept.</p>{canEdit && <button onClick={() => actions.onActive(true)}>Put this meal back</button>}</section>}
    {/* A change to what is being confirmed clears the tick. */}
    {unchecked && <Compatibility key={JSON.stringify([restrictionsText(state), meal.safetyReview, recipes.map((item) => [item.id, usedLines(state, item), item.swaps])])} state={state} meal={meal} recipes={recipes} onReview={actions.onReview} />}
    <p className="actions">{edit}{!unchecked && meal.safetyReview === 'approved' && <span className="badge success">Your household confirmed it is compatible</span>}</p>
    <div className="recipe-body">
      <div>
        {recipes.length > 1 && <label className="version">Recipe<select value={recipe.id} onChange={(event) => actions.onChooseRecipe(event.target.value)}>{recipes.map((item, index) => <option key={item.id} value={item.id}>{item.title}{index === 0 ? ' (usual)' : ''}</option>)}</select></label>}
        {recipes.length === 1 && recipe.title !== meal.name && <p>Recipe: {recipe.title}</p>}
        {body}
      </div>
      <aside aria-label="Planning">
        <section className="surface">
          <h2>How it is planned</h2>
          <p className="small">{howOftenNotes[meal.howOften ?? '']}</p>
          <p className="small">{recipe?.handsOffSlowCooker ? 'Fits hands-off nights, because you can start this slow cooker ahead.' : 'Someone needs to cook it at dinner time.'}</p>
          <p className="small">{meal.plannedLeftoverDinner ? 'Makes one extra dinner to plan as leftovers.' : 'No extra dinner is planned from it.'}</p>
          {dinners.length > 0 && <><h3>Planned dinners</h3>
            <ul className="action-list">{dinners.map(({ plan, slot }) => <li key={slot.id}><span><strong>{fullDate(slot.date)}</strong>{leftoverConsumer(slot) && <small>Leftovers</small>}</span><button className="text-button" aria-label={`Open ${fullDate(slot.date)} in Plan`} onClick={() => actions.onOpenPlan(plan.id, slot.id)}>Open in Plan</button></li>)}</ul></>}
        </section>
        {(canEdit || recovery.length > 0) && <details><summary id="recovery-summary">If this dinner doesn’t work out</summary>
          <p className="small">Meals to offer instead when plans change.</p>
          {recovery.length > 0 && <ul className="action-list">{recovery.map((item) => <li key={item.id}><span>{item.name}</span>{canEdit && <button className="text-button" aria-label={`Stop offering ${item.name}`} onClick={() => actions.onRecovery(item.id, false)}>Remove</button>}</li>)}</ul>}
          {canEdit && ((meal.recoveryMealIds?.length ?? 0) >= 50 ? <p className="small">That is the most there can be.</p> : canRecover.length > 0 && <MealSelect label="Recovery meal" action="Add recovery meal" placeholder="Choose a meal" meals={canRecover} onChoose={(mealId) => actions.onRecovery(mealId, true)} />)}
        </details>}
        {(canEdit && recipes.length > 1 || Boolean(meal.adaptations?.length)) && <details><summary>Shared adaptations</summary>
          <p className="small">Another recipe for the same dinner that solves something for one person, without cooking twice.</p>
          {meal.adaptations?.length ? <ul>{meal.adaptations.map((item) => <li key={item.id}>{item.name}{item.issue && `: ${item.issue}`}{item.dinerId && ` (${state.household.diners.find((diner) => diner.id === item.dinerId)?.name})`}</li>)}</ul> : null}
          {canEdit && recipes.length > 1 && <Adaptation state={state} recipes={recipes} onSave={actions.onAdapt} />}
        </details>}
        {canEdit && recipe && <details><summary>Move or remove this recipe</summary>
          <p className="small">{recipe.title} stays in your saved recipes either way.</p>
          <p><button onClick={() => actions.onLink(recipe)}>Remove from this meal</button></p>
          {state.meals.length > 1 && <MealSelect key={recipe.id} label="Move to" action="Move recipe" placeholder="Choose a meal" meals={state.meals.filter((item) => item.id !== meal.id)} onChoose={(mealId) => actions.onLink(recipe, mealId)} />}
        </details>}
        {canEdit && meal.safetyReview === 'approved' && <p><button className="text-button" onClick={() => actions.onReview('rejected')}>Mark as not compatible</button></p>}
        {canEdit && meal.active && <p><button className="text-button danger" onClick={() => actions.onActive(false)}>Remove this meal</button></p>}
      </aside>
    </div>
  </>
}
