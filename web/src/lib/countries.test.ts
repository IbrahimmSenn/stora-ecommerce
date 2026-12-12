import { describe, expect, it } from 'vitest'
import goSource from '../../../internal/orders/countries.go?raw'
import { COUNTRIES, countryName, isCountryCode } from './countries'

describe('countries', () => {
  it('offers exactly the codes the checkout API accepts', () => {
    const backend = [...goSource.matchAll(/"([A-Z]{2})": \{\}/g)].map((m) => m[1]).sort()
    expect(backend.length).toBeGreaterThan(200)
    expect(COUNTRIES.map((c) => c.code).sort()).toEqual(backend)
  })

  it('lists countries by name for the picker', () => {
    const names = COUNTRIES.map((c) => c.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    expect(COUNTRIES.find((c) => c.code === 'EE')?.name).toBe('Estonia')
  })

  it('accepts known codes in any case and rejects unknown ones', () => {
    expect(isCountryCode('gb')).toBe(true)
    expect(isCountryCode(' US ')).toBe(true)
    expect(isCountryCode('ZZ')).toBe(false)
    expect(isCountryCode('USA')).toBe(false)
  })

  it('falls back to the raw value when there is no name', () => {
    expect(countryName('FI')).toBe('Finland')
    expect(countryName('not a code')).toBe('not a code')
  })
})
