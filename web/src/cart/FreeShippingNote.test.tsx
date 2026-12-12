import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { DeliveryOption } from '../lib/api'

const standard: DeliveryOption = {
  id: 'std',
  code: 'standard',
  label: 'Standard',
  price_cents: 500,
  free_over_cents: 5000,
  eta_label: '5–7 business days',
  sort_order: 1,
  active: true,
}

// The hook caches the options request per page load, so each test gets a
// fresh copy of the module.
async function renderNote(subtotalCents: number, options: Promise<DeliveryOption[]>) {
  vi.resetModules()
  const { api: freshApi } = await import('../lib/api')
  vi.spyOn(freshApi, 'listDeliveryOptions').mockReturnValue(options)
  const { FreeShippingNote } = await import('./FreeShippingNote')
  return render(<FreeShippingNote subtotalCents={subtotalCents} showProgress />)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('FreeShippingNote', () => {
  it('tells the shopper how much is left to reach free shipping', async () => {
    await renderNote(1499, Promise.resolve([standard]))
    expect(await screen.findByText(/more for free standard shipping\./)).toHaveTextContent(
      'Add $35.01 more for free standard shipping.',
    )
  })

  it('confirms free shipping from exactly the threshold', async () => {
    await renderNote(5000, Promise.resolve([standard]))
    expect(await screen.findByText('Your order qualifies for free standard shipping.')).toBeInTheDocument()
  })

  it('fills the bar in proportion to the subtotal', async () => {
    const { container } = await renderNote(2500, Promise.resolve([standard]))
    await screen.findByText(/more for free/)
    const fill = container.querySelector('[aria-hidden] > div') as HTMLElement
    expect(fill.style.transform).toBe('scaleX(0.5)')
  })

  it('falls back to the generic line when options fail to load', async () => {
    await renderNote(1499, Promise.reject(new Error('network down')))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByText('Shipping calculated at checkout.')).toBeInTheDocument()
    expect(screen.queryByText(/free/i)).not.toBeInTheDocument()
  })

  it('falls back when no option is ever free', async () => {
    await renderNote(9999, Promise.resolve([{ ...standard, free_over_cents: null }]))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByText('Shipping calculated at checkout.')).toBeInTheDocument()
  })
  it('picks up a new threshold once an admin edit clears the cached options', async () => {
    vi.resetModules()
    const { api: freshApi } = await import('../lib/api')
    const list = vi
      .spyOn(freshApi, 'listDeliveryOptions')
      .mockResolvedValueOnce([standard])
      .mockResolvedValueOnce([{ ...standard, free_over_cents: 7500 }])
    const { FreeShippingNote } = await import('./FreeShippingNote')
    const { forgetDeliveryOptions } = await import('./useFreeShippingOffer')

    const first = render(<FreeShippingNote subtotalCents={6000} />)
    expect(await screen.findByText('Your order qualifies for free standard shipping.')).toBeInTheDocument()
    first.unmount()

    forgetDeliveryOptions()
    render(<FreeShippingNote subtotalCents={6000} />)
    expect(await screen.findByText(/more for free standard shipping\./)).toHaveTextContent(
      'Add $15.00 more for free standard shipping.',
    )
    expect(list).toHaveBeenCalledTimes(2)
  })
})

