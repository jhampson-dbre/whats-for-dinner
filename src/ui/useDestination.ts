import { useEffect, useState } from 'react'

export const destinations = ['Today', 'Plan', 'Shop', 'Recipes', 'Household'] as const
export type Destination = typeof destinations[number]
/** One dinner opened on Today, such as a record opened from Plan. */
export type OpenDinner = { planId: string; slotId: string }
/** One meal opened on Recipes, with the recipe to show, or a recipe that has no meal. */
export type OpenEntry = { kind: 'meal'; id: string; recipeId?: string } | { kind: 'recipe'; id: string }
type Place = { destination: Destination; opened?: OpenDinner; entry?: OpenEntry }

const decoded = (part: string) => { try { return decodeURIComponent(part) } catch { return '' } }
function fromAddress(): Place {
  const [name, ...parts] = window.location.hash.slice(1).split('/').map(decoded)
  const destination = destinations.find((item) => item.toLowerCase() === name) ?? 'Plan'
  if (destination === 'Today' && parts[0] && parts[1]) return { destination, opened: { planId: parts[0], slotId: parts[1] } }
  if (destination === 'Recipes' && parts[0] === 'meal' && parts[1]) return { destination, entry: { kind: 'meal', id: parts[1], ...(parts[2] && { recipeId: parts[2] }) } }
  if (destination === 'Recipes' && parts[0] === 'recipe' && parts[1]) return { destination, entry: { kind: 'recipe', id: parts[1] } }
  return { destination }
}
function toAddress({ destination, opened, entry }: Place): string {
  const parts = opened ? [opened.planId, opened.slotId] : entry ? [entry.kind, entry.id, ...(entry.kind === 'meal' && entry.recipeId ? [entry.recipeId] : [])] : []
  return `#${[destination.toLowerCase(), ...parts].map(encodeURIComponent).join('/')}`
}

/** The open destination, dinner and recipe are kept in the address, so that Back and reloading work. */
export function useDestination(): [Place, (next: Destination, open?: Omit<Place, 'destination'>) => void] {
  const [place, setPlace] = useState(fromAddress)
  useEffect(() => {
    const onBack = () => setPlace(fromAddress())
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [])
  return [place, (destination, open) => {
    const next = { destination, ...open }
    if (toAddress(next) !== toAddress(fromAddress())) window.history.pushState(null, '', toAddress(next))
    setPlace(next)
  }]
}
