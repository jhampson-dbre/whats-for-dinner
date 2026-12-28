import { useMemo, useState } from 'react'
import { sortMeals, type Answers, type Reason, type Sorted } from '../domain/restrictionSort'
import { recipeSwaps, shownLine } from '../domain/swaps'
import { mealRecipes, type Meal } from '../domain/upkeep'
import type { AppStateV4 } from '../state/schema'
import { count, restrictionsText } from './dinners'
import { IngredientText } from './Swaps'

export type BulkReview = 'approved' | 'rejected'

const reasonText: Record<Reason['kind'], (text: string) => string> = {
  contains: (text) => text, choice: (text) => `${text} (optional, or there is another choice)`, label: (text) => `${text} (check)`, unknown: (text) => `“${text}”`, packaged: (text) => text, heading: (text) => `${text} is in a heading, not its ingredients`,
  name: (text) => `${text} is in its name, not its ingredients`, method: (text) => `${text} is in its method, not its ingredients`, swap: (text) => text, 'swap-check': (text) => `${text} (you have not checked it for your restrictions)`, 'no-ingredients': () => 'no ingredient list', restriction: (text) => `“${text}” is not a restriction the app can sort by`,
}

/** Meals sorted alike, with one answer for the ticked ones. */
function Group({ state, id, title, note, items, ticked: startTicked, attest, confirm, reject, answers, onAnswer }: {
  state: AppStateV4; answers: Answers; id: string; title: string; note: string; items: Sorted[]
  ticked: boolean
  attest?: string
  confirm?: boolean
  reject?: boolean
  onAnswer: (ids: string[], review: BulkReview) => void
}) {
  /** Ticks that differ from how the group starts. */
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  /** What was checked. A change to the household, or to which meals are listed or ticked, asks again. */
  const [checked, setChecked] = useState<{ state: AppStateV4; ids: string; answers: Answers }>()
  const isTicked = (meal: Meal) => changed.has(meal.id) !== startTicked
  const ticked = items.filter(({ meal }) => isTicked(meal)).map(({ meal }) => meal.id)
  const ids = ticked.join()
  const confirmed = ticked.length > 0 && checked?.state === state && checked.answers === answers && checked.ids === ids
  const all = ticked.length === items.length
  const choose = (next: ReadonlySet<string>) => { setChanged(next); setChecked(undefined) }
  /** Leaves the ticks of meals that a search hides. */
  const tickAll = (tick: boolean) => { const next = new Set(changed); items.forEach(({ meal }) => { if (tick === startTicked) next.delete(meal.id); else next.add(meal.id) }); choose(next) }
  if (!items.length) return null
  return <section className="check-group" aria-labelledby={id}>
    <h3 id={id}>{title} ({items.length})</h3>
    <p>{note}</p>
    <button onClick={() => tickAll(!all)}>{all ? 'Untick all' : `Tick all ${items.length}`}</button>
    <ul className="tick-list" tabIndex={0} aria-label={`${title} meals`}>{items.map(({ meal, reasons }) => <li key={meal.id}>
      <div><label className="check-label"><input type="checkbox" checked={isTicked(meal)} onChange={() => { const next = new Set(changed); if (!next.delete(meal.id)) next.add(meal.id); choose(next) }} /><span>{meal.name}</span></label>
        {[['Our swaps: ', reasons.filter((reason) => reason.kind === 'swap')] as const, startTicked && confirm ? ['Packaged: ', reasons.filter((reason) => reason.kind === 'packaged')] as const : ['', reasons.filter((reason) => reason.kind !== 'packaged' && reason.kind !== 'swap')] as const].map(([label, listed]) => listed.length > 0 && <p key={label} className="small muted">{label}{listed.map((reason) => reasonText[reason.kind](reason.text)).join(', ')}</p>)}</div>
      <details><summary>Ingredients<span className="visually-hidden"> of {meal.name}</span></summary>{mealRecipes(state, meal).map((recipe) => recipe.ingredients?.length ? <ul key={recipe.id} aria-label={recipe.title}>{recipe.ingredients.map((line, index) => <li key={index}><IngredientText line={shownLine(state, line, recipeSwaps(recipe).find((swap) => swap.use === line))} /></li>)}{recipeSwaps(recipe).filter((swap) => swap.use === undefined).map((swap) => <li key={swap.was}>Left out: {swap.was}</li>)}</ul> : <p key={recipe.id}>{recipe.title} has no ingredient list.</p>)}{!mealRecipes(state, meal).length && <p>No recipe yet.</p>}</details>
    </li>)}</ul>
    {confirm && <label className="check-label"><input type="checkbox" disabled={!ticked.length} checked={confirmed} onChange={(event) => setChecked(event.target.checked ? { state, ids, answers } : undefined)} /><span>{attest}</span></label>}
    <p className="actions">
      {confirm && <button className="primary" disabled={!confirmed} onClick={() => onAnswer(ticked, 'approved')}>{ticked.length ? `Confirm ${count(ticked.length, 'meal')}` : 'Nothing is ticked'}</button>}
      {reject && <button disabled={!ticked.length} onClick={() => onAnswer(ticked, 'rejected')}>Mark {ticked.length ? count(ticked.length, 'meal') : 'ticked meals'} as not compatible</button>}
    </p>
  </section>
}

