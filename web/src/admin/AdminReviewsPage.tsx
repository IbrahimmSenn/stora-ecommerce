import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Page } from '../components/Page'
import { Masthead } from '../components/Masthead'
import { Pager } from '../components/Pager'
import { api, ApiError, ADMIN_REVIEWS_PAGE_SIZE, type ModerationReview } from '../lib/api'
import { StarRating } from '../reviews/StarRating'
import { useReducedMotion } from '../lib/motion'

const FILTERS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'hidden', label: 'Hidden' },
  { value: '', label: 'All' },
]

type Loaded = { key: string; reviews: ModerationReview[]; total: number }

export function AdminReviewsPage() {
  const [filter, setFilter] = useState('approved')
  const [page, setPage] = useState(1)
  const [reloads, setReloads] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const reducedMotion = useReducedMotion()

  // Results are tagged with the request they answer, so a slow response for a
  // previous filter or page can never replace the one on screen.
  const key = `${filter}|${page}|${reloads}`
  const current = loaded?.key === key ? loaded : null
  const currentLoadError = loadError?.key === key ? loadError.message : null
  const loading = !current && !currentLoadError
  const reviews = current?.reviews ?? []
  const total = current?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_REVIEWS_PAGE_SIZE))

  useEffect(() => {
    let cancelled = false
    api
      .adminListReviews(filter || undefined, page)
      .then((res) => {
        if (cancelled) return
        // A hide or delete emptied the last page: jump to the new last page
        // rather than showing an empty page with reviews still before it.
        const lastPage = Math.max(1, Math.ceil(res.total / ADMIN_REVIEWS_PAGE_SIZE))
        if (page > lastPage) {
          setPage(lastPage)
          return
        }
        setLoaded({ key, reviews: res.reviews, total: res.total })
      })
      .catch((e) => {
        if (cancelled) return
        setLoadError({
          key,
          message: e instanceof ApiError ? e.message : 'Could not load reviews. Check your connection and reload the page.',
        })
      })
    return () => {
      cancelled = true
    }
  }, [filter, page, key])

  function goToPage(p: number) {
    setActionError(null)
    setPage(p)
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' })
  }

  function chooseFilter(value: string) {
    setActionError(null)
    setFilter(value)
    setPage(1)
  }

  async function setStatus(id: string, status: 'approved' | 'hidden' | 'pending') {
    setActionError(null)
    setBusyId(id)
    try {
      await api.adminSetReviewStatus(id, status)
      setReloads((n) => n + 1)
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Could not update the review. Check your connection and try again.')
    } finally {
      setBusyId(null)
    }
  }

  async function remove(r: ModerationReview) {
    if (!window.confirm(`Delete this ${r.rating}-star review of “${r.product_name}”? This cannot be undone.`)) return
    setActionError(null)
    setBusyId(r.id)
    try {
      await api.adminDeleteReview(r.id)
      setReloads((n) => n + 1)
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Could not delete the review. Check your connection and try again.')
    } finally {
      setBusyId(null)
    }
  }

  const error = actionError ?? currentLoadError

  return (
    <Page width="max-w-5xl">
      <Masthead
        eyebrow="Moderation"
        title="Reviews"
        caption="Approve, hide, or remove customer reviews. Only approved reviews appear on the storefront."
      />

      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => chooseFilter(f.value)}
              className={`text-xs px-3 py-1.5 border transition-colors cursor-pointer ${
                filter === f.value
                  ? 'border-accent text-accent'
                  : 'border-rule text-ink-soft hover:border-ink hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {!loading && total > 0 && (
          <p className="uc-tight text-[0.7rem] text-ink-faint">
            <span className="tnum">{total}</span> total
          </p>
        )}
      </div>

      {error && <p className="text-sm text-accent mb-6" role="alert">{error}</p>}
      {currentLoadError ? null : loading ? (
        <p className="text-sm text-ink-soft">Loading reviews…</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-ink-faint">No reviews in this state.</p>
      ) : (
        <>
          <ul className="divide-y divide-rule">
            {reviews.map((r) => (
              <li key={r.id} data-review-id={r.id} className="py-6 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-4">
                  <StarRating value={r.rating} size={14} />
                  <span className="uc-tight text-[0.7rem] text-ink-faint">
                    {r.status}
                    <span aria-hidden className="text-rule-strong mx-2">/</span>
                    {new Date(r.created_at).toLocaleDateString()}
                  </span>
                </div>
                <Link
                  to={`/product/${r.product_id}`}
                  className="text-xs text-ink-soft hover:text-accent underline underline-offset-4 decoration-rule-strong self-start"
                >
                  {r.product_name}
                </Link>
                {r.comment && <p className="text-ink-soft leading-relaxed">{r.comment}</p>}
                <div className="flex flex-wrap gap-2">
                  {r.status !== 'approved' && (
                    <ActionBtn disabled={busyId === r.id} onClick={() => setStatus(r.id, 'approved')}>
                      Approve
                    </ActionBtn>
                  )}
                  {r.status !== 'hidden' && (
                    <ActionBtn disabled={busyId === r.id} onClick={() => setStatus(r.id, 'hidden')}>
                      Hide
                    </ActionBtn>
                  )}
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => remove(r)}
                    className="text-xs px-3 py-1.5 border border-negative text-negative hover:bg-negative hover:text-on-accent transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {totalPages > 1 && <Pager page={page} totalPages={totalPages} onGo={goToPage} />}
        </>
      )}
    </Page>
  )
}

function ActionBtn({
  children,
  disabled,
  onClick,
}: {
  children: React.ReactNode
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="text-xs px-3 py-1.5 border border-rule text-ink-soft hover:border-accent hover:text-accent transition-colors cursor-pointer disabled:opacity-40"
    >
      {children}
    </button>
  )
}
