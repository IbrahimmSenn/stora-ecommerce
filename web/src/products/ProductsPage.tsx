import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, ApiError } from '../lib/api'
import type { Brand, Category, ProductListItem } from '../lib/api'
import { useCart } from '../cart/useCart'
import { Page } from '../components/Page'
import { Masthead } from '../components/Masthead'
import {
  LayoutGrid,
  List as ListIcon,
  SlidersHorizontal,
} from '../components/icons'
import { Pager } from '../components/Pager'
import { useToast } from '../components/useToast'
import { Seo } from '../components/Seo'
import { ProductCard } from './ProductCard'
import { HomeSections } from './HomeSections'
import { ProductGridSkeleton } from '../components/Skeleton'
import { fitMetaDescription } from '../lib/meta'

const PAGE_SIZE = 24

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Featured' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'rating', label: 'Top rated' },
  { value: 'discount', label: 'Biggest discount' },
]

const RATING_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Any rating' },
  { value: '4', label: '4 stars & up' },
  { value: '3', label: '3 stars & up' },
  { value: '2', label: '2 stars & up' },
]

type Mode =
  | { kind: 'all' }
  | { kind: 'category'; category: Category }
  | { kind: 'search'; query: string }

export function ProductsPage() {
  const { slug } = useParams<{ slug?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const rawQuery = searchParams.get('q')?.trim() ?? ''

  // Filter / sort / paging state lives in the URL so it's shareable and
  // survives the back button.
  const sort = searchParams.get('sort') ?? ''
  const brand = searchParams.get('brand') ?? ''
  const catFilter = searchParams.get('cat') ?? ''
  const minParam = searchParams.get('min') ?? ''
  const maxParam = searchParams.get('max') ?? ''
  const rating = searchParams.get('rating') ?? ''
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const view: 'grid' | 'list' = searchParams.get('view') === 'list' ? 'list' : 'grid'

  const { addItem } = useCart()
  const { show: showToast } = useToast()
  const [products, setProducts] = useState<ProductListItem[]>([])
  const [total, setTotal] = useState(0)
  const [category, setCategory] = useState<Category | null>(null)
  const [brands, setBrands] = useState<Brand[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [showFilters, setShowFilters] = useState(false)

  const updateParams = useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams)
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === '') next.delete(k)
        else next.set(k, v)
      }
      if (resetPage && !('page' in updates)) next.delete('page')
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  // Filter selects are populated from the catalogue's brands + top-level
  // categories. Fetched once; failures just leave the filter empty.
  useEffect(() => {
    let cancelled = false
    Promise.allSettled([api.listBrands(), api.listCategories()]).then(([b, c]) => {
      if (cancelled) return
      if (b.status === 'fulfilled') setBrands(b.value)
      if (c.status === 'fulfilled') setCategories(c.value)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    setError(null)
    setNotFound(false)

    async function run() {
      try {
        let categoryId: string | undefined
        if (slug) {
          const cat = await api.getCategoryBySlug(slug)
          if (cancelled) return
          setCategory(cat)
          categoryId = cat.id
        } else {
          setCategory(null)
          categoryId = catFilter || undefined
        }
        const res = await api.listProducts({
          categoryId,
          q: rawQuery || undefined,
          page,
          pageSize: PAGE_SIZE,
          sort: sort || undefined,
          brandId: brand || undefined,
          minPrice: minParam ? Math.round(parseFloat(minParam) * 100) : undefined,
          maxPrice: maxParam ? Math.round(parseFloat(maxParam) * 100) : undefined,
          minRating: rating ? parseInt(rating, 10) : undefined,
        })
        if (cancelled) return
        setProducts(res.products)
        setTotal(res.total)
      } catch (e) {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 404 && slug) {
          setNotFound(true)
        } else {
          setError(e instanceof Error ? e.message : 'Failed to load products.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [slug, rawQuery, page, sort, brand, catFilter, minParam, maxParam, rating])

  const activeFilters = [brand, catFilter, minParam, maxParam, rating].filter(Boolean).length
  const pristineHome =
    !slug && !rawQuery && page === 1 && !sort && activeFilters === 0

  const mode: Mode = slug && category
    ? { kind: 'category', category }
    : rawQuery
      ? { kind: 'search', query: rawQuery }
      : { kind: 'all' }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  function goToPage(p: number) {
    updateParams({ page: p <= 1 ? null : String(p) }, false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function clearFilters() {
    updateParams({ brand: null, cat: null, min: null, max: null, rating: null })
  }

  // Keeps long queries inside the ~60-character title budget.
  const shorten = (q: string, max: number) => {
    const chars = Array.from(q) // code points, so an emoji is never cut in half
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : q
  }

  const seo =
    mode.kind === 'category' ? (
      <Seo
        title={mode.category.name}
        description={fitMetaDescription(
          `Shop ${mode.category.name.toLowerCase()} at Stora. Compare top brands, read real customer reviews and find daily deals, with free shipping offers and secure checkout on all orders.`,
        )}
      />
    ) : mode.kind === 'search' ? (
      <Seo
        title={`Results for “${shorten(mode.query, 30)}”`}
        description={fitMetaDescription(
          `Search results for “${shorten(mode.query, 30)}” at Stora. Compare products and prices, read real customer reviews, filter by brand, price and rating, and check out securely.`,
        )}
      />
    ) : (
      <Seo
        title="Electronics, Furniture, Shoes & More"
        description="Shop electronics, furniture, beauty, shoes and more at Stora. Thousands of products with real customer reviews, daily deals, free shipping and secure checkout."
      />
    )

  async function handleAdd(product: ProductListItem) {
    setBusyId(product.id)
    try {
      await addItem(product.id, 1)
      showToast(`${product.name} added to cart.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add to cart.')
    } finally {
      setBusyId(null)
    }
  }

  if (notFound) {
    return (
      <Page>
        <Seo
          title="Category not found"
          description="We couldn’t find that category at Stora. It may have been renamed or removed. Browse all of our categories or search the shop to find the products you want."
          noindex
        />
        <Masthead eyebrow="Category" title="Category not found" />
        <p className="text-sm text-ink-soft">
          That category doesn't exist.{' '}
          <Link
            to="/"
            className="text-ink underline underline-offset-4 decoration-rule-strong hover:decoration-accent hover:text-accent transition-colors"
          >
            Browse all products
          </Link>
        </p>
      </Page>
    )
  }

  const countLabel = mode.kind === 'search' ? (total === 1 ? 'result' : 'results') : (total === 1 ? 'product' : 'products')
  const mastheadContent =
    mode.kind === 'category' ? (
      <Masthead
        eyebrow="Category"
        title={mode.category.name}
        caption={loading ? undefined : (
          <><span className="tnum">{total}</span> {countLabel} in {mode.category.name.toLowerCase()}</>
        )}
      />
    ) : mode.kind === 'search' ? (
      <Masthead
        eyebrow="Search results"
        title={<>Results for &ldquo;{mode.query}&rdquo;</>}
        caption={loading ? undefined : total === 0 ? <>No results found</> : (
          <><span className="tnum">{total}</span> {countLabel}</>
        )}
      />
    ) : (
      <Masthead
        title="All products"
        caption={loading ? undefined : (<><span className="tnum">{total}</span> {countLabel}</>)}
      />
    )

  return (
    <Page>
      {pristineHome && <HomeSections busyId={busyId} onAdd={handleAdd} />}

      {seo}
      {mastheadContent}

      {/* Controls: filters toggle, sort, grid/list view */}
      <div className="flex flex-wrap items-center gap-3 border-y border-rule py-3 mb-6">
        <button
          type="button"
          onClick={() => setShowFilters((s) => !s)}
          aria-expanded={showFilters}
          className="inline-flex items-center gap-2 text-sm text-ink-soft hover:text-ink transition-colors cursor-pointer"
        >
          <SlidersHorizontal size={16} strokeWidth={1.5} aria-hidden />
          Filters
          {activeFilters > 0 && (
            <span className="tnum inline-flex h-5 min-w-5 items-center justify-center bg-accent px-1 text-[0.7rem] text-on-accent">
              {activeFilters}
            </span>
          )}
        </button>

        <div className="ms-auto flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <span className="uc-tight text-[0.7rem] text-ink-faint">Sort</span>
            <select
              value={sort}
              onChange={(e) => updateParams({ sort: e.target.value || null })}
              className="bg-raised border border-rule px-2 py-1.5 text-ink cursor-pointer focus:border-accent outline-none"
              style={{ borderRadius: 0 }}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>

          <div className="flex items-center border border-rule" role="group" aria-label="View">
            <button
              type="button"
              onClick={() => updateParams({ view: null }, false)}
              aria-pressed={view === 'grid'}
              aria-label="Grid view"
              className={`inline-flex h-8 w-8 items-center justify-center cursor-pointer transition-colors [--focus-ring:currentColor] focus-visible:-outline-offset-4 ${view === 'grid' ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}
            >
              <LayoutGrid size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => updateParams({ view: 'list' }, false)}
              aria-pressed={view === 'list'}
              aria-label="List view"
              className={`inline-flex h-8 w-8 items-center justify-center cursor-pointer transition-colors [--focus-ring:currentColor] focus-visible:-outline-offset-4 ${view === 'list' ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}
            >
              <ListIcon size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {showFilters && (
        <FilterPanel
          brands={brands}
          categories={categories}
          showCategory={mode.kind !== 'category'}
          brand={brand}
          cat={catFilter}
          min={minParam}
          max={maxParam}
          rating={rating}
          activeFilters={activeFilters}
          onChange={updateParams}
          onClear={clearFilters}
        />
      )}

      {error && <p className="text-sm text-accent mb-6" role="alert">{error}</p>}

      {loading ? (
        <ProductGridSkeleton count={12} />
      ) : products.length === 0 ? (
        <p className="text-sm text-ink-soft">
          No products match these filters.{' '}
          {activeFilters > 0 && (
            <button type="button" onClick={clearFilters} className="text-ink underline underline-offset-4 decoration-rule-strong hover:decoration-accent hover:text-accent transition-colors cursor-pointer">
              Clear filters
            </button>
          )}
        </p>
      ) : view === 'list' ? (
        <div className="flex flex-col gap-3">
          {products.map((p) => (
            <ProductCard key={p.id} variant="list" product={p} busy={busyId === p.id} onAdd={() => handleAdd(p)} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-5">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} busy={busyId === p.id} onAdd={() => handleAdd(p)} />
          ))}
        </div>
      )}

      {!loading && totalPages > 1 && (
        <Pager page={page} totalPages={totalPages} onGo={goToPage} />
      )}
    </Page>
  )
}

function FilterPanel({
  brands,
  categories,
  showCategory,
  brand,
  cat,
  min,
  max,
  rating,
  activeFilters,
  onChange,
  onClear,
}: {
  brands: Brand[]
  categories: Category[]
  showCategory: boolean
  brand: string
  cat: string
  min: string
  max: string
  rating: string
  activeFilters: number
  onChange: (updates: Record<string, string | null>) => void
  onClear: () => void
}) {
  const [minInput, setMinInput] = useState(min)
  const [maxInput, setMaxInput] = useState(max)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMinInput(min)
    setMaxInput(max)
  }, [min, max])

  function applyPrice(e: React.FormEvent) {
    e.preventDefault()
    onChange({ min: minInput || null, max: maxInput || null })
  }

  return (
    <div className="border border-rule bg-raised p-4 mb-6 flex flex-wrap items-end gap-x-6 gap-y-4">
      {showCategory && (
        <label className="flex flex-col gap-1.5">
          <span className="uc-tight text-[0.7rem] text-ink-faint">Category</span>
          <select
            value={cat}
            onChange={(e) => onChange({ cat: e.target.value || null })}
            className="bg-surface border border-rule px-2 py-1.5 text-sm text-ink cursor-pointer focus:border-accent outline-none min-w-[10rem]"
            style={{ borderRadius: 0 }}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="uc-tight text-[0.7rem] text-ink-faint">Brand</span>
        <select
          value={brand}
          onChange={(e) => onChange({ brand: e.target.value || null })}
          className="bg-surface border border-rule px-2 py-1.5 text-sm text-ink cursor-pointer focus:border-accent outline-none min-w-[10rem]"
          style={{ borderRadius: 0 }}
        >
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="uc-tight text-[0.7rem] text-ink-faint">Rating</span>
        <select
          value={rating}
          onChange={(e) => onChange({ rating: e.target.value || null })}
          className="bg-surface border border-rule px-2 py-1.5 text-sm text-ink cursor-pointer focus:border-accent outline-none"
          style={{ borderRadius: 0 }}
        >
          {RATING_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      <form onSubmit={applyPrice} className="flex items-end gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="uc-tight text-[0.7rem] text-ink-faint">Min $</span>
          <input
            type="number"
            min="0"
            inputMode="decimal"
            value={minInput}
            onChange={(e) => setMinInput(e.target.value)}
            onBlur={applyPrice}
            className="bg-surface border border-rule px-2 py-1.5 text-sm text-ink w-20 focus:border-accent outline-none"
            style={{ borderRadius: 0 }}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="uc-tight text-[0.7rem] text-ink-faint">Max $</span>
          <input
            type="number"
            min="0"
            inputMode="decimal"
            value={maxInput}
            onChange={(e) => setMaxInput(e.target.value)}
            onBlur={applyPrice}
            className="bg-surface border border-rule px-2 py-1.5 text-sm text-ink w-20 focus:border-accent outline-none"
            style={{ borderRadius: 0 }}
          />
        </label>
        <button type="submit" className="border border-rule px-3 py-1.5 text-sm text-ink-soft hover:border-ink hover:text-ink transition-colors cursor-pointer">
          Apply
        </button>
      </form>

      {activeFilters > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="text-sm text-ink-soft hover:text-accent underline underline-offset-4 cursor-pointer ms-auto"
        >
          Clear all
        </button>
      )}
    </div>
  )
}
