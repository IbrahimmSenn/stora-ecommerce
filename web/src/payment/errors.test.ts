import { describe, expect, it } from 'vitest'
import type { StripeError } from '@stripe/stripe-js'
import { ApiError } from '../lib/api'
import { mapPaymentError, mapStripeError } from './errors'

const stripeError = (fields: Partial<StripeError>) => ({ type: 'card_error', ...fields }) as StripeError

describe('mapStripeError', () => {
  it.each([
    [{ code: 'card_declined', decline_code: 'insufficient_funds' }, /insufficient funds/],
    [{ code: 'expired_card' }, /has expired/],
    [{ code: 'incomplete_number' }, /card number is invalid/],
    [{ code: 'incorrect_cvc' }, /security code \(CVC\)/],
    [{ code: 'processing_error' }, /could not process/],
  ])('gives specific advice for %o', (fields, expected) => {
    expect(mapStripeError(stripeError(fields))).toMatch(expected)
  })

  it("passes Stripe's own wording through for other declines", () => {
    const message = 'Your card does not support this type of purchase.'
    expect(mapStripeError(stripeError({ code: 'card_declined', message }))).toBe(message)
  })
})

describe('mapPaymentError', () => {
  it('reports a lost connection as a network problem, not a decline', () => {
    expect(mapPaymentError(new TypeError('Failed to fetch'))).toMatch(/^Network error/)
  })

  it('treats a 502-504 from the API as a gateway timeout', () => {
    expect(mapPaymentError(new ApiError(504, 'upstream timeout'))).toMatch(/timed out/)
  })

  it("shows the server's message for other API errors", () => {
    expect(mapPaymentError(new ApiError(409, 'Only 2 left in stock.'))).toBe('Only 2 left in stock.')
  })
})
