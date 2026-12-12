import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { request, type FullConfig } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_SECRET_FILE } from './support/admin'
import { isLocalStack } from './support/stack'
import { totp } from './support/totp'

// Admin routes are blocked until the account has 2FA. Enrol the seeded admin
// once through the real API and keep the secret for later runs. A fresh
// database (docker compose down -v) re-enrols automatically.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL ?? ''
  const local = isLocalStack(baseURL)
  if (!local && process.env.E2E_ALLOW_REMOTE !== '1') {
    throw new Error(
      `Refusing to run against ${baseURL}: setup would enable 2FA on ${ADMIN_EMAIL} there. ` +
        'Point E2E_BASE_URL at the local stack, or set E2E_ALLOW_REMOTE=1 if that is really intended.',
    )
  }
  const api = await request.newContext({ baseURL, ignoreHTTPSErrors: local })
  try {
    const login = await api.post('/api/v1/auth/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    })

    if (login.status() === 403 && (await login.text()).includes('2fa')) {
      if (existsSync(ADMIN_SECRET_FILE)) return
      throw new Error(
        `${ADMIN_EMAIL} already has 2FA enabled but ${ADMIN_SECRET_FILE} is missing, ` +
          'so the tests cannot generate codes. Reset the account with\n' +
          `  docker compose exec db psql -U admin -d mystore -c "DELETE FROM two_factor_auth WHERE user_id = 'a0000000-0000-0000-0000-000000000001'"\n` +
          'or reseed with `docker compose down -v && docker compose up -d --build`.',
      )
    }
    if (!login.ok()) {
      throw new Error(`Admin login failed (${login.status()}): ${await login.text()}. Is the stack up at ${baseURL}?`)
    }

    const body = (await login.json()) as { access_token: string; two_factor_setup_required?: boolean }
    if (!body.two_factor_setup_required) {
      throw new Error(`${ADMIN_EMAIL} signed in without 2FA and was not asked to set it up; is it still an admin?`)
    }

    const auth = { Authorization: `Bearer ${body.access_token}` }
    const setup = await api.post('/api/v1/auth/2fa/setup', { headers: auth })
    if (!setup.ok()) throw new Error(`2FA setup failed (${setup.status()}): ${await setup.text()}`)
    const { secret } = (await setup.json()) as { secret: string }

    const enable = await api.post('/api/v1/auth/2fa/enable', {
      headers: auth,
      data: { code: totp(secret) },
    })
    if (!enable.ok()) throw new Error(`2FA enable failed (${enable.status()}): ${await enable.text()}`)

    mkdirSync(dirname(ADMIN_SECRET_FILE), { recursive: true })
    writeFileSync(ADMIN_SECRET_FILE, JSON.stringify({ email: ADMIN_EMAIL, secret }, null, 2) + '\n', {
      mode: 0o600,
    })
  } finally {
    await api.dispose()
  }
}
