import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import SessionGate from './session/SessionGate'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionGate>{(household, access) => <App household={household} access={access} />}</SessionGate>
  </StrictMode>,
)
