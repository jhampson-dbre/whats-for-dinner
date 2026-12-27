// Plan dates are calendar days, so they are read and shown in UTC to keep them from shifting.
const format = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

export const weekday = (date: string) => format(date, { weekday: 'long' })
export const shortWeekday = (date: string) => format(date, { weekday: 'short' })
export const fullDate = (date: string) => format(date, { weekday: 'long', month: 'long', day: 'numeric' })
const monthDay = (date: string) => format(date, { month: 'long', day: 'numeric' })

/** Such as "August 17–23", or "August 31 – September 6". */
export function dateRange(dates: string[]): string {
  const [first, last] = [dates[0], dates.at(-1)!]
  if (first === last) return monthDay(first)
  return first.slice(0, 7) === last.slice(0, 7) ? `${monthDay(first)}–${format(last, { day: 'numeric' })}` : `${monthDay(first)} – ${monthDay(last)}`
}

/** Today where this device is. */
export const localToday = () => new Date().toLocaleDateString('en-CA')
