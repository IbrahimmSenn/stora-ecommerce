import { ChevronLeft, ChevronRight } from './icons'

const SIBLINGS = 2

export function Pager({ page, totalPages, onGo }: { page: number; totalPages: number; onGo: (p: number) => void }) {
  const start = Math.max(1, page - SIBLINGS)
  const end = Math.min(totalPages, page + SIBLINGS)
  const pages: number[] = []
  for (let i = start; i <= end; i++) pages.push(i)

  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-1 mt-10">
      <button
        type="button"
        onClick={() => onGo(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
        className="inline-flex h-9 w-9 items-center justify-center border border-rule text-ink-soft hover:border-ink hover:text-ink transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
      </button>

      {start > 1 && (
        <>
          <PageButton n={1} current={page} onGo={onGo} />
          {start > 2 && <span className="px-1 text-ink-faint">…</span>}
        </>
      )}

      {pages.map((p) => (
        <PageButton key={p} n={p} current={page} onGo={onGo} />
      ))}

      {end < totalPages && (
        <>
          {end < totalPages - 1 && <span className="px-1 text-ink-faint">…</span>}
          <PageButton n={totalPages} current={page} onGo={onGo} />
        </>
      )}

      <button
        type="button"
        onClick={() => onGo(page + 1)}
        disabled={page >= totalPages}
        aria-label="Next page"
        className="inline-flex h-9 w-9 items-center justify-center border border-rule text-ink-soft hover:border-ink hover:text-ink transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
      </button>
    </nav>
  )
}

function PageButton({ n, current, onGo }: { n: number; current: number; onGo: (p: number) => void }) {
  const active = n === current
  return (
    <button
      type="button"
      onClick={() => onGo(n)}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex h-9 min-w-9 items-center justify-center border px-2 tnum text-sm transition-colors cursor-pointer ${
        active ? 'border-ink bg-ink text-surface' : 'border-rule text-ink-soft hover:border-ink hover:text-ink'
      }`}
    >
      {n}
    </button>
  )
}
