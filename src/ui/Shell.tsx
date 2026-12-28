import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { Icon } from './Icon'
import { destinations, type Destination } from './useDestination'

export function Shell({ destination, page = destination, onNavigate, title, description, children }: {
  destination: Destination
  /** Names what is open, such as one recipe. A new one starts at its top. */
  page?: string
  onNavigate: (next: Destination) => void
  title: string
  description: string
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(page)
  useEffect(() => {
    if (shown.current === page) return
    shown.current = page
    window.scrollTo?.(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [page])
  const open = (event: MouseEvent, next: Destination) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    onNavigate(next)
  }
  return <>
    <a className="skip-link" href="#main" onClick={(event) => { event.preventDefault(); heading.current?.focus() }}>Skip to {title}</a>
    <div className="app-shell">
      <div className="app-rail">
        <p className="brand">What’s for dinner<span>?</span></p>
        <nav aria-label="Main">
          {destinations.map((name) => <a key={name} className="nav-link" href={`#${name.toLowerCase()}`} aria-current={name === destination ? 'page' : undefined} onClick={(event) => open(event, name)}><Icon name={name} />{name}</a>)}
        </nav>
      </div>
      <main id="main">
        <header className="page-heading"><h1 ref={heading} tabIndex={-1}>{title}</h1><p>{description}</p></header>
        {children}
      </main>
    </div>
  </>
}
