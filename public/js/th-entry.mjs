// Standalone static hosts without Netlify rewrites.
const next = new URL(location.href)
next.pathname = '/'
if (!next.searchParams.has('lang')) next.searchParams.set('lang', 'th')
location.replace(next.href)
