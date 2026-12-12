import { describe, expect, it } from 'vitest'
import type { DeliveryOption } from './api'
import { freeShippingOffer, shippingCost } from './shipping'

const option = (over: Partial<DeliveryOption>): DeliveryOption => ({
  id: over.code ?? 'id',
  code: 'standard',
  label: 'Standard',
  price_cents: 500,
  free_over_cents: null,
  eta_label: '',
  sort_order: 0,
  active: true,
  ...over,
})

describe('shippingCost', () => {
  const standard = { price_cents: 500, free_over_cents: 5000 }

  it('charges the price one cent under the threshold', () => {
    expect(shippingCost(standard, 4999)).toBe(500)
  })

  it('is free from exactly the threshold', () => {
    expect(shippingCost(standard, 5000)).toBe(0)
    expect(shippingCost(standard, 12000)).toBe(0)
  })

  it('always charges when there is no threshold', () => {
    expect(shippingCost({ price_cents: 1500, free_over_cents: null }, 1_000_000)).toBe(1500)
  })
})

describe('freeShippingOffer', () => {
  it('picks the active option with the lowest threshold', () => {
    const offer = freeShippingOffer([
      option({ code: 'express', price_cents: 1500, free_over_cents: 20000 }),
      option({ code: 'standard', free_over_cents: 5000 }),
      option({ code: 'pickup', free_over_cents: 1000, active: false }),
    ])
    expect(offer?.code).toBe('standard')
  })

  it('returns null when no option is ever free', () => {
    expect(freeShippingOffer([option({}), option({ code: 'express' })])).toBeNull()
  })
})
