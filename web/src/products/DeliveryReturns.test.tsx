import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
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
const express: DeliveryOption = {
  ...standard,
  id: 'exp',
  code: 'express',
  label: 'Express',
  price_cents: 1500,
  free_over_cents: null,
  eta_label: '1–2 business days',
  sort_order: 2,
}

// The options request is cached per page load, so each test gets a fresh module.
async function renderBlock(options: Promise<DeliveryOption[]>) {
  vi.resetModules()
  const { api: freshApi } = await import('../lib/api')
  vi.spyOn(freshApi, 'listDeliveryOptions').mockReturnValue(options)
  const { DeliveryReturns } = await import('./DeliveryReturns')
  return render(
    <MemoryRouter>
      <DeliveryReturns />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DeliveryReturns', () => {
  it('lists each active option with its time and price', async () => {
    await renderBlock(Promise.resolve([standard, express, { ...express, id: 'off', label: 'Courier', active: false }]))
    expect(await screen.findByText('$5.00 · free on orders from $50.00')).toBeInTheDocument()
    expect(screen.getByText('$15.00')).toBeInTheDocument()
    expect(screen.getByText(', 1–2 business days')).toBeInTheDocument()
    expect(screen.queryByText('Courier')).not.toBeInTheDocument()
  })

  it('shows a zero-price option as free without a threshold', async () => {
    await renderBlock(Promise.resolve([{ ...standard, price_cents: 0 }]))
    expect(await screen.findByText('Free')).toBeInTheDocument()
  })

  it('falls back to the checkout line when options fail to load', async () => {
    await renderBlock(Promise.reject(new Error('network down')))
    expect(await screen.findByText('Shipping calculated at checkout.')).toBeInTheDocument()
  })

  it('points returns at customer support', async () => {
    await renderBlock(Promise.resolve([standard]))
    expect(screen.getByRole('link', { name: 'customer support' })).toHaveAttribute('href', '/contact')
  })
})
