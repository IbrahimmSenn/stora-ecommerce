import { test, expect, type APIRequestContext, type Page } from '@playwright/test'

// Runs against the compose stack (`docker compose up --build`). The order only
// flips to paid if Stripe webhooks are forwarded:
//   stripe listen --forward-to http://localhost:8080/api/v1/webhooks/stripe
// E2E_BASE_URL=https://localhost:8443 runs it through the TLS listener instead.

const MAILHOG = process.env.E2E_MAILHOG_URL ?? 'http://localhost:8025'

type ListedProduct = {
  id: string
  name: string
  price: number
  sale_price?: number | null
  stock_quantity: number
}

// Standard delivery's seeded rate: $5.00, free from a $50.00 subtotal.
const FREE_SHIPPING_FROM = 5000

async function stockOf(request: APIRequestContext, id: string): Promise<number> {
  const res = await request.get(`/api/v1/products/${id}`)
  expect(res.ok()).toBeTruthy()
  return ((await res.json()) as { stock_quantity: number }).stock_quantity
}

// Stripe mounts several frames titled like this (Link autofill among them);
// pick the one that actually holds the card form.
async function stripeCardFrame(page: Page) {
  const frames = page.locator('iframe[title="Secure payment input frame"]')
  let index = -1
  await expect
    .poll(
      async () => {
        const n = await frames.count()
        for (let i = 0; i < n; i++) {
          const inputs = frames.nth(i).contentFrame().locator('input[name="number"]')
          if ((await inputs.count()) > 0) return (index = i)
        }
        return -1
      },
      { message: 'Stripe card frame', timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(0)
  return frames.nth(index).contentFrame()
}

for (const c of [
  { name: 'under $50 pays standard shipping', free: false, shipping: '$5.00' },
  { name: '$50 or more ships free', free: true, shipping: 'Free' },
]) {
  test(`guest checkout ${c.name}, ends paid, emailed, and destocked`, async ({ page, request }) => {
    await guestCheckout(page, request, c.free, c.shipping)
  })
}

async function guestCheckout(page: Page, request: APIRequestContext, free: boolean, shipping: string) {
  const res = await request.get('/api/v1/products?page_size=50')
  expect(res.ok()).toBeTruthy()
  const { products } = (await res.json()) as { products: ListedProduct[] }
  // Need headroom so the run doesn't sell the last unit and skew later runs.
  const product = products.find(
    (p) => p.stock_quantity > 5 && ((p.sale_price ?? p.price) >= FREE_SHIPPING_FROM) === free,
  )
  if (!product) throw new Error('Seed has no matching product with stock > 5; reseed the database.')
  const stockBefore = await stockOf(request, product.id)

  const email = `e2e-guest-${Date.now()}@example.com`

  await page.goto(`/product/${product.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(product.name)
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click()

  const panel = page.getByRole('dialog', { name: 'Added to cart' })
  await expect(panel).toBeVisible()
  await panel.getByRole('link', { name: 'View cart' }).click()

  await expect(page).toHaveURL(/\/cart$/)
  await page.getByRole('link', { name: 'Proceed to checkout' }).click()
  await expect(page).toHaveURL(/\/checkout$/)

  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Recipient name').fill('Playwright Guest')
  // A real address so Nominatim verification passes on the first try.
  await page.getByLabel('Address line 1').fill('Raekoja plats 1')
  await page.getByLabel('City').fill('Tallinn')
  await page.getByLabel('State / region').fill('Harju')
  await page.getByLabel('Postal code').fill('10146')
  await page.getByLabel('Country', { exact: true }).selectOption('EE')

  const summaryShipping = page.locator('dt', { hasText: /^Shipping \(standard\)$/ }).locator('+ dd')
  await expect(summaryShipping).toHaveText(shipping)

  const card = await stripeCardFrame(page)
  await card.locator('input[name="number"]').fill('4242424242424242')
  await card.locator('input[name="expiry"]').fill('12 / 34')
  await card.locator('input[name="cvc"]').fill('123')
  // Stripe only asks for a postal code for some billing countries (e.g. US).
  const billingPostal = card.locator('input[name="postalCode"]')
  if (await billingPostal.isVisible()) await billingPostal.fill('10146')

  await page.getByRole('button', { name: /^Place order/ }).click()

  // Nominatim is a live third-party service; if it can't verify the address
  // the page offers an explicit override, which is the real user path too.
  const thankYou = page.getByRole('heading', { level: 1, name: 'Thank you for your order' })
  const override = page.getByRole('button', { name: 'Use this address anyway' })
  await expect(thankYou.or(override)).toBeVisible({ timeout: 45_000 })
  if (await override.isVisible()) {
    await override.click()
    await expect(thankYou).toBeVisible({ timeout: 45_000 })
  }

  await expect(page).toHaveURL(/\/orders\/[^/]+\/confirmation/)
  await expect(page.getByText('Payment received', { exact: true })).toBeVisible({ timeout: 20_000 })
  const orderNumber = (
    await page.locator('dt', { hasText: 'Order number' }).locator('+ dd').innerText()
  ).trim()
  expect(orderNumber).not.toBe('')
  // Two "Shipping" rows on this page: the method, then the price in the totals.
  await expect(page.locator('dt', { hasText: /^Shipping$/ }).locator('+ dd').last()).toHaveText(shipping)

  let emailBody = ''
  await expect
    .poll(
      async () => {
        const r = await request.get(
          `${MAILHOG}/api/v2/search?kind=to&query=${encodeURIComponent(email)}`,
        )
        if (!r.ok()) return 0
        const found = (await r.json()) as { total: number; items: { Content: { Body: string } }[] }
        emailBody = found.items[0]?.Content.Body ?? ''
        return found.total
      },
      { message: 'confirmation email in Mailhog', timeout: 20_000 },
    )
    .toBeGreaterThan(0)
  expect(emailBody).toContain(`<td>Shipping</td><td style="text-align:right">${shipping}</td>`)

  expect(await stockOf(request, product.id)).toBe(stockBefore - 1)
}
