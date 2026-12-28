import { createContext, useContext } from 'react'
import type { AppStateV4 } from '../state/schema'

/** The household's diners, for the sign-in list inside Household. Undefined while the household is not loaded. */
export const Diners = createContext<AppStateV4['household']['diners'] | undefined>(undefined)
export const useDiners = () => useContext(Diners)