const firstQuestions = 8

/** Answering for one packaged food settles it in every meal that uses it. */
function Questions({ sorted, answers, onAnswers }: { sorted: Sorted[]; answers: Answers; onAnswers: (answers: Answers) => void }) {
  const [more, setMore] = useState(false)
  const meals = new Map<string, number>()
  for (const { group, reasons } of sorted) if (group === 'unsure') for (const text of new Set(reasons.filter((reason) => reason.product).map((reason) => reason.text))) meals.set(text, (meals.get(text) ?? 0) + 1)
  const asked = [...meals].filter(([, total]) => total > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const answer = (text: string, value?: 'fine' | 'avoid') => { const next = new Map(answers); if (value) next.set(text, value); else next.delete(text); onAnswers(next) }
  if (!asked.length && !answers.size) return null
  return <section className="check-group" aria-labelledby="check-questions-heading">
    <h3 id="check-questions-heading" tabIndex={-1}>Settle these first</h3>
    <p>{asked.length > 0 && 'Each one is in several meals the app is not sure about. Is the one you buy fine for everyone? Check its label. '}Your answers only sort the meals below, and are forgotten when you close the app.</p>
    {asked.length > 0 && <ul className="action-list">{asked.slice(0, more ? undefined : firstQuestions).map(([text, total]) => <li key={text}>
      <span><strong>{text}</strong><small>{count(total, 'meal')}</small></span>
      <span className="actions"><button aria-label={`${text} is fine for us`} onClick={() => answer(text, 'fine')}>Fine for us</button><button aria-label={`We avoid ${text}`} onClick={() => answer(text, 'avoid')}>We avoid it</button></span>
    </li>)}</ul>}
    {asked.length > firstQuestions && <button aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${asked.length - firstQuestions} more`}</button>}
    {answers.size > 0 && <details><summary>Your answers ({answers.size})</summary><ul className="action-list">{[...answers].map(([text, value]) => <li key={text}><span><strong>{text}</strong><small>{value === 'fine' ? 'Fine for us' : 'We avoid it'}</small></span><button aria-label={`Undo ${text}`} onClick={() => answer(text)}>Undo</button></li>)}</ul></details>}
  </section>
}

/** Sorts what waits for a check, so that a person can look hardest where it matters. Only the person's answer is saved. */
export function CheckTogether({ state, meals, answers, onAnswers, onReview }: {
  state: AppStateV4; meals: Meal[]
  answers: Answers
  onAnswers: (answers: Answers) => void
  onReview: (ids: string[], review: BulkReview, more: boolean) => void
}) {
  const key = meals.map((meal) => meal.id).join()
  // The list is new on every render, so its ids say whether it changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => sortMeals(state, meals, answers), [state, key, answers])
  const group = (name: Sorted['group']) => sorted.filter((item) => item.group === name)
  const shared = { state, answers, onAnswer: (ids: string[], review: BulkReview) => onReview(ids, review, ids.length < meals.length) }
  return <section className="surface recipe-import" aria-labelledby="check-together-heading">
    <h2 id="check-together-heading" tabIndex={-1}>Check meals together</h2>
    <p>Your hard restrictions: {restrictionsText(state)}. The app sorted these meals by the words in their recipes. It can be wrong, and it cannot see labels, so nothing counts until you confirm it. Until then they stay out of plans.</p>
    <Questions sorted={sorted} answers={answers} onAnswers={onAnswers} />
    <Group {...shared} id="check-likely-heading" title="Likely fine" items={group('likely')} ticked confirm note="Nothing the app recognized is something you avoid, apart from what you said is fine. Packaged foods are named, because only their labels are certain. Untick any you doubt."
      attest="I have looked over every ticked meal, and it works for everyone in our household." />
    <Group {...shared} id="check-unsure-heading" title="Not sure" items={group('unsure')} ticked={false} confirm reject note="What the app could not settle is under each name. Tick the ones you have decided on, then confirm them or mark them as not compatible."
      attest="I have checked every ticked meal, and it works for everyone in our household." />
    <Group {...shared} id="check-unlikely-heading" title="Likely not compatible" items={group('unlikely')} ticked reject note="Each names something you avoid. Untick any you make a different way. If you always use something else, add it under Our swaps in Household. You can also open a meal and swap an ingredient." />
    <p className="small muted">This is your own check. The app does not certify allergy safety.</p>
  </section>
}
