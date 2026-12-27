import { useEffect, useState } from 'react'
import { localToday } from './dates'

/** Today's date, kept right on a screen that stays open overnight. */
export function useToday(): string {
  const [today, setToday] = useState(localToday)
  useEffect(() => {
    const check = () => setToday(localToday())
    const timer = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])
  return today
}
