import { EMAIL_RE, normalizeEmail } from './http.mjs'
import { readEnv } from './env.mjs'

// Verify at the site's Identity service on every privileged request. This token
// is separate from the review key, the member cookie and EA licenses.
const identityUser = 'https://ai-arena-trades.netlify.app/.netlify/identity/user'
export async function verifiedGoogleOwner(req, { env, send = fetch } = {}) {
  const match = /^Identity ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization') || '')
  if (!match || match[1].length > 8192) return false
  const allowed = readEnv(env)('ARENA_REVIEW_GOOGLE_EMAILS').split(',').map(normalizeEmail)
  if (allowed.length !== 2 || new Set(allowed).size !== 2 || allowed.some(v => !EMAIL_RE.test(v))) return false
  const response = await send(identityUser, {
    headers: { Authorization: 'Bearer ' + match[1], Accept: 'application/json' },
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000),
  })
  if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 400) return false
  if (!response.ok) throw new Error('Identity service unavailable')
  const user = await response.json()
  // app_metadata is assigned by Identity. Never trust user_metadata, a client
  // email, a linked provider alone or the Replay legacy password exemption.
  return typeof user?.id === 'string' && Boolean(user.id.trim()) &&
    user.app_metadata?.provider === 'google' &&
    typeof user.confirmed_at === 'string' && Number.isFinite(Date.parse(user.confirmed_at)) &&
    !user.email_change && !user.banned && !user.deleted_at &&
    allowed.includes(normalizeEmail(user.email))
}
