// Use Netlify's existing country hint only. No address or country is stored or returned.
const region = { TH: 'th', LA: 'lo', VN: 'vi', KR: 'ko', RU: 'ru', IN: 'hi', CN: 'zh', HK: 'zh', TW: 'zh', MO: 'zh' }
export default function locale(req, ctx = {}) {
  const code = ctx.geo?.country?.code
  const language = Object.hasOwn(region, code) ? region[code] : 'en'
  return Response.json({ language, th: language === 'th' }, {
    headers: { 'Cache-Control': 'private, no-store', 'Netlify-CDN-Cache-Control': 'no-store' },
  })
}
export const config = { path: '/api/language' }
