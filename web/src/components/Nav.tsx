import { useRef } from 'react'
import { NavLink } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { useSidePanel } from './useSidePanel'
import { Menu } from './icons'
import { Logo } from './Logo'
import { NavCart } from './NavCart'
import { NavProfile } from './NavProfile'
import { NavSearch } from './NavSearch'
import { CategoryBar } from './CategoryBar'
import { useMediaQuery } from '../lib/useMediaQuery'

export function Nav() {
  const { role } = useAuth()
  const { isOpen: sidePanelOpen, toggle: toggleSidePanel } = useSidePanel()
  const hamburgerRef = useRef<HTMLButtonElement | null>(null)
  // Tailwind's md breakpoint. Below it the search wraps onto its own row under
  // the icons, so it also moves after them in the DOM to keep tab order visual.
  const wide = useMediaQuery('(min-width: 48rem)')
  const search = (
    <div className="w-full md:w-auto md:flex-1 min-w-0 md:max-w-2xl">
      <NavSearch prominent />
    </div>
  )

  return (
    <header className="sticky top-0 z-30 bg-primary text-on-primary [--focus-ring:var(--color-on-primary)]">
      <div className="max-w-7xl mx-auto px-4 lg:px-8 py-3 flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2.5 lg:gap-x-6">
        <button
          ref={hamburgerRef}
          type="button"
          onClick={() => toggleSidePanel(hamburgerRef.current)}
          aria-haspopup="dialog"
          aria-expanded={sidePanelOpen}
          aria-label="Open menu"
          className="inline-flex h-11 w-11 items-center justify-center shrink-0 rounded-md transition-colors cursor-pointer text-on-primary hover:bg-on-primary/15"
        >
          <Menu size={28} strokeWidth={2.25} aria-hidden />
        </button>

        <Logo />

        {wide && search}

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          {role === 'admin' && (
            <NavLink
              to="/admin/products"
              className={({ isActive }) =>
                `hidden lg:inline mr-3 text-sm transition-colors ${
                  isActive
                    ? 'text-on-primary'
                    : 'text-on-primary/90 hover:text-on-primary'
                }`
              }
            >
              Admin
            </NavLink>
          )}
          <NavProfile onDark />
          <NavCart onDark />
        </div>

        {!wide && search}
      </div>

      <CategoryBar />
    </header>
  )
}
