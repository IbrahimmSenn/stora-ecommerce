import { formatPrice } from '../lib/api'
import { useFreeShippingOffer } from './useFreeShippingOffer'

type Props = {
  subtotalCents: number
  /** Adds a bar under the text that fills toward the threshold. */
  showProgress?: boolean
  className?: string
}

export function FreeShippingNote({ subtotalCents, showProgress = false, className = '' }: Props) {
  const offer = useFreeShippingOffer()
  const threshold = offer?.free_over_cents ?? null
  const gap = threshold == null ? null : threshold - subtotalCents
  const qualified = gap != null && gap <= 0
  const label = offer?.label.toLowerCase() ?? ''

  return (
    <div className={className}>
      <p aria-live="polite" className={`text-xs ${qualified ? 'text-positive' : 'text-ink-soft'}`}>
        {gap == null ? (
          'Shipping calculated at checkout.'
        ) : qualified ? (
          `Your order qualifies for free ${label} shipping.`
        ) : (
          <>
            Add <span className="tnum text-ink">{formatPrice(gap)}</span> more for free {label} shipping.
          </>
        )}
      </p>
      {showProgress && threshold != null && (
        // The sentence above carries the information; the bar is decoration.
        <div aria-hidden className="mt-2 h-1.5 rounded-full bg-rule overflow-hidden">
          <div
            className={`h-full rounded-full origin-left transition-transform duration-500 ease-[var(--ease-out-quart)] motion-reduce:transition-none ${
              qualified ? 'bg-positive' : 'bg-primary'
            }`}
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, subtotalCents / threshold))})` }}
          />
        </div>
      )}
    </div>
  )
}
