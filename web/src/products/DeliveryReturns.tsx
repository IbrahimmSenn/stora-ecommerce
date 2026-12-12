import { Link } from 'react-router'
import { formatPrice, type DeliveryOption } from '../lib/api'
import { useDeliveryOptions } from '../cart/useFreeShippingOffer'
import { Skeleton } from '../components/Skeleton'
import { RotateCcw, ShieldCheck, Truck } from '../components/icons'

function priceLine(o: DeliveryOption): string {
  const price = o.price_cents === 0 ? 'Free' : formatPrice(o.price_cents)
  return o.free_over_cents != null && o.price_cents > 0
    ? `${price} · free on orders from ${formatPrice(o.free_over_cents)}`
    : price
}

const iconCls = 'shrink-0 mt-0.5 text-link'

// Delivery rows come from the live options, so an admin price change shows
// here too. Returns go through support, where an admin issues the refund.
export function DeliveryReturns() {
  const { options, loading } = useDeliveryOptions()

  return (
    <section aria-labelledby="pdp-delivery-heading" className="border-t border-rule pt-5">
      <h2 id="pdp-delivery-heading" className="uc-tight text-[0.7rem] text-ink-faint">
        Delivery & returns
      </h2>
      <ul className="mt-3 flex flex-col gap-4">
        <li className="flex gap-3" aria-busy={loading || undefined}>
          <Truck size={18} strokeWidth={1.5} aria-hidden className={iconCls} />
          {loading ? (
            <div className="flex-1 space-y-2 pt-0.5">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          ) : options.length === 0 ? (
            <p className="text-sm text-ink-soft leading-snug">Shipping calculated at checkout.</p>
          ) : (
            <ul className="flex flex-col gap-2 min-w-0">
              {options.map((o) => (
                <li key={o.id}>
                  <p className="text-sm text-ink leading-snug">
                    {o.label}
                    {o.eta_label && <span className="text-ink-soft">, {o.eta_label}</span>}
                  </p>
                  <p className="text-xs text-ink-soft tnum mt-0.5">{priceLine(o)}</p>
                </li>
              ))}
            </ul>
          )}
        </li>
        <li className="flex gap-3">
          <RotateCcw size={18} strokeWidth={1.5} aria-hidden className={iconCls} />
          <div className="min-w-0">
            <p className="text-sm text-ink leading-snug">30-day returns</p>
            <p className="text-xs text-ink-soft mt-0.5">
              Start one through{' '}
              <Link to="/contact" className="text-link underline underline-offset-4 hover:text-ink">
                customer support
              </Link>
            </p>
          </div>
        </li>
        <li className="flex gap-3">
          <ShieldCheck size={18} strokeWidth={1.5} aria-hidden className={iconCls} />
          <div className="min-w-0">
            <p className="text-sm text-ink leading-snug">Secure checkout</p>
            <p className="text-xs text-ink-soft mt-0.5">Card payments handled by Stripe</p>
          </div>
        </li>
      </ul>
    </section>
  )
}
