import { describe, expect, it } from 'vitest'
import { discountPercent, formatPrice } from './api'

describe('formatPrice', () => {
  it('formats cents as dollars with two decimals', () => {
    expect(formatPrice(0)).toBe('$0.00')
    expect(formatPrice(1999)).toBe('$19.99')
    expect(formatPrice(500)).toBe('$5.00')
  })

  it('groups thousands so large prices stay readable', () => {
    expect(formatPrice(3699999)).toBe('$36,999.99')
  })
})

describe('discountPercent', () => {
  it('rounds the saving to a whole percent', () => {
    expect(discountPercent(7999, 5999)).toBe(25)
  })

  it('returns null when there is no real discount', () => {
    expect(discountPercent(5000)).toBeNull()
    expect(discountPercent(5000, 0)).toBeNull()
    expect(discountPercent(5000, 5000)).toBeNull()
    expect(discountPercent(5000, 6000)).toBeNull()
  })
})
