import type { OpenEntry } from '../ui/useDestination'

export const entryId = (entry: OpenEntry) => `entry-${entry.kind}-${entry.id}`

export const pageSize = 30
/** Where the list was, so that coming back from a recipe finds it unchanged. */
export type ListPlace = { query: string; filter: string; limit: number }
export const listStart: ListPlace = { query: '', filter: 'meals', limit: pageSize }
