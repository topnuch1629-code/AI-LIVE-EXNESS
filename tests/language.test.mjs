import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { languages, preferred, supported } from '../public/js/locale-config.mjs'
import locale from '../netlify/functions/locale.mjs'
import { sendAuthEmail } from '../netlify/lib/mailer.mjs'
import th from '../public/js/locales/th.mjs'

test('Language priority is manual, localized device, then optional regional fallback', async () => {
  for (const [code, lang] of Object.entries({ TH:'th', LA:'lo', VN:'vi', KR:'ko', CN:'zh', RU:'ru', IN:'hi', US:'en' })) {
    const res = await locale(null, { geo: { country: { code } } })
    assert.match(res.headers.get('cache-control'), /no-store/)
    const d = await res.json()
    assert.deepEqual(d, { language: lang, th: lang === 'th' })
    assert.equal(preferred(null, ['en-US'], d.language), lang)
    assert.equal(preferred('en', ['th-TH'], d.language), 'en')
    assert.equal(preferred('th', ['ko-KR'], d.language), 'th')
    assert.equal(preferred(null, ['vi-VN','en'], d.language), 'vi')
    assert.equal(preferred(null, [lang + '-' + code]), lang)
  }
  assert.equal(preferred(null,['fr-FR','lo-LA']), 'lo')
  assert.equal(preferred(null,['zh-Hans-CN']), 'zh')
  assert.equal(preferred(null,[]), 'en')
  assert.equal(supported('hi/..'), '')
  assert.equal(supported('constructor'), '')
  assert.equal(supported(['zh']), '')
})

test('All seven packs cover the same source strings, labels and dynamic portal states', async () => {
  const keys = Object.keys(th).sort()
  assert.ok(keys.length >= 310)
  for (const file of ['app','portal','language','trial','master-chart','race','equity-plot']) {
    const src = readFileSync('public/js/' + file + '.mjs', 'utf8')
    for (const [, key] of src.matchAll(/\bt\(\s*'([^']+)'/g)) {
      assert.ok(Object.hasOwn(th, key.trim()), 'untranslated: ' + key.trim())
    }
  }
  const page = readFileSync('public/index.html','utf8')
  const services = page.indexOf('<section class="wrap setup" id="systems"')
  assert.ok(services > page.indexOf('id="highlights"'))
  const landing = page.slice(page.indexOf('<section class="hero"'), services)
  for (const [, label] of landing.matchAll(/>([^<>]+)</g)) {
    const key = label.trim().replaceAll('&amp;', '&')
    if (!key || ['01','02','03','1×','10×','100×','1,000×','//','—','Master Live','$100'].includes(key)) continue
    assert.ok(Object.hasOwn(th, key), 'untranslated landing page label: ' + key)
  }
  for (const lang of Object.keys(languages).filter(code => code !== 'en')) {
    const dict = (await import('../public/js/locales/' + lang + '.mjs')).default
    assert.deepEqual(Object.keys(dict).sort(), keys)
    for (const [key, value] of Object.entries(dict)) {
      assert.ok(value.trim() && !/[<>]/.test(value), lang + ' text: ' + key)
      if (lang !== 'th') assert.doesNotMatch(value, /[\u0e00-\u0e7f]/)
    }
  }
})

