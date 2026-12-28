import type { AppStateV4 } from '../state/schema'
import { useCanEdit } from '../ui/canEdit'
import { Icon } from '../ui/Icon'
import { firstWeekSteps, nextStep, type StepId } from './firstWeek'

/** Leads a new household to its first week. */
export function GettingStarted({ state, onStep }: { state: AppStateV4; onStep: (step: StepId) => void }) {
  const canEdit = useCanEdit()
  const next = nextStep(state)
  if (!canEdit) return <section className="empty-state"><h2>No week is planned yet</h2><p>Once one is confirmed, its dinners show here.</p></section>
  return <section className="surface getting-started" aria-labelledby="getting-started-heading">
    <h2 id="getting-started-heading" tabIndex={-1}>Plan your first week</h2>
    <ol>{firstWeekSteps(state).map((step) => <li key={step.id} className={step.done ? 'done' : undefined} aria-current={step.id === next.id ? 'step' : undefined}>
      <span className="step-mark">{step.done && <Icon name="check" />}</span>
      <div>
        <h3>{step.title}{step.optional && !step.done && <small> (optional)</small>}{step.done && <span className="visually-hidden"> (done)</span>}</h3>
        <p className="small muted">{step.note}</p>
      </div>
      {step.id !== 'week' && <button className={step.id === next.id ? 'primary' : 'text-button'} onClick={() => onStep(step.id)}>{step.done ? <>Change<span className="visually-hidden">: {step.title}</span></> : step.action}</button>}
    </li>)}</ol>
  </section>
}

/** Keeps the way back in view while someone sets up on another screen. */
export function NextStep({ state, onBack }: { state: AppStateV4; onBack: () => void }) {
  const next = nextStep(state)
  return <p className="next-step"><span>First week, next: {next.title.charAt(0).toLowerCase() + next.title.slice(1)}.</span> <button className="text-button" onClick={onBack}>{next.id === 'week' ? 'Plan the week' : 'See all steps'}</button></p>
}
