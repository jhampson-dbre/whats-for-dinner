import { useEffect, useRef } from 'react'
import type { SharedHousehold } from '../state/sharedHousehold'

const oftenMs = 15_000
const seldomMs = 120_000
const inUseMs = 5 * 60_000

/**
 * Checks for other people's changes while `screen` names a screen that should follow them, and at once when it opens.
 * Each check is one small request. A device that nobody touches, on a list that nobody changes, checks far less often.
 */
export function useLiveUpdates(household: SharedHousehold | undefined, screen: string | undefined) {
  const first = useRef(true)
  useEffect(() => {
    const justLoaded = first.current
    first.current = false
    if (!household || !screen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let usedAt = Date.now()
    const inUse = () => Date.now() - usedAt < inUseMs
    const check = async () => {
      clearTimeout(timer)
      const { access, save, serverVersion } = household.getSnapshot()
      // Anything unsaved has its own way forward, and coming back to the app checks by itself.
      if (document.visibilityState === 'visible' && access === 'ready' && save === 'saved') {
        await household.refresh()
        if (household.getSnapshot().serverVersion !== serverVersion) usedAt = Date.now()
      }
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void check(), inUse() ? oftenMs : seldomMs)
    }
    const onUse = () => { const resumed = !inUse(); usedAt = Date.now(); if (resumed) void check() }
    if (justLoaded) timer = setTimeout(() => void check(), oftenMs)
    else void check()
    window.addEventListener('pointerdown', onUse)
    window.addEventListener('keydown', onUse)
    return () => {
      stopped = true
      clearTimeout(timer)
      window.removeEventListener('pointerdown', onUse)
      window.removeEventListener('keydown', onUse)
    }
  }, [household, screen])
}