test('Copy services keep the four EA rules and account requirements separate from Exness Copy Trade', () => {
  const page = readFileSync('public/index.html','utf8')
  const start = page.indexOf('id="systems"')
  const services = page.slice(start, page.indexOf('</section>', start))
  const ea = services.slice(services.indexOf('id="arena-ea"'), services.indexOf('</article>'))
  const broker = services.slice(services.indexOf('id="exness-copy"'))
  const rules = ea.slice(ea.indexOf('<ul class="eaRules"'), ea.indexOf('</ul>'))
  assert.equal((rules.match(/<li>/g) || []).length, 4)
  assert.match(rules, /trading password private/)
  assert.match(rules, /open positions separately when you pause the EA/)
  assert.match(rules, /at least \$50 for 2 hours/)
  assert.match(rules, /up to 5%\. Actual losses can be higher/)
  for (const anchor of ['arena-ea', 'exness-copy']) assert.ok(services.includes('href="#' + anchor + '"'))
  assert.match(ea, /href="#cent-table"/)
  assert.match(ea, /data-choose-ea href="#portal"/)
  assert.match(ea, /id="eaStatusNote"/)
  assert.match(ea, /id="vpsInterestLink"/)
  assert.match(broker, /id="copyStrategyNote"/)
  assert.match(broker, /id="copyStrategyBtn"/)
  assert.doesNotMatch(broker, /eaRules|eaStatusNote|data-choose-ea|5%|\$100/)
  for (const [, label] of services.matchAll(/>([^<>]+)</g)) {
    const key = label.trim()
    if (!key || ['01','02','03','//','MT5 · EA','Exness Copy Trade','AI Arena','Windows PC / VPS','Exness'].includes(key)) continue
    assert.ok(Object.hasOwn(th, key), 'untranslated service label: ' + key)
  }
  assert.ok(Object.hasOwn(th, 'How the AI Arena EA works'))
  assert.ok(Object.hasOwn(th, 'EA access on Exness Cent'))
})

test('Sign-in mail uses each selected language and keeps the one-time code out of subject lines', async () => {
  const subjects = new Set()
  for (const lang of Object.keys(languages)) {
    let body
    const result = await sendAuthEmail({ cfg: { emailWebhookUrl: 'https://mock.invalid' }, to: 'fixture@example.invalid',
      otpCode: '123456', magicUrl: 'https://mock.invalid/entry?fixture=yes&lang=' + lang, lang,
      send: async (_url, init) => { body = JSON.parse(init.body); return Response.json({}) },
    })
    assert.equal(result.sent, true)
    assert.ok(body.html.includes('lang="' + lang + '"'))
    assert.ok(body.html.includes('&amp;lang=' + lang))
    assert.ok(body.text.includes('&lang=' + lang))
    assert.ok(body.text.includes('123456'))
    assert.ok(!body.subject.includes('123456'))
    subjects.add(body.subject)
  }
  assert.equal(subjects.size, 8)
})

