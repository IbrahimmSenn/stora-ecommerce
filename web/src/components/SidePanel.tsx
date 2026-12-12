/* SidePanel.tsx — slide-in drawer from the right.
 *
 * Triggered by the hamburger in Nav. Backdrop is a faint ink wash; the panel
 * is full-height surface with a 1px rule on its left edge. Transform-only
 * transition; reduced-motion swaps for instant state changes. Focus trap +
 * body scroll lock while open, mirrors CartPanel conventions.
 *
 * Contents (top → bottom):
 *   Search     — full-width product search
 *   Categories — links to /shop/<slug>
 *   Navigate   — Shop, Orders, About, Contact
 *   Theme      — Sun/Moon icon toggle
 *   Auth block — Register/Sign in OR email/Account/Sign out
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { useCart } from '../cart/useCart'
import { api } from '../lib/api'
import type { Category } from '../lib/api'
import { useReducedMotion } from '../lib/motion'
import { useSidePanel } from './useSidePanel'
import { NavSearch } from './NavSearch'
import { ThemeToggle } from './ThemeToggle'
import { X } from './icons'

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input:not([disabled]), select:not([disabled])'

export function SidePanel() {
  const { isOpen, close } = useSidePanel()
  const { isAuthed, email, name, logout } = useAuth()
  const { refresh: refreshCart } = useCart()
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const location = useLocation()
  const [categories, setCategories] = useState<Category[]>([])

  // Load categories once on mount. Static reference data; small payload.
  useEffect(() => {
    let cancelled = false
    api
      .listCategories()
      .then((cats) => {
        if (!cancelled) setCategories(cats)
      })
      .catch(() => {
        // Categories failing is non-fatal — the rest of the panel still works.
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Close on route change.
  useEffect(() => {
    if (isOpen) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  // ESC closes. Body scroll lock while open.
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen, close])

  // Focus the close button on open. Avoid landing on the search input —
  // that auto-pops the on-screen keyboard on touch, which is intrusive when
  // the user opened the panel to browse categories rather than to search.
  useEffect(() => {
    if (!isOpen) return
    const t = window.setTimeout(() => {
      closeButtonRef.current?.focus()
    }, 50)
    return () => window.clearTimeout(t)
  }, [isOpen])

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Tab') return
    const node = panelRef.current
    if (!node) return
    const focusables = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (focusables.length === 0) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement as HTMLElement | null
    if (e.shiftKey && active === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  async function handleLogout() {
    logout()
    close()
    await refreshCart()
    navigate('/')
  }

  return createPortal(
    <div
      inert={!isOpen}
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 ${isOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      <button
        type="button"
        aria-label="Close menu"
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 cursor-default"
        style={{
          background: 'oklch(0.18 0.01 25 / 0.16)',
          opacity: isOpen ? 1 : 0,
          transition: reduced
            ? 'none'
            : `opacity ${isOpen ? 240 : 200}ms var(--ease-out-quart)`,
        }}
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        onKeyDown={handleKeyDown}
        className="absolute left-0 top-0 h-full bg-surface border-r border-rule flex flex-col"
        style={{
          width: 'clamp(20rem, 30vw, 22.5rem)',
          maxWidth: '100vw',
          transform: isOpen ? 'translateX(0)' : 'translateX(-100%)',
          transition: reduced
            ? 'none'
            : `transform ${isOpen ? 360 : 280}ms var(--ease-out-quart)`,
          willChange: reduced ? undefined : 'transform',
        }}
      >
        <header className="px-8 pt-10 pb-6 flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl text-ink leading-none font-bold">
            Menu
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            aria-label="Close menu"
            className="inline-flex h-10 w-10 items-center justify-center text-ink-soft hover:text-ink transition-colors cursor-pointer"
          >
            <X size={22} strokeWidth={1.75} aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-8 py-6 flex flex-col gap-10">
          <Section label="Search">
            <NavSearch fullWidth onCommit={close} />
          </Section>

          <Section label="Categories">
            {categories.length === 0 ? (
              <p className="text-sm text-ink-faint">Loading categories…</p>
            ) : (
              <ul className="flex flex-col">
                {categories.map((c) => {
                  const to = `/shop/${c.slug}`
                  return (
                    <li key={c.id}>
                      <PanelLink to={to} active={location.pathname === to}>
                        {c.name}
                      </PanelLink>
                    </li>
                  )
                })}
              </ul>
            )}
          </Section>

          <Section label="Navigate">
            <ul className="flex flex-col">
              <li>
                <PanelLink to="/">Shop</PanelLink>
              </li>
              <li>
                <PanelLink to="/orders">Orders</PanelLink>
              </li>
              <li>
                <PanelLink to="/about">About</PanelLink>
              </li>
              <li>
                <PanelLink to="/contact">Contact</PanelLink>
              </li>
            </ul>
          </Section>

          <Section label="Theme">
            <ThemeToggle />
          </Section>
        </div>

        <footer className="border-t border-rule px-8 py-6 flex flex-col gap-2">
          {isAuthed ? (
            <>
              <div className="mb-2">
                {name && <p className="text-sm text-ink truncate">{name}</p>}
                {email && (
                  <p className="text-[0.7rem] text-ink-faint truncate">{email}</p>
                )}
              </div>
              <PanelLink to="/account">Account</PanelLink>
              <PanelButton onClick={handleLogout}>Sign out</PanelButton>
            </>
          ) : (
            <>
              <PanelLink to="/register">Register</PanelLink>
              <PanelLink to="/login">Sign in</PanelLink>
            </>
          )}
        </footer>
      </aside>
    </div>,
    document.body,
  )
}

function Section({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h3 className="uc-tight text-xs text-ink-faint mb-3">{label}</h3>
      {children}
    </section>
  )
}

function PanelLink({
  to,
  active = false,
  children,
}: {
  to: string
  active?: boolean
  children: React.ReactNode
}) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`block py-2.5 text-lg transition-colors ${
        active ? 'text-ink font-medium' : 'text-ink-soft hover:text-ink'
      }`}
    >
      {children}
    </Link>
  )
}

function PanelButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full text-left py-2.5 text-lg text-ink-soft hover:text-ink transition-colors cursor-pointer"
    >
      {children}
    </button>
  )
}
