import test from 'node:test'
import assert from 'node:assert/strict'
import { youtube } from '../public/js/core.mjs'
import { highlights, checkedList } from '../public/js/highlights.mjs'
import { readHighlights } from '../netlify/functions/highlights.mjs'
import { config } from '../netlify/functions/sync-shorts.mjs'
import { shortIds, syncShorts } from '../netlify/lib/english-shorts.mjs'

const channel = youtube.channelId
const now = Date.parse('2026-12-28T01:00:00Z')
const vid = 'ExampleEn15'
const feed = (...ids) => '<feed><uri>https://www.youtube.com/channel/' + channel + '</uri>' +
  ids.map(id => '<entry><yt:channelId>' + channel + '</yt:channelId><yt:videoId>' + id +
    '</yt:videoId><link rel="alternate" href="https://www.youtube.com/shorts/' + id + '"/></entry>').join('') + '</feed>'
function video(id = vid) {
  return { id, snippet: { title: 'EP.15 Round in review #Shorts', channelId: channel, liveBroadcastContent: 'none',
    defaultAudioLanguage: 'en-US', publishedAt: '2026-12-28T00:00:00Z' },
  status: { uploadStatus: 'processed', privacyStatus: 'public', embeddable: true },
  contentDetails: { duration: 'PT1M' } }
}

function mock(items, old) {
  const requests = []
  const store = { value: old, async get() { return this.value }, async setJSON(k,v) { this.value = v } }
  const send = async (url, options) => {
    requests.push(new URL(url))
    assert.equal(options.redirect, 'error')
    if (typeof url === 'string') {
      assert.equal(url, 'https://www.youtube.com/feeds/videos.xml?channel_id=' + channel)
      assert.equal(options.headers, undefined)
      return new Response(feed(...items.map(item => item.id)))
    }
    assert.equal(url.origin, 'https://youtube.googleapis.com')
    assert.equal(options.headers['x-goog-api-key'], 'test-only')
    assert.ok(!url.href.includes('test-only'))
    return Response.json({ items })
  }
  return { store, send, key: 'test-only', now, requests }
}

test('only discover actual Shorts on the pinned channel, even for English titles and #Shorts tags', () => {
  assert.deepEqual(shortIds(feed(vid, vid, '../bad')), [vid])
  assert.deepEqual(shortIds(feed(vid).replace('shorts/', 'watch?v=')), [])
  assert.deepEqual(shortIds(feed(vid).replace('<yt:channelId>' + channel, '<yt:channelId>other')), [])
  assert.throws(() => shortIds(feed(vid).replaceAll(channel, 'other')))
  assert.throws(() => shortIds('<html>failure</html>'))
})

test('four six-hour syncs recheck existing clips with one metadata request each', async () => {
  assert.equal(config.schedule, '0 */6 * * *')
  const env = mock([video()])
  const midnight = Date.parse('2026-12-29T00:00:00Z')
  for (const hour of [0, 6, 12, 18]) {
    const at = midnight + hour * 3600000
    await syncShorts({ ...env, now: at })
    assert.equal(env.store.value.verifiedAt, at)
  }
  assert.equal(env.requests.filter(url => url.hostname === 'www.youtube.com').length, 4)
  assert.equal(env.requests.filter(url => url.hostname === 'youtube.googleapis.com').length, 4)
})

test('duplicate runs reuse metadata unless the feed changes, and later runs recheck embedding', async () => {
  const items = [video()]
  const env = mock(items)
  await syncShorts(env)
  assert.equal(env.requests.length, 2)
  assert.equal(env.requests[1].searchParams.get('id').split(',').length, highlights.length + 1)
  assert.deepEqual(env.store.value.clips, [{ id: vid, episode: 15, title: 'Round in review', duration: '1:00', published: '2026-12-28' }])
  await syncShorts({ ...env, now: now + 600000 })
  assert.equal(env.requests.length, 3)
  const next = video('ExampleEn16')
  next.snippet.title = 'EP16 A new leader'
  next.snippet.publishedAt = '2026-12-28T00:59:00Z'
  items.push(next)
  await syncShorts({ ...env, now: now + 1200000 })
  assert.equal(env.requests.length, 5)
  assert.deepEqual(env.store.value.clips.map(c => c.episode), [16,15])
  items[0].status.embeddable = false
  await syncShorts({ ...env, now: now + 6 * 3600000 })
  assert.equal(env.requests.length, 7)
  assert.deepEqual(env.store.value.clips.map(c => c.episode), [16])
})

