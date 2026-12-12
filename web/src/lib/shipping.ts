import type { DeliveryOption } from './api'

type Rate = Pick<DeliveryOption, 'price_cents' | 'free_over_cents'>

// Same rule as orders.shippingCost on the server, which is what gets charged;
// this only lets the cart and checkout show the matching figure.
export function shippingCost(rate: Rate, subtotalCents: number): number {
  const freeOver = rate.free_over_cents
  return freeOver != null && freeOver > 0 && subtotalCents >= freeOver ? 0 : rate.price_cents
}

/** The active option that turns free soonest, or null if none ever does. */
export function freeShippingOffer(options: DeliveryOption[]): DeliveryOption | null {
  let best: DeliveryOption | null = null
  for (const o of options) {
    if (!o.active || o.free_over_cents == null || o.free_over_cents <= 0) continue
    if (!best || o.free_over_cents < (best.free_over_cents ?? Infinity)) best = o
  }
  return best
}
