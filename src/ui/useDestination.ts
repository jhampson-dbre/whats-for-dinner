import { useEffect, useState } from 'react'

export const destinations = ['Today', 'Plan', 'Shop', 'Recipes', 'Household'] as const
export type Destination = typeof destinations[number]

const fromAddress = (): Destination => destinations.find((name) => window.location.hash === `#${name.toLowerCase()}`) ?? 'Plan'

/** The open destination is kept in the address, so that Back and reloading work. */
export function useDestination(): [Destination, (next: Destination) => void] {
  const [destination, setDestination] = useState(fromAddress)
  useEffect(() => {
    const onBack = () => setDestination(fromAddress())
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [])
  return [destination, (next) => {
    if (next !== fromAddress()) window.history.pushState(null, '', `#${next.toLowerCase()}`)
    setDestination(next)
  }]
}
