export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:8080'

// Global setup enrols the admin in 2FA and keeps the secret on disk, so only
// the local compose stack is a target unless E2E_ALLOW_REMOTE=1 says otherwise.
export function isLocalStack(url: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
}
