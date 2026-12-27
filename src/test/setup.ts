import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
  // The open screen is kept in the address, which outlives a test.
  if (typeof window !== 'undefined') window.history.replaceState(null, '', window.location.pathname)
})
