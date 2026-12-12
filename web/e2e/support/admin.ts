import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { totp } from './totp'

// Seeded local admin (documented in the README). Overridable for other stacks.
export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@shop.com'
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin123'

// Written by global-setup on first enrolment; gitignored.
export const ADMIN_SECRET_FILE = fileURLToPath(new URL('../.auth/admin-totp.json', import.meta.url))

export function adminTotpSecret(): string {
  if (!existsSync(ADMIN_SECRET_FILE)) {
    throw new Error(`${ADMIN_SECRET_FILE} is missing; global-setup should have created it.`)
  }
  return (JSON.parse(readFileSync(ADMIN_SECRET_FILE, 'utf8')) as { secret: string }).secret
}

export async function loginAsAdmin(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(ADMIN_EMAIL)
  await page.getByLabel('Password').fill(ADMIN_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  const code = page.getByLabel('Two-factor code')
  await expect(code).toBeVisible()
  await code.fill(totp(adminTotpSecret()))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
}

export async function adminApiToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/v1/auth/login', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, totp_code: totp(adminTotpSecret()) },
  })
  expect(res.status(), await res.text()).toBe(200)
  return ((await res.json()) as { access_token: string }).access_token
}
