// Standalone static hosts without Netlify rewrites.
const next = new URL(location.href)
next.pathname = '/'
if (next.searchParams.get('lang') !== 'en') next.searchParams.set('lang', 'th')
location.replace(next.href)
