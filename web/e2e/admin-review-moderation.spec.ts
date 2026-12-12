import { test, expect, type Page, type Response } from '@playwright/test'
import { adminApiToken, loginAsAdmin } from './support/admin'

// Reviews are auto-approved on submission, so moderation here is hide / re-approve.
// The tests restore whatever they hide, so seed data is left as it was found.
//
// One login is shared and only client-side navigation follows it: every full
// page load calls /auth/refresh, which shares the auth rate-limit bucket
// (burst 8, 1 per 5s) with login.

// Matches ADMIN_REVIEWS_PAGE_SIZE in src/lib/api.ts.
const PAGE_SIZE = 20

const isStatusPatch = (r: Response) =>
  r.request().method() === 'PATCH' && /\/api\/v1\/admin\/reviews\/[^/]+$/.test(r.url())

async function expectStorefrontReviewCount(page: Page, n: number) {
  await expect(page).toHaveURL(/\/product\//)
  const reviews = page.getByRole('region', { name: 'Customer reviews' })
  if (n === 0) {
    await expect(reviews.getByText(/^No reviews yet\./)).toBeVisible()
  } else {
    // Shown in both the rating summary and the list header.
    await expect(reviews.getByText(new RegExp(`^${n} reviews?$`)).first()).toBeVisible()
  }
}

test.describe.serial('admin review moderation', () => {
  let page: Page

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage()
    await loginAsAdmin(page)
    await page.getByRole('link', { name: 'Admin', exact: true }).click()
  })

  test.afterAll(async () => {
    await page.close()
  })

  test('hiding a review takes it off the storefront until it is re-approved', async ({ request }) => {
    let reviewId: string | null = null
    let restored = false

    try {
      await page.getByRole('link', { name: 'Reviews', exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Reviews' })).toBeVisible()

      // Approved is the default filter, newest first.
      const items = page.getByRole('main').getByRole('listitem')
      const target = items.filter({ has: page.getByRole('button', { name: 'Hide' }) }).first()
      const productId = (await target.getByRole('link').getAttribute('href'))?.split('/').pop()
      const targetId = await target.getAttribute('data-review-id')
      if (!productId || !targetId) throw new Error('first approved review has no product link or review id')
      // By id, not by product: the same product can have other hidden reviews.
      const itemFor = () => page.getByRole('main').locator(`li[data-review-id="${targetId}"]`)

      const publicList = await request.get(`/api/v1/products/${productId}/reviews`)
      expect(publicList.ok()).toBeTruthy()
      const before = ((await publicList.json()) as { total: number }).total

      const [hidden] = await Promise.all([
        page.waitForResponse(isStatusPatch),
        target.getByRole('button', { name: 'Hide' }).click(),
      ])
      expect(hidden.status()).toBe(200)
      reviewId = hidden.url().split('/').pop()!
      expect(reviewId).toBe(targetId)

      await page.getByRole('button', { name: 'Hidden', exact: true }).click()
      await expect(itemFor()).toContainText('hidden')
      await itemFor().getByRole('link').click()
      await expectStorefrontReviewCount(page, before - 1)

      await page.goBack()
      await page.getByRole('button', { name: 'Hidden', exact: true }).click()
      const [approved] = await Promise.all([
        page.waitForResponse(isStatusPatch),
        itemFor().getByRole('button', { name: 'Approve' }).click(),
      ])
      expect(approved.status()).toBe(200)
      expect(approved.url()).toContain(reviewId)
      restored = true

      await page.getByRole('button', { name: 'Approved', exact: true }).click()
      await itemFor().getByRole('link').click()
      await expectStorefrontReviewCount(page, before)

      await page.goBack()
      await page.getByRole('link', { name: 'Audit', exact: true }).click()
      // Newest first: the approve, then the hide, from this run.
      const rows = page.getByRole('table').locator('tbody tr')
      for (const i of [0, 1]) {
        const cells = rows.nth(i).getByRole('cell')
        await expect(cells.nth(2)).toHaveText('PATCH')
        await expect(cells.nth(3)).toHaveText(`/api/v1/admin/reviews/${reviewId}`)
        await expect(cells.nth(4)).toHaveText('200')
      }
    } finally {
      if (reviewId && !restored) {
        const token = await adminApiToken(request)
        const res = await request.patch(`/api/v1/admin/reviews/${reviewId}`, {
          headers: { Authorization: `Bearer ${token}` },
          data: { status: 'approved' },
        })
        expect(res.ok(), `restoring review ${reviewId} failed; re-approve it in Admin > Reviews > Hidden`).toBe(true)
      }
    }
  })

  test('every review is reachable by page and delete asks first', async () => {
    await page.getByRole('link', { name: 'Reviews', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Approved', pressed: true })).toBeVisible()

    const items = page.getByRole('main').getByRole('listitem')
    const pager = page.getByRole('navigation', { name: 'Pagination' })
    const total = Number((await page.getByText(/^\d+ total$/).innerText()).split(' ')[0])
    expect(total).toBeGreaterThan(PAGE_SIZE)
    await expect(items).toHaveCount(PAGE_SIZE)

    const lastPage = Math.ceil(total / PAGE_SIZE)
    await pager.getByRole('button', { name: String(lastPage), exact: true }).click()
    await expect(pager.getByRole('button', { name: String(lastPage), exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(items).toHaveCount(total - (lastPage - 1) * PAGE_SIZE)

    const deletes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'DELETE') deletes.push(r.url())
    })
    const first = items.first()
    const before = (await first.textContent()) ?? ''
    page.once('dialog', async (d) => {
      expect(d.type()).toBe('confirm')
      expect(d.message()).toContain('cannot be undone')
      await d.dismiss()
    })
    await first.getByRole('button', { name: 'Delete' }).click()
    await expect(first).toHaveText(before)
    expect(deletes).toEqual([])
  })
})
