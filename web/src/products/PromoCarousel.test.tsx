import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { PromoCarousel } from './PromoCarousel'
import type { ProductListItem } from '../lib/api'

const product = (n: number): ProductListItem => ({
  id: `p${n}`,
  name: `Deal ${n}`,
  price: 10000,
  sale_price: 8000,
  stock_quantity: 5,
  avg_rating: 0,
  review_count: 0,
})

const shown = () =>
  screen.getAllByRole('group', { hidden: true }).find((g) => !g.hasAttribute('inert'))?.getAttribute('aria-label')

function renderCarousel() {
  render(
    <MemoryRouter>
      <PromoCarousel products={[product(1), product(2), product(3)]} />
    </MemoryRouter>,
  )
}

describe('PromoCarousel', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('keeps hidden slides out of the tab order', () => {
    renderCarousel()
    const slides = screen.getAllByRole('group', { hidden: true })
    expect(slides.map((s) => s.hasAttribute('inert'))).toEqual([false, true, true])
    expect(screen.getAllByRole('link', { name: 'Shop now' })).toHaveLength(1)
  })

  it('holds rotation while focus is in a slide, and resumes when it leaves', () => {
    renderCarousel()
    act(() => screen.getByRole('link', { name: 'Shop now' }).focus())
    act(() => vi.advanceTimersByTime(12000))
    expect(shown()).toBe('1 of 3')

    act(() => screen.getByRole('button', { name: 'Next deal' }).focus())
    act(() => vi.advanceTimersByTime(5000))
    expect(shown()).toBe('2 of 3')
  })

  it('holds rotation under a mouse but not after a touch', () => {
    renderCarousel()
    const banner = screen.getByRole('region', { name: 'Featured deals' })
    fireEvent.pointerEnter(banner, { pointerType: 'mouse' })
    act(() => vi.advanceTimersByTime(12000))
    expect(shown()).toBe('1 of 3')

    fireEvent.pointerLeave(banner, { pointerType: 'mouse' })
    fireEvent.pointerEnter(banner, { pointerType: 'touch' })
    act(() => vi.advanceTimersByTime(5000))
    expect(shown()).toBe('2 of 3')
  })
})
