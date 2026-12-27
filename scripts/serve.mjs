import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { handleAuth } from '../netlify/functions/auth.mjs'
import { handleIngest } from '../netlify/functions/copier-ingest.mjs'
import { handleCopierMember } from '../netlify/functions/copier-member.mjs'
import { handleSignals } from '../netlify/functions/copier-signals.mjs'
import { handlePerformance } from '../netlify/functions/copier-master-performance.mjs'
import { handleTelemetry } from '../netlify/functions/copier-telemetry.mjs'
import { handlePostback } from '../netlify/functions/exness-postback.mjs'
import { handleReview } from '../netlify/functions/review.mjs'
import scores from '../netlify/functions/scores.mjs'
import { createMemoryRepo } from '../netlify/lib/db.mjs'

const repo = createMemoryRepo()
const base = resolve('public')
const port = Number(process.env.PORT || 18562)
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

let scoresCache = null
let scoresExpires = 0

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`)
  try {
    if (url.pathname.startsWith('/api/')) {
      const hasBody = req.method === 'POST' || req.method === 'PUT'
      const input = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(hasBody ? { body: req, duplex: 'half' } : {}),
      })
      let out
      const p = url.pathname
      if (p === '/api/language') {
        out = Response.json({ th: process.env.THAI_PREVIEW === '1' })
      } else if (p === '/api/race-equity' || p === '/api/highlights') {
        // Local preview does not connect to production archives or APIs for these features.
        out = new Response(null, { status: 204 })
      } else if (p === '/api/scores') {
        if (!scoresCache || scoresExpires < Date.now()) {
          scoresCache = await scores(input)
          scoresExpires = Date.now() + 20_000
        }
        out = scoresCache.clone()
      } else if (p === '/api/copier/ingest') {
        out = await handleIngest(input, { repo })
      } else if (p === '/api/copier/master-performance') {
        out = await handlePerformance(input, { repo })
      } else if (p === '/api/copier/master-telemetry') {
        out = await handleTelemetry(input, { repo })
      } else if (p === '/api/copier/signals') {
        out = await handleSignals(input, { repo })
      } else if (p === '/api/exness/postback') {
        out = await handlePostback(input, { repo })
      } else if (p === '/api/review') {
        out = await handleReview(input, { repo })
      } else if (p.startsWith('/api/auth/') || p === '/api/me') {
        out = await handleAuth(input, { ip: '127.0.0.1' }, { repo })
      } else {
        out = await handleCopierMember(input, { ip: '127.0.0.1' }, { repo })
      }
      res.writeHead(out.status, Object.fromEntries(out.headers))
      return res.end(Buffer.from(await out.arrayBuffer()))
    }
    const file = resolve(base, '.' + (['/', '/th', '/th/', '/th/index.html'].includes(url.pathname) ? '/index.html' : decodeURIComponent(url.pathname)))
    if (!file.startsWith(base + sep)) throw Error('Forbidden path')
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`AI Arena Live preview: http://127.0.0.1:${port}`)
})
