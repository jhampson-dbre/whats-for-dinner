import { useState } from 'react'
import { usesTabletCode, type Household } from './session'

type Props = { household: Household; notice?: string; unsaved: boolean; onRetry: () => Promise<void>; onSignOut: () => Promise<void> }

export function HouseholdBar({ household, notice, unsaved, onRetry, onSignOut }: Props) {
  const [leaving, setLeaving] = useState(false)
  const tabletMember = usesTabletCode(household)
  const leave = async () => {
    const warnings = [unsaved && 'Your last change is not saved yet and may be lost.', tabletMember && 'You will need a new code to use this tablet again.'].filter(Boolean)
    if (warnings.length && !window.confirm(`Sign out? ${warnings.join(' ')}`)) return
    setLeaving(true)
    await onSignOut()
    setLeaving(false)
  }
  return <header className="household-bar">
    {notice && <p role="alert">{notice} <button type="button" onClick={onRetry}>Try again</button></p>}
    <button type="button" disabled={leaving} onClick={leave}>{leaving ? 'Signing out…' : 'Sign out'}</button>
  </header>
}