test('Member entry is visible in both navigation layouts and covers sign-in, signup and broker access in every pack', async () => {
  const html = readFileSync('public/index.html', 'utf8')
  // A single link is shared across the desktop and compact header.
  const css = readFileSync('public/styles.css', 'utf8')
  assert.equal((html.match(/data-member-entry href="#portal"/g) || []).length, 1)
  assert.match(css, /\.nav nav:has\(#demoEntry\)\{display:flex/)
  assert.match(css, /\.nav nav:has\(#demoEntry\) a:not\(\[data-member-entry\]\)\{display:none/)
  assert.match(css, /\.nav nav:has\(#demoEntry\) \[data-member-entry\]\{display:flex/)
  assert.match(html, /id="memberLogin" aria-pressed="true"/)
  assert.match(html, /id="memberJoin" aria-pressed="false"/)
  assert.match(html, /id="copyStrategyBtn" class="btn gold" href="https:\/\/my\.exness\.com\/pa\/" target="_blank" rel="noopener noreferrer"/)
  assert.match(html, /value="exness_copy" disabled/)
  const entry = html.slice(html.indexOf('id="portalAuth"'), html.indexOf('id="portalMember"'))
  for (const [, text] of entry.matchAll(/>([^<>]+)</g)) {
    const key = text.trim().replaceAll('&amp;', '&')
    if (key) assert.ok(Object.hasOwn(th, key), 'untranslated portal control: ' + key)
  }
  for (const page of ['follow', 'guide', 'th/guide', 'replay', 'th/replay', 'methodology', 'th/methodology']) {
    const content = readFileSync('public/' + page + '.html', 'utf8')
    assert.doesNotMatch(content, /href="[^"]*#demo"/)
    assert.match(content, /href="[^"]*#portal"/)
  }
})

test('The header opens an Exness demo handoff and the live badge keeps its real USD context', () => {
  const html = readFileSync('public/index.html','utf8')
  const nav = html.slice(html.indexOf('<nav '), html.indexOf('</nav>'))
  assert.match(nav, /Copy methods[\s\S]*id="demoEntry"[^>]*aria-haspopup="dialog"[^>]*disabled>Demo account<\/button>[\s\S]*Sign in[\s\S]*FAQ/)
  assert.equal(th['Demo account'], 'บัญชีทดลอง')
  const banner = html.slice(html.indexOf('<div class="demoBand">'), html.indexOf('<!-- Copy services'))
  assert.match(banner, /id="demoOpen"[^>]*aria-controls="access"[^>]*disabled>/)
  assert.match(banner, /Practice with a free \$10,000 demo account/)
  assert.match(th['Practice with a free $10,000 demo account'], /ฝึกเทรดฟรีด้วยบัญชีทดลอง \$10,000/)
  assert.match(th['No deposit · Practice funds cannot be withdrawn'], /ไม่ต้องฝากเงิน.*ถอนไม่ได้/)
  assert.equal(th['Real account'], 'บัญชีจริง')
  assert.match(html, /id="centLabel" hidden>Real account<\/span>/)
  assert.match(html, /Equity \(USD\)<\/small><strong id="realEquity"/)
  const demo = html.slice(html.indexOf('id="demoInstructions"'), html.indexOf('id="realInstructions"'))
  assert.match(demo, /Standard MT5[\s\S]*virtual funds[\s\S]*No deposit/)
  assert.doesNotMatch(demo, /Cent|\$100|handoffStatus/)
  for (const [,text] of (nav + banner + demo).matchAll(/>([^<>]+)</g)) {
    if (text.trim()) assert.ok(th[text.trim()], text.trim())
  }
  assert.ok(th['Exness demo account'])
})

test('Thai competition labels stay distinct from the Exness demo registration flow', () => {
  assert.equal(th['AI standings · Demo accounts'], 'อันดับ AI บนบัญชีแข่งขัน')
  assert.equal(th['UTC · DEMO'].trim(), 'UTC · บัญชีแข่งขัน')
  assert.equal(th['Competition (4 AIs)'], 'สนามแข่งขัน (AI 4 ทีม)')
  assert.match(th['Competition Equity (USD · $10,000 start)'], /บัญชีแข่งขัน.*เงินทุนการแข่งขัน.*\$10,000/)
  assert.match(th['English audio · Past MT5 rounds'], /เสียงภาษาอังกฤษ.*MT5/)
  assert.equal(th['Demo account'], 'บัญชีทดลอง')
  assert.equal(th['Exness demo account'], 'บัญชีทดลอง Exness')
  assert.match(th['My accounts → Demo → Standard MT5'], /บัญชีทดลอง → Standard MT5/)
  for (const [key, text] of Object.entries(th)) {
    if (text.includes('บัญชีทดลอง')) {
      assert.match(key, /^(Practice with a free|Demo account$|Exness demo account$|My accounts → Demo →|New demo accounts start)/)
    }
    if (key.startsWith('IB / Affiliate') || key.startsWith('Yes — leveraged')) {
      assert.match(text, /เงินทุนการแข่งขัน.*Master Live/)
    }
  }
  for (const file of ['th/guide.html','th/methodology.html','th/replay.html','th/terms.html','terms.html']) {
    const page = readFileSync('public/' + file, 'utf8')
    assert.match(page, /บัญชีแข่งขัน/)
    assert.match(page, /เงินทุนการแข่งขัน/)
    assert.doesNotMatch(page, /บัญชีทดลอง|สนามทดลอง/)
  }
})

test('Thai competition wording also covers static pages, fallbacks and page templates', () => {
  const files = readdirSync('public', { recursive: true })
    .filter(file => /\.(html|mjs|js|json|svg)$/.test(file))
    .map(file => 'public/' + file)
  for (const file of [...files, 'scripts/build-pages.mjs']) {
    const source = readFileSync(file, 'utf8').normalize('NFKC')
    for (const term of ['เงินจำลอง', 'แข่งขันในระบบจำลอง', 'การแข่งขันจำลอง']) {
      assert.ok(!source.includes(term.normalize('NFKC')), file + ' contains ' + term)
    }
  }
  assert.match(th['Capital Simulator'], /จำลองขนาดเงินทุน/)
  assert.match(th['Simulation · Not actual'], /ไม่ใช่ยอดจริง/)
  assert.match(th['Compare teams with a sample $100 · No deposit'], /ทุนตัวอย่าง \$100.*ไม่ต้องฝากเงิน/)
})
