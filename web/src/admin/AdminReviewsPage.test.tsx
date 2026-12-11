import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

import { AdminReviewsPage } from './AdminReviewsPage'
import { api, type ModerationReview } from '../lib/api'

type ListResult = { reviews: ModerationReview[]; total: number }
type ListCall = { status?: string; page: number; resolve: (r: ListResult) => void }

// Every list request stays pending until the test answers it, so responses
// can be delivered out of order the way a slow network would.
let calls: ListCall[]
let finishPatch: () => void

function reviews(n: number, label: string): ModerationReview[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${label}-${i}`,
    product_id: `p-${i}`,
    product_name: `${label} product ${i}`,
    rating: 4,
    comment: `${label} comment ${i}`,
    status: 'approved',
    created_at: '2026-01-01T00:00:00Z',
  }))
}

const settle = () => act(async () => {})
const answer = (call: ListCall, result: ListResult) => act(async () => call.resolve(result))
const currentPage = () =>
  screen.getByRole('navigation', { name: 'Pagination' }).querySelector('[aria-current="page"]')?.textContent

function renderPage() {
  render(
    <MemoryRouter>
      <AdminReviewsPage />
    </MemoryRouter>,
  )
}

describe('AdminReviewsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    calls = []
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(api, 'adminListReviews').mockImplementation(
      (status, page = 1) => new Promise((resolve) => calls.push({ status, page, resolve })),
    )
    vi.spyOn(api, 'adminSetReviewStatus').mockImplementation(
      () => new Promise((resolve) => (finishPatch = () => resolve({ status: 'ok' }))),
    )
  })

  it('ignores a slow response for a filter the admin already left', async () => {
    renderPage()
    await answer(calls[0], { reviews: reviews(3, 'approved'), total: 3 })

    fireEvent.click(screen.getByRole('button', { name: 'Pending' }))
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    await settle()
    const pending = calls.find((c) => c.status === 'pending')!
    const all = calls.find((c) => c.status === undefined)!

    await answer(all, { reviews: reviews(20, 'all'), total: 99 })
    await answer(pending, { reviews: reviews(2, 'pending'), total: 2 })

    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('All')
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(screen.getByText('99')).toBeInTheDocument()
  })

  it('reloads the page the admin is on after a slow hide, not the one it started on', async () => {
    renderPage()
    await answer(calls[0], { reviews: reviews(20, 'page1'), total: 60 })

    fireEvent.click(screen.getAllByRole('button', { name: 'Hide' })[0])
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    await settle()
    await act(async () => finishPatch())

    expect(calls.map((c) => c.page)).toEqual([1, 2, 2])
    await answer(calls[1], { reviews: reviews(20, 'stale'), total: 60 })
    await answer(calls[2], { reviews: reviews(20, 'page2'), total: 59 })

    expect(currentPage()).toBe('2')
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('page2 product 0')
  })

  it('jumps straight to the new last page when the list shrinks under it', async () => {
    renderPage()
    await answer(calls[0], { reviews: reviews(20, 'p1'), total: 99 })
    fireEvent.click(screen.getByRole('button', { name: '5' }))
    await settle()
    await answer(calls[1], { reviews: reviews(19, 'p5'), total: 99 })

    fireEvent.click(screen.getAllByRole('button', { name: 'Hide' })[0])
    await act(async () => finishPatch())
    // Meanwhile another admin hid most of the list: 28 approved remain.
    await answer(calls[2], { reviews: [], total: 28 })
    await answer(calls[3], { reviews: reviews(8, 'last'), total: 28 })

    expect(calls.map((c) => c.page)).toEqual([1, 5, 5, 2])
    expect(currentPage()).toBe('2')
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
  })
})
