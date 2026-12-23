// Only a one-use challenge and its creation time go in sessionStorage.
// The Identity access token lives only in the current document's memory.
const intent = 'arena.owner.google.v1'
const validFor = 10 * 60 * 1000

export function beginOwnerLogin({ location, history, sessionStorage }, now = Date.now()) {
  const state = crypto.randomUUID()
  const back = new URL('/review.html', location.origin)
  back.searchParams.set('owner_state', state)
  const auth = new URL('/.netlify/identity/authorize', location.origin)
  auth.searchParams.set('provider', 'google')
  auth.searchParams.set('redirect_to', back.href)
  sessionStorage.setItem(intent, JSON.stringify({ state, at: now }))
  // GoTrue uses the same-origin document referrer as its return address.
  history.replaceState(null, '', back.href)
  location.assign(auth.href)
}

export function finishOwnerLogin(win, now = Date.now()) {
  const url = new URL(win.location.href)
  if (!url.hash && !url.searchParams.has('owner_state')) return null
  win.history.replaceState(null, '', url.pathname)
  const saved = win.sessionStorage.getItem(intent)
  win.sessionStorage.removeItem(intent)
  const pending = JSON.parse(saved || 'null')
  const params = new URLSearchParams(url.hash.slice(1))
  const token = params.get('access_token')
  if (!pending?.state || url.searchParams.get('owner_state') !== pending.state ||
      !Number.isFinite(pending.at) || now < pending.at || now - pending.at > validFor ||
      params.has('error') || params.has('error_description') || params.has('recovery_token') ||
      params.getAll('access_token').length !== 1 || !token || token.length > 8192 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw Error('Login expired')
  return token
}
