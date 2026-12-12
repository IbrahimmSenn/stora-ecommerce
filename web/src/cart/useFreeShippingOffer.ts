import { useEffect, useState } from 'react'
import { api, type DeliveryOption } from '../lib/api'
import { freeShippingOffer } from '../lib/shipping'

let optionsRequest: Promise<DeliveryOption[]> | null = null

// Options change rarely (admin only), so one request per page load is enough
// for every cart view and product page that shows them.
export function forgetDeliveryOptions() {
  optionsRequest = null
}

function loadDeliveryOptions(): Promise<DeliveryOption[]> {
  optionsRequest ??= api.listDeliveryOptions().catch((err) => {
    optionsRequest = null
    throw err
  })
  return optionsRequest
}

type DeliveryOptionsState = { options: DeliveryOption[]; loading: boolean }

/** Active delivery options in display order; empty once loaded if the request failed. */
export function useDeliveryOptions(): DeliveryOptionsState {
  const [state, setState] = useState<DeliveryOptionsState>({ options: [], loading: true })
  useEffect(() => {
    let cancelled = false
    loadDeliveryOptions()
      .then((options) => {
        if (!cancelled) setState({ options: options.filter((o) => o.active), loading: false })
      })
      // Without options the cart and product page fall back to "Shipping
      // calculated at checkout", and checkout reports its own load error.
      .catch(() => {
        if (!cancelled) setState({ options: [], loading: false })
      })
    return () => {
      cancelled = true
    }
  }, [])
  return state
}

/** The delivery option that becomes free soonest; null while loading or if none does. */
export function useFreeShippingOffer(): DeliveryOption | null {
  return freeShippingOffer(useDeliveryOptions().options)
}
