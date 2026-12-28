import { useState } from 'react'
import type { AppStateV4 } from '../state/schema'
import type { Reapplied } from '../domain/unsavedChange'
import { changeRows, type ChangeRow } from './changeRows'
import { count } from './dinners'

function Compared({ row, who }: { row: ChangeRow; who: string }) {
  return <li>
    <h3>{row.title === row.before && row.title === row.household ? row.field : `${row.title} · ${row.field}`}</h3>
    {row.household !== row.before && <p className="small muted compared-value">Before: {row.before}</p>}
    <div className="compare-pair">
      <div><h4>{row.household === row.before ? 'Household’s version' : `Household’s version, changed by ${who}`}</h4><p className="compared-value">{row.household}</p></div>
      <div className="mine"><h4>Your change, not saved</h4><p className="compared-value">{row.mine}</p></div>
    </div>
  </li>
}

/** An unsaved change beside the version that someone else saved first. This is the review before saving it after all. */
export function SaveConflict({ who, base, draft, current, reapplied, refused, onKeep, onReapply }: {
  who: string
  base: AppStateV4
  draft: AppStateV4
  current: AppStateV4
  reapplied: Reapplied
  /** Saving both was tried and could not be done. */
  refused: boolean
  onKeep: () => void
  onReapply: () => void
}) {
  const [first] = useState(current)
  const rows = changeRows(base, draft, current)
  const mine = rows.filter((row) => row.mine !== undefined)
  // A long import adds hundreds of rows. What someone else changed too always stays in view.
  const added = mine.filter((row) => row.household === row.before)
  const folded = mine.length > 10 ? added.slice(5) : []
  const others = rows.filter((row) => row.mine === undefined)
  const ready = reapplied.kind === 'ready' && !refused
  const replaces = reapplied.kind === 'ready' && reapplied.replaces
  return <>
    <h2>{who.charAt(0).toUpperCase() + who.slice(1)} changed your household first</h2>
    <p>The household’s version is saved. What you changed below isn’t.</p>
    {current !== first && <p><strong>The household changed again since this opened. This shows its latest version.</strong></p>}
    {mine.length > 0 ? <ol className="compare">{mine.filter((row) => !folded.includes(row)).map((row) => <Compared key={row.key} row={row} who={who} />)}</ol> : <p>Your change was a small one that has nothing to compare.</p>}
    {folded.length > 0 && <details><summary>{count(folded.length, 'more unsaved change')} of yours</summary><ul>{folded.map((row) => <li key={row.key} className="compared-value">{row.title} · {row.field}: {row.mine}</li>)}</ul></details>}
    {others.length > 0 && <details><summary>{count(others.length, 'other change')} since you started</summary><ul>{others.map((row) => <li key={row.key} className="compared-value">{row.title} · {row.field}: {row.before} → {row.household}</li>)}</ul></details>}
    {reapplied.kind === 'redo' ? <p><strong>{reapplied.reason}</strong></p>
      : refused ? <p><strong>Both changes could not be saved together. Use the household’s version, then make yours again.</strong></p>
      : <p>{replaces ? 'Saving yours replaces what they changed in the same place. Everything else they changed stays.' : 'Your change can be saved as well. Everything they changed stays.'}{reapplied.rechecks > 0 && ` ${count(reapplied.rechecks, 'meal needs', 'meals need')} a new compatibility check afterwards.`}</p>}
    <p className="actions">
      {ready && <button className="primary" onClick={onReapply}>{replaces ? 'Replace theirs with my change' : 'Save my change too'}</button>}
      <button className={ready ? undefined : 'primary'} onClick={onKeep}>Use the household’s version</button>
    </p>
  </>
}
