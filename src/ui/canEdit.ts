import { createContext, useContext } from 'react'

/** False for someone who may only look and check off shopping. The server enforces it; screens leave out what would be refused. */
export const CanEdit = createContext(true)
export const useCanEdit = () => useContext(CanEdit)
