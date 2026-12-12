import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ToastProvider } from './ToastProvider'
import { useToast } from './useToast'

function Trigger({ text }: { text: string }) {
  const { show } = useToast()
  return <button onClick={() => show(text)}>show {text}</button>
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ToastProvider', () => {
  it('announces the message and dismisses it after three seconds', () => {
    render(
      <ToastProvider>
        <Trigger text="Added to cart" />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'show Added to cart' }))
    expect(screen.getByRole('status')).toHaveTextContent('Added to cart')

    act(() => vi.advanceTimersByTime(2999))
    expect(screen.getByRole('status')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('a newer message replaces the old one and restarts the timer', () => {
    render(
      <ToastProvider>
        <Trigger text="First" />
        <Trigger text="Second" />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'show First' }))
    act(() => vi.advanceTimersByTime(2000))
    fireEvent.click(screen.getByRole('button', { name: 'show Second' }))

    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByRole('status')).toHaveTextContent('Second')
    expect(screen.getByRole('status')).not.toHaveTextContent('First')
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