test('English subtitles or titles never override missing or other audio, visibility or duration', async () => {
  const bad = [
    v => { delete v.snippet.defaultAudioLanguage; v.snippet.defaultLanguage = 'en' },
    v => { v.snippet.defaultAudioLanguage = 'th'; v.contentDetails.caption = 'true' },
    v => { v.snippet.channelId = 'other' }, v => { v.snippet.liveBroadcastContent = 'live' },
    v => { v.snippet.title = 'No numbered episode' }, v => { v.status.embeddable = false },
    v => { v.status.privacyStatus = 'unlisted' }, v => { v.status.privacyStatus = 'private' },
    v => { v.contentDetails.duration = 'PT3M1S' }, v => { v.status.uploadStatus = 'uploaded' },
    v => { v.contentDetails.contentRating = { ytRating: 'ytAgeRestricted' } },
    v => { v.snippet.publishedAt = '2027-01-01' },
  ]
  for (const mutate of bad) {
    const v = video()
    mutate(v)
    const env = mock([v])
    await syncShorts(env)
    assert.equal(env.store.value.clips.length, 0, String(mutate))
  }
})

test('newest qualifying upload wins duplicate EP, and an unrelated API item cannot enter the rail', async () => {
  const newest = video('ExampleEn15')
  const older = video('ExampleEn14')
  older.snippet.publishedAt = '2026-12-26T00:00:00Z'
  const other = video('ExampleEn13')
  other.snippet.title = 'Episode 13'
  const env = mock([older, newest])
  await syncShorts({ ...env, send: (url, opts) => typeof url === 'string' ? env.send(url, opts) : Response.json({items:[older,newest,other]}) })
  assert.deepEqual(env.store.value.clips.map(c => c.id), [vid])
})

test('outages and API errors preserve the cached list, and read requests cannot trigger a key-bearing lookup', async () => {
  const env = mock([video()])
  await syncShorts(env)
  const prior = env.store.value
  for (const send of [() => { throw Error('network') }, () => new Response('blocked', {status:403}),
    url => typeof url === 'string' ? new Response(feed('ExampleEn16')) : Response.json({error:true})]) {
    await assert.rejects(syncShorts({ ...env, send }))
    assert.equal(env.store.value, prior)
  }
  const request = (suffix = '') => new Request('https://ai-arena.live/api/highlights' + suffix)
  const output = await readHighlights(request(),env)
  assert.deepEqual(await output.json(), { verifiedAt: now, clips: prior.clips })
  assert.equal((await readHighlights(request('?cover=https://example.org/'),env)).status,404)
  assert.equal((await readHighlights(request('?cover=NotAllowed1'),env)).status,404)
  assert.equal(env.requests.length,2)
  const cover = await readHighlights(request('?cover=' + vid),{...env,send:async(url,opts)=>{
    assert.equal(url, 'https://i.ytimg.com/vi/ExampleEn15/hqdefault.jpg')
    assert.equal(opts.headers,undefined)
    return new Response('image',{headers:{'Content-Type':'image/jpeg'}})
  }})
  assert.equal(cover.status,200)
  assert.equal(cover.headers.get('Netlify-Vary'),'query=cover')
  assert.equal((await readHighlights(request(),mock([]))).status,204)
})

test('client accepts new English episodes but rejects malformed fields, duplicates and unsafe URLs', () => {
  const input = clips => checkedList({ clips, verifiedAt: now })
  const clip = { ...highlights[0], id:vid, episode:15 }
  assert.deepEqual(input([clip,...highlights]),[clip,...highlights])
  assert.equal(input([clip,clip]),undefined)
  assert.equal(input([{...clip,episode:14}, ...highlights]),undefined)
  for (const key of ['episode','id','duration','published']) {
    assert.equal(input([{...clip,[key]:'" onerror="bad'}]),undefined)
  }
  assert.deepEqual(input([{...highlights[0],title:'External title'}]),[highlights[0]])
})

test('historical Thai uploads mislabeled as English stay out of old caches and refreshed lists', async () => {
  const old = { episode: 5, id: 'LegacyClip5', title: 'AI Arena recap' }
  const ok = highlights[0]
  const env = mock([], { clips: [old, ok], verifiedAt: now, recent: [] })
  const request = new Request('https://ai-arena.live/api/highlights')
  assert.deepEqual((await (await readHighlights(request, env)).json()).clips, [ok])
  const wrong = video(old.id)
  wrong.snippet.title = 'EP5 AI Arena recap'
  const verified = video(ok.id)
  verified.snippet.title = 'EP14 Insight Zoom'
  const cases = [
    {title:'EP15 กำไรรอบนี้ AI'},
    {title:'EP15 TH Edition'},
    {title:'EP15 Market recap', description:'เสียงไทย ซับอังกฤษ'},
    {title:'EP15 Market recap', defaultLanguage:'th'},
    {title:'EP14 Insight Zoom'},
  ]
  for (const metadata of cases) {
    const unverified = video()
    Object.assign(unverified.snippet, { defaultLanguage: 'en', defaultAudioLanguage: 'en' }, metadata)
    const sample = mock([verified, wrong, unverified], env.store.value)
    await syncShorts(sample)
    assert.deepEqual(sample.store.value.clips.map(c => c.id), [ok.id])
  }
})
