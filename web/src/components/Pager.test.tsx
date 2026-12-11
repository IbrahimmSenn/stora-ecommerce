import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Pager } from './Pager'

const buttonLabels = () =>
  screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)

describe('Pager', () => {
  it('shows a window around the current page and keeps both ends reachable', () => {
    render(<Pager page={10} totalPages={59} onGo={vi.fn()} />)
    expect(buttonLabels()).toEqual(['Previous page', '1', '8', '9', '10', '11', '12', '59', 'Next page'])
    expect(screen.getByRole('button', { name: '10' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByText('…')).toHaveLength(2)
  })

  it('disables the arrow that would leave the range and reports the page chosen', () => {
    const onGo = vi.fn()
    render(<Pager page={1} totalPages={3} onGo={onGo} />)
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    expect(onGo.mock.calls).toEqual([[2], [3]])
  })
})
