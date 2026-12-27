import { useEffect, useState } from 'react'

export const destinations = ['Today', 'Plan', 'Shop', 'Recipes', 'Household'] as const
export type Destination = typeof destinations[number]
/** One dinner opened on Today, such as a record opened from Plan. */
export type OpenDinner = { planId: string; slotId: string }
type Place = { destination: Destination; opened?: OpenDinner }

const decoded = (part: string) => { try { return decodeURIComponent(part) } catch { return '' } }
function fromAddress(): Place {
  const [name, planId, slotId] = window.location.hash.slice(1).split('/').map(decoded)
  const destination = destinations.find((item) => item.toLowerCase() === name) ?? 'Plan'
  return { destination, ...(destination === 'Today' && planId && slotId && { opened: { planId, slotId } }) }
}

/** The open destination and dinner are kept in the address, so that Back and reloading work. */
export function useDestination(): [Place, (next: Destination, opened?: OpenDinner) => void] {
  const [place, setPlace] = useState(fromAddress)
  useEffect(() => {
    const onBack = () => setPlace(fromAddress())
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [])
  return [place, (destination, opened) => {
    const next = { destination, ...(opened && { opened }) }
    if (JSON.stringify(next) !== JSON.stringify(fromAddress())) window.history.pushState(null, '', `#${[destination.toLowerCase(), ...(opened ? [opened.planId, opened.slotId] : [])].map(encodeURIComponent).join('/')}`)
    setPlace(next)
  }]
}
