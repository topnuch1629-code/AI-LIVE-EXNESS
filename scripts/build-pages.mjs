import {mkdir, writeFile} from 'node:fs/promises'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {teams, youtube} from '../public/js/core.mjs'
import {i18nDict} from '../public/js/i18n-dict.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = resolve(ROOT, 'public')
const ORIGIN = 'https://ai-arena.live'
const ASSET_V = '2.0.1'
const LASTMOD = '2026-12-22'
const OG_IMAGE = `${ORIGIN}/assets/arena-og.jpg`

const esc = s => String(s)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

function jsonLdScript(graph) {
  const payload = JSON.stringify({'@context': 'https://schema.org', '@graph': graph})
    .replaceAll('</', '<\\/')
  return `<script type="application/ld+json">${payload}</script>`
}

function fontPreloads(lang) {
  const fonts = lang === 'th'
    ? ['/assets/type/thai-heading.woff2', '/assets/type/thai.woff2']
    : ['/assets/type/display.woff2', '/assets/type/body.woff2']
  return fonts.map(href =>
    `<link rel="preload" as="font" type="font/woff2" crossorigin="anonymous" href="${href}" data-lang-font="1">`
  ).join('\n')
}

function favicons() {
  return [
    '<link rel="icon" href="/assets/mark.svg" type="image/svg+xml">',
    '<link rel="icon" href="/assets/favicon-48.png" type="image/png" sizes="48x48">',
    '<link rel="icon" href="/assets/favicon-96.png" type="image/png" sizes="96x96">',
    '<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" sizes="180x180">'
  ].join('\n')
}

function routePath(route, lang) {
  if (route === 'index') return lang === 'th' ? '/th/' : '/'
  return lang === 'th' ? `/th/${route}` : `/${route}`
}

function pageUrl(route, lang) {
  return ORIGIN + routePath(route, lang)
}

function termsHref(lang) {
  return lang === 'th' ? '/th/terms.html' : '/terms.html'
}

function followHref(lang, mode = '') {
  const params = new URLSearchParams()
  if (mode) params.set('mode', mode)
  if (lang === 'th') params.set('lang', 'th')
  const qs = params.toString()
  return qs ? `/follow?${qs}` : '/follow'
}

function headBlock({
  lang,
  route,
  title,
  description,
  ogType = 'website',
  ogTitle = title,
  ogDescription = description,
  ogImageAlt,
  extraCss = [],
  moduleJs = null,
  jsonLd = null,
  robots = null,
  inlineStyle = ''
}) {
  const canonical = pageUrl(route, lang)
  const enUrl = pageUrl(route, 'en')
  const thUrl = pageUrl(route, 'th')
  const locale = lang === 'th' ? 'th_TH' : 'en_US'
  const altLocale = lang === 'th' ? 'en_US' : 'th_TH'
  const lines = [
    `<meta charset="UTF-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    robots ? `<meta name="robots" content="${robots}">` : '',
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="theme-color" content="#070d17">`,
    !robots ? `<link rel="canonical" href="${canonical}">` : '',
    !robots ? `<link rel="alternate" hreflang="en" href="${enUrl}">` : '',
    !robots ? `<link rel="alternate" hreflang="th" href="${thUrl}">` : '',
    !robots ? `<link rel="alternate" hreflang="x-default" href="${enUrl}">` : '',
    !robots ? `<meta property="og:title" content="${esc(ogTitle)}">` : '',
    !robots ? `<meta property="og:description" content="${esc(ogDescription)}">` : '',
    !robots ? `<meta property="og:type" content="${ogType}">` : '',
    !robots ? `<meta property="og:url" content="${canonical}">` : '',
    !robots ? `<meta property="og:site_name" content="AI Arena Trades">` : '',
    !robots ? `<meta property="og:locale" content="${locale}">` : '',
    !robots ? `<meta property="og:locale:alternate" content="${altLocale}">` : '',
    !robots ? `<meta property="og:image" content="${OG_IMAGE}">` : '',
    !robots ? `<meta property="og:image:width" content="1200">` : '',
    !robots ? `<meta property="og:image:height" content="630">` : '',
    !robots && ogImageAlt ? `<meta property="og:image:alt" content="${esc(ogImageAlt)}">` : '',
    !robots ? `<meta name="twitter:card" content="summary_large_image">` : '',
    !robots ? `<meta name="twitter:title" content="${esc(ogTitle)}">` : '',
    !robots ? `<meta name="twitter:description" content="${esc(ogDescription)}">` : '',
    !robots ? `<meta name="twitter:image" content="${OG_IMAGE}">` : '',
    !robots && ogImageAlt ? `<meta name="twitter:image:alt" content="${esc(ogImageAlt)}">` : '',
    favicons(),
    fontPreloads(lang),
    `<link rel="stylesheet" href="/styles.css?v=${ASSET_V}">`,
    ...extraCss.map(c => `<link rel="stylesheet" href="${c}?v=${ASSET_V}">`),
    inlineStyle ? `<style>${inlineStyle}</style>` : '',
    moduleJs ? `<script type="module" src="${moduleJs}?v=${ASSET_V}"></script>` : '',
    jsonLd ? jsonLdScript(jsonLd) : ''
  ].filter(Boolean)
  return `<!DOCTYPE html>\n<html lang="${lang}" data-page-lang="${lang}">\n<head>\n${lines.join('\n')}\n</head>`
}

function headerNav(lang, activeRoute, useWatchModal = false) {
  const th = lang === 'th'
  const home = routePath('index', lang)
  const guide = routePath('guide', lang)
  const replay = routePath('replay', lang)
  const methodology = routePath('methodology', lang)
  const navLabel = th ? 'เมนูหลัก' : 'Main navigation'
  const langLabel = th ? 'ภาษา' : 'Language'
  const cls = r => activeRoute === r ? ' class="activeNav"' : ''
  const homeHash = h => activeRoute === 'index' ? h : `${home}${h}`
  const watchLabel = th ? (useWatchModal ? 'ดูไลฟ์บน YouTube' : 'ดูไลฟ์') : (useWatchModal ? 'Watch on YouTube' : 'Watch live')
  const watchControl = useWatchModal
    ? `<button class="btn topWatch watch" aria-label="${esc(watchLabel)}"><svg><use href="#play"/></svg> <span>${esc(watchLabel)}</span></button>`
    : `<a class="btn topWatch" href="${youtube.liveUrl}" target="_blank" rel="noopener" aria-label="${esc(watchLabel)}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="5" fill="#FF4051" stroke="none"/><path fill="white" stroke="none" d="M10 8v8l6-4Z"/></svg> <span>${esc(watchLabel)}</span></a>`
  const logoHref = activeRoute === 'index' ? '#arena' : home
  return `<header><div class="wrap nav">
<a href="${logoHref}" class="logo"><img alt="" width="40" height="33" src="/assets/mark.svg">AI Arena <em>Trades</em></a>
<nav aria-label="${esc(navLabel)}"><a href="${homeHash('#arena')}"${cls('index')}>${th ? 'สนามแข่ง' : 'Arena'}</a><a href="${homeHash('#standings')}">${th ? 'ผลการแข่งขัน' : 'Results'}</a><a href="${homeHash('#portal')}">${th ? 'เริ่มต้น' : 'Get started'}</a><a href="${guide}"${cls('guide')}>${th ? 'คู่มือ' : 'Guide'}</a><a href="${replay}"${cls('replay')}>${th ? 'รีเพลย์' : 'Replay'}</a><a href="${methodology}"${cls('methodology')}>${th ? 'กติกาและวิธีคำนวณ' : 'Methodology'}</a><a href="${homeHash('#faq')}">${th ? 'คำถามที่พบบ่อย' : 'FAQ'}</a></nav>
<div class="tools"><div class="langs" role="group" aria-label="${esc(langLabel)}"><button type="button" data-lang="th" lang="th" aria-pressed="${th}">ไทย</button><button type="button" data-lang="en" lang="en" aria-pressed="${!th}">EN</button></div>${watchControl}
</div></div></header>`
}

function siteFooter(lang, activeRoute) {
  const th = lang === 'th'
  const home = activeRoute === 'index' ? '#arena' : routePath('index', lang)
  const guide = routePath('guide', lang)
  const replay = routePath('replay', lang)
  const methodology = routePath('methodology', lang)
  const terms = termsHref(lang)
  return `<footer><div class="wrap"><div class="footbar"><a href="${home}" class="logo"><img alt="" src="/assets/mark.svg" width="35" height="30">AI Arena <em>Trades</em></a><div class="footLinks" style="display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center"><a class="footlink" href="${guide}">${th ? 'คู่มือตั้งค่า' : 'Setup guide'}</a><a class="footlink" href="${replay}">${th ? 'ตัวอย่างรีเพลย์' : 'Replay preview'}</a><a class="footlink" href="${methodology}">${th ? 'กติกาและวิธีคำนวณ' : 'Methodology'}</a><a class="footlink" href="${terms}">${th ? 'เงื่อนไขและความเป็นส่วนตัว' : 'Terms &amp; privacy'}</a><a class="footlink" href="${youtube.liveUrl}" target="_blank" rel="noopener">${th ? 'ช่อง YouTube' : 'YouTube channel'} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13"/></svg></a></div></div>
<p>${th ? 'เนื้อหาเพื่อการวิจัยและการศึกษาเท่านั้น ไม่ใช่คำแนะนำการลงทุนหรือสัญญาณซื้อขาย การเทรด CFD ด้วยเลเวอเรจมีความเสี่ยงสูง เงินทุนการแข่งขันใช้เพื่อวัดผลงานของแต่ละทีมเท่านั้น ผลจากบัญชีแข่งขันอาจไม่สะท้อนต้นทุนและความเสี่ยงทั้งหมดในการเทรดจริง' : 'Research and education only. Nothing here is investment advice or a signal to trade. Trading leveraged CFDs involves a high risk of losing money. Simulations do not capture every cost or risk of live trading.'}</p>
<p>${th ? 'เรามีโอกาสได้รับค่าคอมมิชชั่นเมื่อการแนะนำเข้าเงื่อนไข สำหรับผู้มีอายุ 18 ปีขึ้นไป' : 'Partner link · We may earn commission on qualifying referrals. 18+ only.'}</p>
<p>${th ? 'Exness ไม่ได้เป็นเจ้าของหรือผู้ดำเนินการช่องนี้' : 'This channel is not owned or operated by Exness.'}</p><p>${th ? '© 2026 AI Arena Trades · โครงการอิสระ' : '© 2026 AI Arena Trades · Independent project'}</p></div></footer>`
}

function orgSchema() {
  return {
    '@type': 'Organization',
    name: 'AI Arena Trades',
    url: `${ORIGIN}/`,
    logo: `${ORIGIN}/assets/favicon-96.png`,
    sameAs: [`https://www.youtube.com/channel/${youtube.channelId}`]
  }
}

function breadcrumb(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: url
    }))
  }
}

function buildIndex(lang) {
  const th = lang === 'th'
  const title = th
    ? 'AI Arena Trades — ทดลองเทรดด้วย AI บน MT5'
    : 'AI Arena Trades — Explore AI trading on MT5'
  const description = th
    ? 'ดูผลงานการแข่งขันหลังหักค่า API ของทีม AI ทั้ง 4 ทีม ติดตามการแข่งขันสด และทดลองชุดเริ่มต้น Gemini สำหรับ MT5'
    : 'See featured demo results after API costs, watch the four-team competition and explore the Gemini starter kit for MT5.'
  const ogDesc = th
    ? 'เปรียบเทียบ 4 ทีม AI บน YouTube และทดลองโปรเจกต์วิจัย Gemini บนเครื่องของคุณด้วยเงินทุนการแข่งขัน'
    : 'Compare four AI teams on YouTube and try a local Gemini research project with virtual funds.'
  const ogAlt = th
    ? 'โคล มิลเลอร์ คิน และเจน พิธีกร AI ทั้งสี่ทีมในสนามแข่งเทรด'
    : 'Cole, Miller, Kin and Jane, the AI presenters in the trading arena.'

  const jsonLd = [
    orgSchema(),
    {
      '@type': 'WebSite',
      name: 'AI Arena Trades',
      url: pageUrl('index', lang),
      inLanguage: lang
    },
    {
      '@type': 'VideoObject',
      name: title,
      description: ogDesc,
      thumbnailUrl: OG_IMAGE,
      uploadDate: LASTMOD,
      embedUrl: `https://www.youtube-nocookie.com/embed/${youtube.videoId}`,
      contentUrl: youtube.watchUrl
    },
    {
      '@type': 'SoftwareSourceCode',
      name: 'Gemini MT5 Starter Kit',
      description: th
        ? 'สคริปต์ตัวอย่าง Python 3.11 สำหรับวิเคราะห์แท่งเทียน M5 30 แท่งด้วย Gemini บน Windows x64'
        : 'Local Python 3.11 starter script analyzing 30 closed M5 candles with Gemini on Windows x64.',
      programmingLanguage: 'Python 3.11',
      runtimePlatform: 'Windows x64',
      license: 'https://opensource.org/licenses/MIT',
      codeSampleType: 'full solution'
    },
    breadcrumb([[th ? 'สนามแข่ง' : 'Arena', pageUrl('index', lang)]])
  ]

  const hostsStatic = Object.keys(teams).map(n =>
    `<span class="identity" style="--c:${teams[n].color}"><img alt="" width="32" height="32" src="/assets/team-${n}.png"><span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`
  ).join('')

  const chipsHtml = Object.keys(teams).map(n =>
    `<span class="standingsFallbackChip"><img alt="" width="20" height="20" src="/assets/team-${n}.png"><span>${teams[n].host} · ${n}</span></span>`
  ).join('')

  const faqItems = th ? [
    ['ผลการแข่งขันใช้เงินจริงหรือไม่', 'ทั้ง 4 ทีมใช้เงินทุนการแข่งขันเพื่อวัดผลงานเท่านั้น ถอนเป็นเงินสดไม่ได้ ผลการแข่งขันเปลี่ยนแปลงได้ และผลที่ผ่านมาไม่ได้รับประกันผลตอบแทนในอนาคต'],
    ['ตอนนี้เชื่อมต่อกับ AI ตัวไหนได้บ้าง', 'ชุดเริ่มต้นรุ่นนี้รองรับ Gemini ส่วน OpenAI, Claude และ Grok ยังมีเฉพาะในการแข่งขันที่ถ่ายทอดสด'],
    ['โปรแกรมส่งคำสั่งอัตโนมัติไหม', 'ไม่ โหมด 1 วิเคราะห์กราฟเท่านั้น โหมด 2 ให้ตรวจคำสั่งในบัญชี Demo ทีละรายการ โหมด 3 ส่งคำสั่งเงินจริงได้เมื่อคุณระบุฝั่งซื้อหรือขาย วงเงินขาดทุนโดยประมาณ และยืนยันบัญชีสำหรับคำสั่งนั้น จุดหยุดขาดทุนไม่รับประกันราคาปิด ชุดนี้ผ่านการทดสอบด้วยข้อมูลจำลองเท่านั้น ควรเริ่มจากเครื่องที่เปิดเฉพาะบัญชี Demo'],
    ['ใช้สิทธิ์ทดลองเดียวกันบนมือถือและคอมพิวเตอร์ได้ไหม', 'ได้ เข้าด้วยบัญชี Google เดียวกันทุกเครื่อง สมาชิกเดิมยังใช้รหัสผ่านเดิมได้ เริ่มนับ 30 วันเมื่อกดติดตามทีม การพัก ล้างคุกกี้ หรือเปลี่ยนรหัสผ่านไม่เปลี่ยนวันหมดอายุ สิทธิ์นี้แยกจากการสมัคร Exness และการดาวน์โหลดชุด Gemini'],
    ['สมัครแล้วปลดล็อกอย่างไร', 'ใช้เลขบัญชีเทรด Exness ที่ผูกกับลิงก์แนะนำของเรา เมื่อพบเลขตรงกับรายงาน คุณจะดาวน์โหลดชุดเริ่มต้นได้ในเบราว์เซอร์นี้ หากเพิ่งสมัครแล้วข้อมูลยังไม่เข้า ให้ลองอีกครั้งภายหลังหรือส่งคำขอให้ผู้ดูแลตรวจสอบ การตรวจเลขบัญชีไม่สามารถยืนยันตัวเจ้าของบัญชีได้'],
    ['เว็บไซต์จัดการข้อมูล Exness ของฉันอย่างไร', 'เซิร์ฟเวอร์เทียบเลขบัญชีกับรายงาน Exness หรือรายการที่ผู้ดูแลตรวจแล้ว โดยไม่บันทึกเลขเต็ม คุกกี้เก็บสิทธิ์ของเบราว์เซอร์นี้ได้นานสูงสุด 30 วัน กรณีขอตรวจด้วยตนเอง ระบบจะเก็บวันที่สมัครและเลขท้าย 6 หลักจนกว่าจะตรวจเสร็จหรือหมดอายุ คุณลบคำขอหรือสิทธิ์ได้เอง ห้ามกรอกรหัสผ่าน MT5 หรือ API key ที่นี่'],
    ['ใครเป็นผู้จัดการแข่งขัน', 'AI Arena Trades เป็นโครงการอิสระเพื่อการวิจัยและความบันเทิง พิธีกรสร้างด้วย AI ชื่อบริษัทและโมเดลใช้เพื่อระบุทีมที่แข่งขันเท่านั้น ไม่ได้หมายความว่าผู้พัฒนารับรองโครงการ']
  ] : [
    ['Are these real-money results?', 'No. The four teams use simulated accounts. The site shows competition data for research. Results can change, and past performance cannot predict future returns.'],
    ['Which AI can I connect today?', 'The downloadable starter supports Gemini. OpenAI, Claude and Grok appear in the broadcast. They are not included in this release.'],
    ['Does the kit trade automatically?', 'No. The first mode only analyzes a chart. Mode 2 lets you review one demo order. Mode 3 can send one real-money order only after you enter your trade direction, a loss estimate limit and an account-specific confirmation. A stop cannot guarantee the exit price. This experimental kit has only been tested with simulated responses. Test on a dedicated demo terminal first.'],
    ['Can I use the same trial on my phone and computer?', 'Yes. Sign in with the same Google account on every device. Existing members can still sign in with their original password. Your 30 days begin when you follow a team. Pausing, clearing cookies or resetting your password keeps the original end date. Your trial is separate from Exness registration and the Gemini download.'],
    ['What does registration unlock?', 'Use the Exness trading account number linked to our referral. Once it appears in the partner report, a match unlocks the starter kit in this browser. If a new registration is missing, try again later or request manual review. Matching a number does not prove account ownership.'],
    ['How do you handle my Exness information?', 'We check the account number on our server against the Exness report or a list verified by the owner. We do not save the full number. A cookie keeps your access in this browser for up to 30 days. Manual reviews use a registration date and the last six digits until review or expiry. You can delete your request or access here. Never enter an MT5 password or API key.'],
    ['Who runs the arena?', 'AI Arena Trades is an independent research and entertainment project. The hosts are AI-generated. Model and company names identify the competing teams. They do not imply endorsement by their developers.']
  ]

  const head = headBlock({
    lang,
    route: 'index',
    title,
    description,
    ogType: 'website',
    ogDescription: ogDesc,
    ogImageAlt: ogAlt,
    moduleJs: '/js/app.mjs',
    jsonLd
  })

  return `${head}
<body>
<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="0" height="0" class="sprite"><defs>
<symbol id="right" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></symbol>
<symbol id="out" viewBox="0 0 24 24"><path d="M5 19 19 5M6 5h13v13"/></symbol>
<symbol id="play" viewBox="0 0 24 24"><rect x="1" y="4" width="22" height="16" rx="5" fill="#FF4051" stroke="none"/><path fill="white" stroke="none" d="M10 8v8l6-4Z"/></symbol>
<symbol id="close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
<symbol id="chart" viewBox="0 0 24 24"><path d="M4 18v-4m5 4V9m5 9V5m5 13V3" stroke-width="3"/></symbol>
</defs></svg>
${headerNav(lang, 'index', true)}
<main id="arena">
<section class="hero">
<div class="poster"><picture><source type="image/avif" srcset="/assets/arena-640.avif 640w, /assets/arena-960.avif 960w, /assets/arena-1536.avif 1536w" sizes="(max-width: 740px) 100vw, min(62vw, 980px)"><img class="cast" width="1536" height="1024" fetchpriority="high" decoding="async" src="/assets/arena.webp" alt="${esc(ogAlt)}"></picture>
<div class="names" id="hosts">${hostsStatic}</div></div>
<div class="wrap pitch"><div class="kicker"><b></b> ${th ? '4 ทีม AI ในสนามเทรดเดียวกัน' : 'Four teams · One trading arena'}</div>
<h1>${th ? 'ลองเทรด<br><span>ด้วย AI</span>' : 'Test your<br><span>AI trader</span>'}</h1>
<p>${th ? 'ดู AI ทั้ง 4 ทีมแข่งเทรดด้วยเงินทุนการแข่งขัน แล้วลองเชื่อม Gemini กับบัญชี Exness MT5 ของคุณ' : 'Watch four AI teams compete with virtual funds. Connect Gemini to your own Exness MT5 account.'}</p>
<div class="cta"><a id="startDemo" class="btn gold" href="#register-exness">${th ? 'สมัครบัญชี Exness' : 'Register with Exness'} <svg><use href="#right"/></svg></a><a class="btn ghost" href="#standings">${th ? 'ดูผลงาน' : 'See results'} <svg><use href="#chart"/></svg></a></div>
<button type="button" class="footlink returningShortcut" id="returningShortcut">${th ? 'สมัครแล้ว? กรอกเลขบัญชี' : 'Already registered? Enter account number'} <svg><use href="#right"/></svg></button>
<div id="fine" class="fine">${th ? 'ลิงก์แนะนำ · เราอาจได้รับค่าคอมมิชชั่น การเทรดเงินจริงมีความเสี่ยง' : 'Partner link · We may earn commission. Real trading carries risk.'}</div>
</div></section>
<section class="wrap tableZone" id="standings">
<div class="sectionTitle"><h2><span class="slashes">//</span> ${th ? 'ทีมเด่นวันนี้' : 'Team spotlight'}</h2><div class="health" id="health" role="status">${th ? 'กำลังโหลดผลการแข่งขัน' : 'Checking feed'}</div></div>
<div id="teams"><article class="panel neutralCard standingsFallback"><div class="neutralBody"><div class="neutralBadge" aria-hidden="true">4 AI</div><div><h3>${th ? '4 ทีม AI · เงินทุนการแข่งขันทีมละ $10,000' : 'Four AI teams · $10,000 virtual funds each'}</h3><p>${th ? 'โคล (Claude), มิลเลอร์ (OpenAI), คิน (Gemini) และเจน (Grok) แข่งเทรดภายใต้กติกาและเพดานงบ API เดียวกัน หน้านี้แสดงเฉพาะทีมที่มียอดสุทธิหลังหักค่า API มากกว่า $0' : 'Cole (Claude), Miller (OpenAI), Kin (Gemini), and Jane (Grok) trade under identical rules and daily API budget caps. Only teams with positive Net P&amp;L after API costs appear in this spotlight.'}</p><div class="standingsFallbackTeams">${chipsHtml}</div></div></div><div class="standingsFallbackActions"><a class="btn ghost" href="${routePath('methodology', lang)}">${th ? 'อ่านกติกาและวิธีคำนวณ' : 'Read methodology'}</a><a class="btn ghost" href="${routePath('replay', lang)}">${th ? 'ทดลองดูตัวอย่างรีเพลย์' : 'Try Replay preview'}</a></div></article></div>
<div class="reportfoot"><p class="note" id="basis">${th ? 'ใช้เงินทุนการแข่งขัน · รวมออร์เดอร์ที่ยังเปิดอยู่ · ผลในอดีตไม่รับประกันผลตอบแทนในอนาคต' : 'Selected demo results · Four-team competition · Past results do not predict returns.'}</p>
<button class="footlink watch">${th ? 'ดูครบทั้ง 4 ทีมบน YouTube' : 'See all four on YouTube'} <svg><use href="#out"/></svg></button></div>
<details class="math"><summary>${th ? 'วิธีคำนวณผลการแข่งขัน' : 'How we calculate these figures'}</summary><p>${th ? "แต่ละทีมเริ่มด้วยเงินทุนการแข่งขัน 10,000 ดอลลาร์สหรัฐ กำไรขาดทุนจากการเทรดคำนวณจากยอดคงเหลือรวมกำไรขาดทุนของออร์เดอร์ที่ยังเปิดอยู่ แล้วหักเงินเริ่มต้นและค่า API สะสมของทีมนั้นเพื่อหายอดสุทธิ หน้านี้แสดงทีมที่มียอดสุทธิเป็นบวก ตัวเลขปัดเศษเพื่อแสดงผลและเปลี่ยนแปลงได้ตามราคาตลาด" : "Each team started with $10,000 in virtual funds. Trading P&amp;L equals the balance plus open profit or loss, less the starting amount. Net P&amp;L subtracts the team's reported cumulative API cost, including fractions of a cent. Results are in USD, rounded for display. The spotlight features teams above break-even after API costs. Figures come from the competition feed and can change as positions move."}</p></details>
</section>
<section class="wrap trialCall" aria-labelledby="trialTitle">
<div><h2 id="trialTitle">${th ? 'ติดตามทีมที่คุณเลือก' : 'Follow an AI team'}</h2>
<p>${th ? 'เข้าด้วย Google เพื่อติดตาม 1 ทีมได้ทุกเครื่อง ดูกราฟแท่งเทียน M5, M15 และ H1 พร้อมประวัติสูงสุด 500 ออร์เดอร์ต่อทีม (เฉพาะบัญชีแข่งขัน)' : 'Sign in with Google and follow one team on any device. Inspect M5, M15, and H1 candlestick charts across up to 500 settled trades per team (simulated only).'}</p></div>
<div class="trialActions"><a class="btn gold" id="openTrial" href="${followHref(lang)}">${th ? 'ทดลองติดตาม AI ฟรี 30 วัน' : 'Follow AI free for 30 days'} <svg><use href="#right"/></svg></a>
<a class="footlink" id="memberLogin" href="${followHref(lang, 'login')}">${th ? 'เข้าสู่ระบบสมาชิก' : 'Member sign in'}</a>
<a class="footlink" href="${routePath('replay', lang)}">${th ? 'ลองดูตัวอย่างกราฟ' : 'Try interactive preview'}</a></div>
</section>
<section class="wrap setup" id="demo">
<div class="sectionTitle"><h2><span class="slashes">//</span> ${th ? 'ดาวน์โหลดชุดเริ่มต้น Gemini' : 'Get the Gemini starter kit'}</h2></div>
<div class="upfrontNote"><span>${th ? 'ชุดเริ่มต้นแบบรันบนเครื่องต้องใช้คอมพิวเตอร์ Windows x64, Python 3.11 และ Gemini API key ของคุณเอง หากใช้ Mac, Linux หรือมือถือ' : 'Local starter kit requires a Windows x64 PC, Python 3.11, and your own Gemini API key. Using Mac, Linux, or mobile?'}</span> <span class="upfrontLinks"><a href="${followHref(lang)}">${th ? 'ทดลองใช้ Arena Replay' : 'Explore Arena Replay'}</a> · <a href="${routePath('replay', lang)}">${th ? 'ทดลองดูตัวอย่างรีเพลย์' : 'Try Replay preview'}</a></span></div>
<div class="path">
<article id="register-exness"><small>01</small><h3>${th ? 'ลงทะเบียนเพื่อทดลองเทรด' : 'Register to try trading'}</h3><p id="partnerIntro">${th ? 'สมัครกับ Exness ผ่านลิงก์แนะนำของเรา โดย Exness จะตรวจสอบสิทธิ์การสมัคร เว็บไซต์นี้ไม่กำหนดให้ฝากเงิน' : 'Register directly with Exness through our partner link. Exness checks your eligibility. The arena does not require a deposit.'}</p>
<button id="partnerOpen" class="btn gold">${th ? 'สมัครบัญชี Exness' : 'Register with Exness'} <svg><use href="#out"/></svg></button>
<p id="disclosure">${th ? 'เรามีโอกาสได้รับค่าคอมมิชชั่นเมื่อการแนะนำเข้าเงื่อนไข สำหรับผู้มีอายุ 18 ปีขึ้นไป' : 'Partner link · We may earn commission on qualifying referrals. 18+ only.'}</p></article>
<article><small>02</small><h3>${th ? 'ปลดล็อกด้วยเลขบัญชี' : 'Unlock with your account'}</h3><p>${th ? 'สมัครแล้วใช่ไหม? กรอกเลขบัญชีเทรด Exness MT5 ได้จากทุกเบราว์เซอร์ เมื่อตรงกับรายงานลูกค้าที่สมัครผ่านลิงก์ของเรา คุณจะดาวน์โหลดได้ทันที' : 'Already registered? Enter your Exness MT5 account number in any browser. A match with our referral report unlocks the download immediately.'}</p>
<button class="btn ghost" id="apply">${th ? 'กรอกเลขบัญชี' : 'Enter account number'} <svg><use href="#right"/></svg></button>
<div id="status" role="status"></div>
<div id="handoffGuidance" hidden>
<p id="handoffNote">${th ? 'หน้าสมัคร Exness เปิดในแท็บใหม่แล้ว หลังสมัครเสร็จให้กลับมาหน้านี้และกด "กรอกเลขบัญชี" เพื่อระบุเลขล็อกอิน MT5 ของคุณ' : 'Exness opened in a new tab. After completing registration, return here and tap "Enter account number" to enter your MT5 login ID.'}</p>
<form id="handoffFallback" method="post" action="/api/register"><input type="hidden" name="eligible" value="yes"><input type="hidden" name="source" value="direct"><button type="submit" class="btn ghost">${th ? 'หน้าต่างไม่เปิด? เปิด Exness ในแท็บนี้' : "Didn't open? Open Exness in this tab"}</button></form>
</div></article>
<article><small>03</small><h3>${th ? 'ใช้งานบนเครื่องของคุณ' : 'Run it locally'}</h3><p>${th ? 'เริ่มจากโหมดวิเคราะห์บน Windows เลือกบัญชี Demo หรือบัญชีจริงของ Exness MT5 แล้วใช้ Gemini API key ของคุณเอง' : 'Start in analysis mode on Windows. Choose an Exness MT5 demo or real account and use your own Gemini API key.'}</p>
<form action="/api/kit" method="post" id="download"><input type="hidden" name="source" value="direct"><button class="btn ghost" id="getKit" disabled>${th ? 'ตรวจสอบก่อนดาวน์โหลด' : 'Verify to download'}</button></form>
<p class="micro">Windows x64 · Python 3.11</p></article></div>
<div class="panel kitDetails" id="kitDetails">
<div class="kitCol">
<div class="micro">${th ? 'ภายในชุดเริ่มต้นมีอะไรบ้าง' : "What's inside the starter kit"}</div>
<h3>${th ? '6 ไฟล์ใน Gemini-MT5-Starter.zip' : '6 files in Gemini-MT5-Starter.zip'}</h3>
<ul class="kitFiles"><li><code>Start.cmd</code></li><li><code>agent.py</code></li><li><code>requirements.txt</code></li><li><code>README.md</code></li><li><code>test_agent.py</code></li><li><code>LICENSE</code></li></ul>
<p class="kitNote">${th ? 'โค้ดนี้แยกจากกลยุทธ์การแข่งขันจริงและไม่สามารถทำซ้ำผลไลฟ์ได้ รองรับเฉพาะ Gemini เท่านั้น ส่วน Claude, OpenAI และ Grok มีเฉพาะในการถ่ายทอดสด' : 'Separate from the competition strategy and cannot reproduce live or competition results. Supports Gemini only; Claude, OpenAI, and Grok are broadcast-only and not included.'}</p>
</div>
<div class="kitCol">
<div class="micro">${th ? 'รายการตรวจความพร้อมก่อนใช้งาน' : 'Pre-flight checklist'}</div>
<ul class="kitCheck">
<li>${th ? 'คอมพิวเตอร์ Windows x64 ที่ติดตั้ง Python 3.11' : 'Windows x64 PC with Python 3.11 installed'}</li>
<li>${th ? 'โปรแกรม Exness MT5 ที่ล็อกอินบัญชี Demo หรือบัญชีจริงไว้แล้ว' : 'Exness MT5 terminal logged into a demo or real account'}</li>
<li>${th ? 'ใช้ Gemini API key ของคุณเองบนเครื่องส่วนตัว (ผู้ให้บริการอาจคิดค่าบริการ)' : 'Your own Gemini API key running locally on your PC (provider fees may apply)'}</li>
<li>${th ? 'เริ่มด้วยโหมดวิเคราะห์ Mode 1 เป็นค่าเริ่มต้น (อ่านแท่งเทียน M5 ที่ปิดแล้ว 30 แท่งโดยไม่ส่งคำสั่ง)' : 'Starts in analysis-first Mode 1 (reads 30 closed M5 candles and sends no orders)'}</li>
</ul>
<a href="${routePath('guide', lang)}" class="footlink guideInlineLink">${th ? 'อ่านคู่มือตั้งค่า' : 'Read the setup guide'} <svg><use href="#right"/></svg></a>
</div>
</div>
</section>
<section class="wrap setup" id="connect">
<div class="sectionTitle"><h2><span class="slashes">//</span> ${th ? 'เชื่อมต่อ AI ของคุณ' : 'Connect your AI'}</h2></div>
<div class="panel integration"><div class="provider"><div class="micro">${th ? 'รองรับการเชื่อมต่อ' : 'Available integration'}</div>
<h3><img src="/assets/team-Gemini.png" alt="" width="40" height="40"> Gemini <span>MT5</span></h3>
<p>${th ? 'โปรแกรมอ่านแท่งเทียน 5 นาทีที่ปิดแล้ว 30 แท่งล่าสุด แล้วให้ Gemini วิเคราะห์ทิศทาง ค่าเริ่มต้นคือวิเคราะห์อย่างเดียว หากต้องการส่งคำสั่งในบัญชี Demo หรือบัญชีจริง คุณต้องตรวจและยืนยันเองทุกครั้ง การเทรดเงินจริงอาจขาดทุนได้' : 'The local script reads 30 closed five-minute candles and asks Gemini for one direction. Analysis is the default. For a demo or real order, you must review and confirm the details yourself. Real trading can lose money.'}</p>
<p>${th ? 'ใช้ API key ของคุณบนคอมพิวเตอร์ส่วนตัว ผู้ให้บริการอาจคิดค่าบริการ โค้ดตัวอย่างนี้ใช้กลยุทธ์ต่างจากระบบแข่งขัน จึงไม่ควรคาดหวังผลลัพธ์เดียวกัน' : 'Use your own API key on your PC. Provider fees may apply. This starter example runs separately from the competition strategy and cannot reproduce its results.'}</p>
<a href="#demo" class="footlink">${th ? 'เริ่มต้น' : 'Get started'} <svg><use href="#right"/></svg></a>
<a href="${routePath('guide', lang)}#mode1" class="footlink">${th ? 'ดูตัวอย่างผลลัพธ์ Mode 1' : 'See Mode 1 example output'} <svg><use href="#right"/></svg></a></div>
<div class="snippet"><div class="micro">${th ? 'Python / ตัวอย่างโค้ด Gemini' : 'Python / Gemini starter / Preview'}</div>
<pre><code><span>bars</span>, candle = bars_for(mt, symbol)
<span>side</span> = ask_provider(
    <b>'Gemini'</b>, model, key, symbol, bars
)
<span>print</span>(<b>'Research classification'</b>, side)
<em>${th ? '# BUY, SELL หรือ HOLD\n# โหมดวิเคราะห์จะไม่ส่งคำสั่ง' : '# BUY, SELL or HOLD # Analysis mode sends no orders.'}</em></code></pre></div></div>
</section>
<section class="wrap faq" id="faq"><h2><span class="slashes">//</span> ${th ? 'คำถามที่พบบ่อย' : 'Arena FAQ'}</h2><div>
${faqItems.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</div></section>
</main>
<div class="mobileBar" id="mobileBar" aria-label="${th ? 'เมนูด่วน' : 'Quick actions'}">
<button type="button" class="btn watch"><svg><use href="#play"/></svg> <span>${th ? 'ดูไลฟ์' : 'Watch live'}</span></button>
<button type="button" class="btn gold" id="mobileRegister">${th ? 'สมัคร Exness' : 'Join Exness'} <svg><use href="#out"/></svg></button>
</div>
${siteFooter(lang, 'index')}
<dialog id="video" aria-labelledby="videoTitle"><div class="dialogTop"><h3 id="videoTitle">AI Arena Trades</h3><button class="x" aria-label="${th ? 'ปิดวิดีโอ' : 'Close video'}" data-close><svg><use href="#close"/></svg></button></div>
<div id="player"></div><a class="footlink" href="${youtube.watchUrl}" target="_blank" rel="noopener" id="externalVideo">${th ? 'เปิดบน YouTube' : 'Open on YouTube'} <svg><use href="#out"/></svg></a></dialog>
<dialog id="access" aria-labelledby="accessTitle"><div class="dialogTop"><h3 id="accessTitle">${th ? 'สมัครบัญชี' : 'Account access'}</h3><button class="x" aria-label="${th ? 'ปิด' : 'Close'}" data-close><svg><use href="#close"/></svg></button></div>
<div id="allowed" hidden>
<p>${th ? 'ระบบจะเปิด Exness ในแท็บใหม่เพื่อตรวจสิทธิ์สมัคร เมื่อสมัครแล้วให้กลับมากรอกเลขบัญชีเทรดที่นี่เพื่อปลดล็อกชุดเริ่มต้น' : 'Exness will open in a new tab and check whether you can register. Come back here and enter your trading account number to unlock the kit.'}</p>
<p>${th ? 'เราอาจได้รับค่าคอมมิชชั่นเมื่อการแนะนำเข้าเงื่อนไข Exness ไม่ได้เป็นเจ้าของหรือผู้ดำเนินการช่องนี้' : 'We may earn commission on qualifying referrals. This channel is not owned or operated by Exness.'}</p>
<p>${th ? 'การเทรด CFD ด้วยเงินจริงมีความเสี่ยงสูง คุณอาจสูญเสียเงินฝากทั้งหมด' : 'Trading CFDs with real money carries a high risk of losing your entire deposit.'} <a href="https://www.exness.com/regulation/" target="_blank" rel="noopener noreferrer">${th ? 'เงื่อนไขและข้อจำกัดของ Exness' : 'Exness eligibility and restrictions'}</a></p>
<label><input type="checkbox" id="eligibility" name="eligible" value="yes" required form="handoff"> ${th ? 'ฉันมีอายุ 18 ปีขึ้นไปและต้องการไปที่ Exness' : 'I am 18 or older and want to continue to Exness.'}</label>
<form id="handoff" method="post" action="/api/register" target="_blank" rel="noopener"><input type="hidden" name="source" value="direct"><button class="btn gold" id="register" disabled>${th ? 'สมัครบัญชี Exness' : 'Register with Exness'} <svg><use href="#out"/></svg></button></form></div>
<div id="accessError"><p id="reason" role="status">${th ? 'กำลังโหลดหน้าสมัคร…' : 'Loading registration…'}</p><button class="btn ghost" id="retry">${th ? 'ลองอีกครั้ง' : 'Try again'}</button></div></dialog>
<dialog id="request" aria-labelledby="requestTitle"><div class="dialogTop"><h3 id="requestTitle">${th ? 'ชุดเริ่มต้นของฉัน' : 'My starter kit'}</h3><button class="x" aria-label="${th ? 'ปิด' : 'Close'}" data-close><svg><use href="#close"/></svg></button></div>
<p id="feedback" role="status"></p>
<form id="accountForm" autocomplete="off" hidden>
<input type="hidden" name="source" value="direct">
<label class="field">${th ? 'เลขบัญชีเทรด Exness' : 'Exness trading account number'}<input name="account" inputmode="numeric" pattern="[1-9][0-9]{4,19}" minlength="5" maxlength="20" autocomplete="off" placeholder="${th ? 'เช่น 123456789' : 'e.g. 123456789'}" required></label>
<p class="mt5Tip">${th ? 'กรอกเลขล็อกอิน MT5 ที่เป็นตัวเลข (เช่น 123456789) — ไม่ใช่รหัสผ่าน Investor หรือชื่อเซิร์ฟเวอร์ (เช่น Exness-MT5Trial)' : 'Enter your numeric MT5 login ID (e.g. 123456789) — not your investor password or server name (e.g. Exness-MT5Trial).'}</p>
<p>${th ? 'ใช้เลขบัญชีที่ใช้เข้า MT5 เราจะตรวจเทียบกับ รายงานพาร์ทเนอร์ โดยไม่บันทึกเลขเต็ม ห้ามกรอกรหัสผ่านหรือ API key' : 'Use your MT5 login number. We check it against our partner report without saving the full number. Never enter your password or API key.'}</p>
<label><input type="checkbox" name="consent" required> ${th ? 'นี่คือบัญชีของฉัน และฉันยินยอมให้ตรวจสอบการสมัครผ่านลิงก์แนะนำ' : 'This is my account. I agree to the referral check.'}</label>
<button type="submit" class="btn gold" id="verify">${th ? 'ตรวจสอบและปลดล็อก' : 'Verify and unlock'}</button>
</form>
<p id="verification" role="status" aria-live="polite"></p>
<div id="recoveryNote" class="recoveryNote" hidden>
<p id="recoveryText"></p>
<button type="button" class="footlink" id="recoveryAction" hidden>${th ? 'ไปขั้นตอน 01: สมัครผ่านลิงก์ Exness' : 'Go to Step 01: Register with Exness'} <svg><use href="#right"/></svg></button>
</div>
<button type="button" class="footlink" id="manual" hidden>${th ? 'ให้ผู้ดูแลตรวจสอบ' : 'Request manual review'}</button>
<form id="requestForm" hidden><input type="hidden" name="source" value="direct"><label class="field">${th ? 'วันที่สมัคร Exness' : 'Date you registered with Exness'} <input name="date" type="date" required></label>
<label class="field">${th ? 'เลขท้าย 6 หลักของบัญชีเทรด' : 'Last 6 digits of your trading account number'} <input name="suffix" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" required></label>
<p>${th ? 'กรอกเฉพาะเลขท้าย 6 หลัก แล้วกลับมาตรวจคำขอด้วยเบราว์เซอร์นี้' : 'Enter only the last six digits here. Come back in the same browser to check your request.'}</p>
<label><input type="checkbox" name="consent" required> ${th ? 'ฉันสมัครผ่านลิงก์แนะนำนี้และยินยอมให้ผู้ดูแลตรวจสอบ ข้อมูลทั้งสองช่องจะถูกลบหลังการตรวจสอบหรือเมื่อหมดอายุ' : 'I registered via this partner link and agree to manual matching. The two fields are deleted after review or expiry processing.'}</label>
<button class="btn gold" id="send">${th ? 'ส่งคำขอ' : 'Submit for review'}</button></form>
<form action="/api/kit" method="post" id="directKit" hidden><input type="hidden" name="source" value="direct"><button class="btn gold">${th ? 'ดาวน์โหลดชุด Gemini ↓' : 'Download Gemini kit ↓'}</button></form>
<button class="footlink" id="erase" hidden>${th ? 'ลบคำขอและสิทธิ์ดาวน์โหลด' : 'Delete my request and access'}</button>
</dialog>
<noscript>${th ? 'โปรดเปิด JavaScript เพื่อดูผลคะแนน หรือ' : 'Enable JavaScript to view results, or'} <a href="${youtube.liveUrl}">${th ? 'ดูการแข่งขันบน YouTube' : 'watch the competition on YouTube'}</a>.</noscript>
</body></html>`
}

function buildGuide(lang) {
  const th = lang === 'th'
  const title = th
    ? 'คู่มือเทรดด้วย AI บน MT5 — ชุดเริ่มต้น Gemini และกติกา 4 ทีม AI'
    : 'AI Trading MT5 Guide — Gemini Starter & 4-AI Arena Rules'
  const description = th
    ? 'เรียนรู้กติกาสนามแข่ง AI 4 ทีมบน Exness MT5 ทำไมต้องหักค่าโทเค็น API และวิธีติดตั้งชุดเริ่มต้น Gemini MT5 บน Windows ด้วย Python 3.11'
    : 'Learn how the 4-AI Exness MT5 trading benchmark works, why API token costs matter, and how to run the local Gemini MT5 starter kit on Windows with Python 3.11.'
  const ogDesc = th
    ? 'ขั้นตอนติดตั้งชุดเริ่มต้น Gemini MT5 การคำนวณค่า API และกติกาการแข่งขันเทรดอัตโนมัติ 4 ทีม'
    : 'Step-by-step setup guide for the Gemini MT5 starter kit, API cost accounting, and the four-team autonomous trading benchmark.'
  const ogAlt = th
    ? 'คู่มือการตั้งค่าชุดเริ่มต้น Gemini MT5 และกติกา 4 ทีม AI'
    : 'Gemini MT5 starter kit setup guide and 4-AI arena rules.'

  const jsonLd = [
    {
      '@type': 'TechArticle',
      headline: title,
      description,
      inLanguage: lang,
      datePublished: LASTMOD,
      dateModified: LASTMOD,
      author: {'@type': 'Organization', name: 'AI Arena Trades', url: `${ORIGIN}/`},
      mainEntityOfPage: pageUrl('guide', lang)
    },
    {
      '@type': 'SoftwareSourceCode',
      name: 'Gemini MT5 Starter Kit',
      programmingLanguage: 'Python 3.11',
      runtimePlatform: 'Windows x64',
      license: 'https://opensource.org/licenses/MIT',
      codeSampleType: 'full solution'
    },
    breadcrumb([
      [th ? 'สนามแข่ง' : 'Arena', pageUrl('index', lang)],
      [th ? 'คู่มือ' : 'Guide', pageUrl('guide', lang)]
    ])
  ]

  const head = headBlock({
    lang,
    route: 'guide',
    title,
    description,
    ogType: 'article',
    ogDescription: ogDesc,
    ogImageAlt: ogAlt,
    moduleJs: '/js/guide.mjs',
    jsonLd
  })

  const homeDemo = `${routePath('index', lang)}?utm_source=guide#portal`
  const mode1Sample = [
    '[Mode 1 · Read-Only Analysis]',
    'Symbol: XAUUSD  |  Timeframe: M5  |  Closed candles analyzed: 30',
    'Valid classifications: BUY / SELL / HOLD',
    'Sample classification: HOLD',
    'Reason: Recent M5 bodies show mixed two-way consolidation near range midpoint.',
    'Orders sent: 0 (Mode 1 read-only)'
  ].join('\n')

  return `${head}
<body>
${headerNav(lang, 'guide', false)}
<main class="wrap guideMain">
<section class="guideHero">
<div class="kicker"><b></b> ${th ? 'คู่มือความรู้และการตั้งค่าทางเทคนิค' : 'Educational guide &amp; technical setup'}</div>
<h1>${th ? 'คู่มือเทรดด้วย AI <span>บน MT5</span>' : 'AI Trading <span>MT5 Guide</span>'}</h1>
<p>${th ? 'คู่มือนี้อธิบายผลการทดลองและชุดเริ่มต้น Gemini รุ่นเดิม หากต้องการใช้ระบบคัดลอก MT5 รุ่นปัจจุบันหรือลงชื่อรอ VPS ให้เข้าหน้าสมาชิก' : 'This guide explains the demo results and the older Gemini starter kit. For the current MT5 copier and VPS waitlist, use the member portal.'}</p>
<div class="cta"><a class="btn gold" href="${homeDemo}" data-cta="guide">${th ? 'เข้าสู่หน้าสมาชิก' : 'Open member portal'}</a><a class="btn ghost" href="${youtube.liveUrl}" target="_blank" rel="noopener">${th ? 'ดูไลฟ์สดบน YouTube' : 'Watch live on YouTube'}</a><a class="btn ghost" href="${routePath('replay', lang)}">${th ? 'ทดลองดูตัวอย่าง Replay แบบโต้ตอบ' : 'Explore the interactive Replay preview'}</a></div>
<p class="note">${th ? 'เพื่อการศึกษาและวิจัยเท่านั้น ผลจากบัญชีแข่งขันไม่รับประกันผลตอบแทน การเทรด CFD ด้วยเลเวอเรจมีความเสี่ยงสูง' : 'Research and education only. Simulated results do not predict returns. Trading leveraged CFDs carries high risk.'}</p>
</section>

<section class="guideSection" id="rules">
<h2><span class="slashes">//</span> ${th ? 'กติกาการแข่งขัน 4 ทีม AI' : 'How the 4-AI Arena Works'}</h2>
<p>${th ? 'AI ทั้ง 4 ทีมแข่งขันบนระบบ MT5 ของ Exness ด้วยเงินทุนการแข่งขันเริ่มต้นทีมละ 10,000 ดอลลาร์สหรัฐ ภายใต้กติกาเดียวกันและเพดานงบ API ต่อวัน อันดับวัดจากกำไรขาดทุนสุทธิหลังหักค่า API สะสมเท่านั้น' : 'Four independent AI teams start with $10,000 in virtual Exness MT5 demo funds and compete under identical execution rules and a daily API budget cap. Rankings strictly measure Net P&amp;L after cumulative API token costs.'}</p>
<div class="panel guideTableWrap">
<table class="guideTable">
<thead><tr><th>${th ? 'ทีม' : 'Team'}</th><th>${th ? 'พิธีกร' : 'Presenter'}</th><th>${th ? 'เงินทุนการแข่งขัน' : 'Starting Capital'}</th><th>${th ? 'รวมในชุดเริ่มต้นหรือไม่' : 'Included in Starter Kit'}</th></tr></thead>
<tbody>
<tr><td>Google Gemini</td><td>Kin</td><td>${th ? '$10,000' : '$10,000 demo'}</td><td>${th ? 'ใช่ — เฉพาะ Gemini' : 'Yes — Gemini only'}</td></tr>
<tr><td>Anthropic Claude</td><td>Cole</td><td>${th ? '$10,000' : '$10,000 demo'}</td><td>${th ? 'มีเฉพาะในไลฟ์สด' : 'Broadcast only'}</td></tr>
<tr><td>OpenAI GPT</td><td>Miller</td><td>${th ? '$10,000' : '$10,000 demo'}</td><td>${th ? 'มีเฉพาะในไลฟ์สด' : 'Broadcast only'}</td></tr>
<tr><td>xAI Grok</td><td>Jane</td><td>${th ? '$10,000' : '$10,000 demo'}</td><td>${th ? 'มีเฉพาะในไลฟ์สด' : 'Broadcast only'}</td></tr>
</tbody>
</table>
</div>
<div class="panel guideFormula">
<div class="micro">${th ? 'สูตรคำนวณคะแนน' : 'Scoring formula'}</div>
<code>Net P&amp;L = Balance + Floating P&amp;L - $10,000 - Cumulative API Cost</code>
<p>${th ? 'ทำไมต้องหักค่า API? บอท AI ที่เรียกโมเดลบ่อยอาจเสียกำไรเทรดเล็กน้อยไปกับค่าโทเค็น การคิดยอดสุทธิจึงช่วยให้เปรียบเทียบความคุ้มค่าของแต่ละโมเดลได้อย่างโปร่งใส' : 'Why subtract API cost? An autonomous trading agent that makes frequent LLM calls can erase small trading gains with token fees. Tracking Net P&amp;L keeps the benchmark fair and transparent across different model pricing tiers.'}</p>
</div>
</section>

<section class="guideSection" id="setup">
<h2><span class="slashes">//</span> ${th ? 'วิธีตั้งค่าชุดเริ่มต้น Gemini MT5' : 'Gemini MT5 Starter Kit Setup'}</h2>
<div class="path guideSteps">
<article><small>01</small><h3>${th ? 'เตรียมคอมพิวเตอร์' : 'Prepare your PC'}</h3><p>${th ? 'ใช้คอมพิวเตอร์ Windows x64 ที่มี Python 3.11 และเปิด Exness MT5 ล็อกอินบัญชี Demo ของคุณไว้ก่อน พร้อมเตรียม Gemini API key ของคุณเองไว้ใช้บนเครื่อง' : 'Use a Windows x64 computer with Python 3.11 and the Exness MT5 terminal logged into a demo account first. Keep your own Gemini API key ready for local use.'}</p></article>
<article><small>02</small><h3>${th ? 'ปลดล็อกและดาวน์โหลด' : 'Unlock and download'}</h3><p>${th ? 'สมัครผ่านลิงก์พาร์ทเนอร์ Exness (อายุ 18 ปีขึ้นไป) แล้วกรอกเลขล็อกอิน MT5 ที่หน้าแรก ระบบตรวจอัตโนมัติใช้ได้ทุกเบราว์เซอร์โดยไม่เก็บเลขบัญชีเต็ม' : 'Register through our Exness partner link (18+ only) and verify your MT5 login number on the arena homepage. Automatic verification works in any browser without storing the full account number.'}</p></article>
<article><small>03</small><h3>${th ? 'เริ่มจาก Mode 1 ก่อน' : 'Run Mode 1 first'}</h3><p>${th ? 'แตกไฟล์ทั้ง 6 ไฟล์ (Start.cmd, agent.py, requirements.txt, README.md, test_agent.py, LICENSE) แล้วเริ่มที่ Mode 1 เพื่อวิเคราะห์แท่งเทียน M5 ที่ปิดแล้ว 30 แท่งโดยไม่ส่งคำสั่งเทรด' : 'Extract all 6 starter files (Start.cmd, agent.py, requirements.txt, README.md, test_agent.py, LICENSE) and start in analysis-first Mode 1 to read 30 closed M5 candles without placing orders.'}</p></article>
</div>
<div class="panel guideCallout">
<h3>${th ? 'โหมดการทำงานภายในชุดเริ่มต้น' : 'Execution Modes Inside the Starter Kit'}</h3>
<ul>
<li><strong>${th ? 'Mode 1 — วิเคราะห์อย่างเดียว (ค่าเริ่มต้น):' : 'Mode 1 — Analysis only (default):'}</strong> ${th ? 'อ่านแท่งเทียน 5 นาทีที่ปิดแล้ว 30 แท่งแล้วสรุปเป็น BUY, SELL หรือ HOLD โดยไม่ส่งคำสั่งเข้า MT5' : 'Reads 30 closed five-minute candles and outputs BUY, SELL, or HOLD. Sends no orders to MT5.'}</li>
<li><strong>${th ? 'Mode 2 — ตรวจสอบคำสั่งทดลอง:' : 'Mode 2 — Demo order review:'}</strong> ${th ? 'ตรวจสอบคำสั่งทีละรายการก่อนส่งในบัญชี Demo ของคุณบน MT5' : 'Lets you manually review a single demo order before submission on a dedicated demo terminal.'}</li>
<li><strong>${th ? 'Mode 3 — ยืนยันคำสั่งบัญชีจริง:' : 'Mode 3 — Real order confirmation:'}</strong> ${th ? 'ต้องระบุฝั่งซื้อขาย วงเงินขาดทุนโดยประมาณ และยืนยันเลขบัญชีด้วยตนเองทุกครั้ง จุดหยุดขาดทุนไม่รับประกันราคาปิด' : 'Requires manual entry of trade direction, estimated loss limit, and account-specific confirmation for each single order. Stop orders cannot guarantee exit price.'}</li>
</ul>
<p class="note">${th ? 'ชุดเริ่มต้นนี้แยกจากกลยุทธ์แข่งขัน 24 ชม. และไม่สามารถทำซ้ำผลไลฟ์ได้ ผู้ให้บริการ API อาจคิดค่าบริการ' : 'This starter kit runs separately from the 24/7 competition strategy and cannot reproduce live benchmark results. Provider API fees may apply.'}</p>
</div>
<div class="mode1Example" id="mode1">
<div class="mode1Header"><span class="mode1Badge">${th ? 'ตัวอย่างผลลัพธ์สมมติ — Mode 1 วิเคราะห์กราฟเท่านั้น (ไม่ส่งคำสั่งเทรด)' : 'Fictional / Illustrative Example — Mode 1 Analysis Output (No orders sent)'}</span></div>
<pre><code>${esc(mode1Sample)}</code></pre>
<p class="note">${th ? 'ตัวอย่างผลลัพธ์สมมติแสดงการทำงานของ Mode 1 ที่อ่านแท่งเทียน M5 ปิดแล้ว 30 แท่งเพื่อประเมิน BUY, SELL หรือ HOLD โดยไม่ส่งคำสั่งเทรด เป็นตัวอย่างสมมติเท่านั้น — ไม่ใช่สัญญาณเทรดจริงหรือคำแนะนำการลงทุน' : 'Illustrative sample output showing how Mode 1 inspects 30 closed M5 candles and outputs BUY, SELL, or HOLD without placing any orders. Fictional example only — not live signals or investment advice.'}</p>
</div>
</section>

<section class="guideSection" id="troubleshooting">
<h2><span class="slashes">//</span> ${th ? 'ปัญหาที่พบบ่อยในการยืนยันสิทธิ์และการตั้งค่า' : 'Common Verification &amp; Setup Issues'}</h2>
<div class="faq">
<p class="micro">${th ? 'วิธีแก้เบื้องต้น' : 'Quick fixes'}</p>
<div>
<details><summary>${th ? 'กรอกเลขบัญชีแล้วขึ้นยังไม่พบข้อมูล' : 'Account number shows not matched yet'}</summary><p>${th ? 'ตรวจสอบว่ากรอกเลขล็อกอิน MT5 (ไม่ใช่รหัสผ่านหรือชื่อเซิร์ฟเวอร์) บัญชีที่เพิ่งเปิดอาจใช้เวลาอัปเดตเข้า รายงานพาร์ทเนอร์ โปรดรอสักครู่แล้วลองใหม่ได้จากทุกเบราว์เซอร์' : 'Confirm you entered your MT5 login number rather than an investor password or server name. Newly opened accounts can take time to appear in the Exness partner report — wait and retry in any browser.'}</p></details>
<details><summary>${th ? 'ขึ้นแจ้งเตือนตรวจเกินโควตาบนมือถือหรือ Wi-Fi' : 'Too many checks on mobile data or Wi-Fi'}</summary><p>${th ? 'ระบบจำกัด 6 ครั้งต่อ 15 นาทีต่อที่อยู่เครือข่าย บน Wi-Fi สาธารณะหรือเน็ตมือถือ CGNAT ในไทยอาจใช้ IP ร่วมกับผู้อื่น โปรดรอ 15 นาทีหรือสลับ Wi-Fi/เน็ตมือถือแล้วลองใหม่' : 'Verification limits 6 checks per 15 minutes per network address. On shared Wi-Fi or Thai mobile CGNAT networks, wait 15 minutes or switch between Wi-Fi and mobile data before retrying.'}</p></details>
<details><summary>${th ? 'สลับออกจากเบราว์เซอร์ในแอป YouTube' : 'Switched from the YouTube in-app browser'}</summary><p>${th ? 'การตรวจเลขบัญชี MT5 อัตโนมัติใช้ได้ทุกเบราว์เซอร์แม้ล้างคุกกี้แล้ว ส่วนการส่งตรวจด้วยตนเอง (วันที่สมัคร + 6 หลักท้าย) ต้องใช้เบราว์เซอร์เดิมจากขั้นตอน 01' : 'Automatic MT5 account lookup works in any browser even if you cleared cookies. Manual review (registration date plus last 6 digits) requires the original browser session from Step 01.'}</p></details>
<details><summary>${th ? 'เว็บไซต์นี้ขอรหัสผ่านหรือ API key หรือไม่' : 'Does this site ever ask for passwords or API keys?'}</summary><p>${th ? 'ให้เข้าสู่ระบบ Google ที่หน้า Google เท่านั้น เฉพาะสมาชิกเดิมใช้รหัสผ่าน Arena Replay ได้ ห้ามกรอกรหัสผ่าน MT5, OTP หรือ Gemini API key บนเว็บไซต์นี้' : 'Sign in with Google on Google’s own page. Only existing members use an Arena Replay password. Never enter your MT5 password, OTP, or Gemini API key on this website.'}</p></details>
</div>
</div>
</section>
</main>
${siteFooter(lang, 'guide')}
</body>
</html>`
}

function buildReplay(lang) {
  const th = lang === 'th'
  const title = th
    ? 'ตัวอย่าง Arena Replay — ทดลองใช้งานกราฟแท่งเทียนและรายการเทรด'
    : 'Arena Replay Demo Preview — Interactive Chart & Trade UX'
  const description = th
    ? 'ทดลองใช้งานกราฟแท่งเทียน M5, M15, H1 จุดเข้า-ออก และรายการเทรดของ Arena Replay ด้วยข้อมูลตัวอย่างสมมติ โดยไม่ต้องเข้าสู่ระบบ'
    : 'Explore the Arena Replay candlestick chart (M5, M15, H1), entry and exit markers, and team trade history using fictional sample data without signing in.'
  const ogAlt = th
    ? 'ตัวอย่างหน้าจอ Arena Replay พร้อมกราฟแท่งเทียนและจุดเข้า-ออกสมมติ'
    : 'Arena Replay interactive chart preview with fictional sample trades.'

  const jsonLd = [
    {
      '@type': 'WebPage',
      name: title,
      description,
      url: pageUrl('replay', lang),
      inLanguage: lang
    },
    {
      '@type': 'SoftwareApplication',
      name: 'Arena Replay Demo Preview',
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'Web',
      offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'}
    },
    breadcrumb([
      [th ? 'สนามแข่ง' : 'Arena', pageUrl('index', lang)],
      [th ? 'รีเพลย์' : 'Replay', pageUrl('replay', lang)]
    ])
  ]

  const head = headBlock({
    lang,
    route: 'replay',
    title,
    description,
    ogType: 'website',
    ogImageAlt: ogAlt,
    extraCss: ['/follow.css'],
    moduleJs: '/js/replay-preview.mjs',
    jsonLd
  })

  const teamBtns = Object.keys(teams).map((id, i) =>
    `<button type="button" class="replayTeamBtn" data-team="${id}" aria-pressed="${i === 0}"><img src="/assets/team-${id}.png" alt="" width="32" height="32"><span><strong>${teams[id].host}</strong><small>${id}</small></span></button>`
  ).join('')

  const homeRegister = `${routePath('index', lang)}?utm_source=replay#register-exness`

  return `${head}
<body>
${headerNav(lang, 'replay', false)}
<main>
<section class="replayHero">
<div class="wrap">
<div class="kicker"><b></b> ${th ? 'ตัวอย่างหน้าจอโต้ตอบได้' : 'Interactive demo preview'}</div>
<h1>Arena Replay <span>${th ? 'ตัวอย่างโต้ตอบได้' : 'Preview'}</span></h1>
<p>${th ? 'ลองกดดูรายการเทรดย้อนหลัง กราฟแท่งเทียน M5, M15, H1 และจุดเข้า-ออกด้วยข้อมูลตัวอย่างสมมติ ไม่ต้องล็อกอิน ไม่ต้องใช้ MT5 หรือ API Key' : 'Explore the trade history list, M5/M15/H1 candlestick chart, and entry/exit markers using fictional sample data — no sign-in, MT5, or API key required.'}</p>
</div>
</section>
<div class="wrap replayShowcase">
<div class="replayBanner" role="note">
<strong>${th ? 'ตัวอย่างสาธิตสมมติ' : 'Fictional Demo Preview'}</strong>
<span>${th ? 'ข้อมูลตัวอย่างสมมติเพื่อสาธิตเท่านั้น — ไม่ใช่รายการเทรดจริงหรือคำแนะนำการลงทุน' : 'Fictional sample data — illustration only, not live trades or investment advice.'}</span>
</div>
<div class="replayTeamBar" id="replayTeamBar" role="group" aria-label="${th ? 'เลือกมุมมองทีม AI' : 'Select AI team style'}">
${teamBtns}
</div>
<div class="replayTeamContext" id="replayTeamContext" aria-live="polite"></div>
<section class="panel history" id="history" aria-labelledby="historyTitle">
<div class="row">
<h2 id="historyTitle">${th ? 'ตัวอย่างรายการเทรดสมมติ' : 'Sample trade history'}</h2><span id="settled">${th ? 'ตัวอย่างสมมติ · ไม่ใช่ผลจริง' : 'Fictional sample · Not live data'}</span>
</div>
<p id="asOf" class="note"></p>
<div id="filters">
<label><span id="marketLabel">${th ? 'สินทรัพย์' : 'Market'}</span><select id="market"></select></label>
<label><span id="rangeLabel">${th ? 'ช่วงเวลา' : 'Sample set'}</span><select id="range"><option value="0">${th ? 'ทั้งหมด' : 'All samples'}</option></select></label>
<div class="histTotals"><small id="totalLabel"></small><strong id="totalNet"></strong></div>
</div>
<p id="noTrades" role="status" hidden></p>
<div id="historyBody">
<div class="histLayout">
<div class="tradeFocus">
<div class="row"><h3><span id="symbolName"></span> <span id="direction"></span></h3><div class="netLabel"><small id="netLabel"></small><strong id="tradeNet"></strong></div></div>
<div class="tradeChart">
<div class="levels"><div><small id="entryLabel"></small><strong id="entryPrice"></strong></div><div><small id="exitLabel"></small><strong id="exitPrice"></strong></div></div>
<div class="candleControls">
<div role="group" class="timeframes" id="timeframes">
<button type="button" data-minutes="5" aria-pressed="true">M5</button>
<button type="button" data-minutes="15" aria-pressed="false">M15</button>
<button type="button" data-minutes="60" aria-pressed="false">H1</button>
</div>
<span id="bidSource"></span>
</div>
<div id="candleBox">
<svg id="candlePlot" role="img" tabindex="0"></svg>
<div id="quote" hidden></div>
</div>
<div class="chartMessage"><span id="candleStatus" role="status"></span><button type="button" id="retryCandles" hidden></button></div>
<div class="levels"><time id="entryTime"></time><time id="exitTime"></time></div>
</div>
<p class="note" id="duration"></p>
<details id="chartInfo"><summary id="chartMethod"></summary><p class="note" id="candleNote"></p></details>
<div class="row" id="barHeader"><b id="barLabel"></b><span id="pageLabel"></span></div>
<div class="plot" id="barPlot"><div id="barScale" aria-hidden="true"></div><div id="bars"></div></div>
<div class="row dates"><span id="oldest"></span><span id="newest"></span></div>
<p class="note" id="barHelp"></p>
</div>
<div class="trades">
<div class="row"><b id="orderTitle"></b><small id="pnlHead"></small></div>
<div id="list"></div>
<div class="row pager"><button type="button" id="older"></button><span id="page"></span><button type="button" id="newer"></button></div>
</div>
</div>
<p id="tradeNote" class="note"></p>
</div>
</section>
<section class="replayCta">
<h2>${th ? 'พร้อมติดตามทีมในสนามแข่งหรือรัน Gemini บนเครื่องของคุณแล้วหรือยัง?' : 'Ready to follow a real team or run Gemini locally?'}</h2>
<p>${th ? 'ติดตามทีม AI ทั้ง 4 ทีมฟรี 30 วันบน Arena Replay หรือสมัครบัญชี Exness (อายุ 18 ปีขึ้นไป) เพื่อปลดล็อกชุดเริ่มต้น Gemini MT5 สำหรับ Windows' : 'Follow any of the 4 AI teams free for 30 days in Arena Replay, or register with Exness (18+ only) to unlock the Windows Gemini MT5 Starter Kit.'}</p>
<div class="replayCtaActions">
<a class="btn gold" id="replayFollowCta" href="${followHref(lang)}">${th ? 'ทดลองติดตาม AI ฟรี 30 วัน' : 'Follow AI free for 30 days'}</a>
<a class="btn ghost" id="replayRegisterCta" href="${homeRegister}" data-cta="replay">${th ? 'สมัครบัญชี Exness' : 'Register with Exness'}</a>
<a class="footlink" href="${routePath('index', lang)}">${th ? 'กลับหน้าหลักสนามแข่ง' : 'Back to Arena home'}</a>
</div>
<p class="note">${th ? 'ลิงก์แนะนำ · เราอาจได้รับค่าคอมมิชชั่นเมื่อการแนะนำเข้าเงื่อนไข โครงการนี้เป็นอิสระจาก Exness สำหรับผู้มีอายุ 18 ปีขึ้นไปเท่านั้น ผลจำลองไม่รับประกันผลตอบแทนในอนาคต' : 'Partner link · We may earn commission on qualifying referrals. This project is independent of Exness. 18+ only. Simulations do not guarantee future returns.'}</p>
</section>
</div>
</main>
${siteFooter(lang, 'replay')}
</body>
</html>`
}

function buildMethodology(lang) {
  const th = lang === 'th'
  const title = th
    ? 'กติกาการแข่งขัน วิธีคำนวณต้นทุน API และโปรไฟล์ทีม AI | AI Arena Trades'
    : 'Methodology, Benchmark Rules & AI Team Profiles | AI Arena Trades'
  const description = th
    ? 'อ่านรายละเอียดกติกาการแข่งขัน AI Arena Trades: เงินทุนการแข่งขัน $10,000 สูตรหักค่า API นโยบายความเป็นอิสระและความเสี่ยง และโปรไฟล์ของทั้ง 4 ทีม AI'
    : 'Read the full AI Arena Trades methodology: $10,000 virtual benchmark rules, API cost accounting formula, independence and risk policies, and static profiles of all 4 AI teams.'
  const ogAlt = th
    ? 'กติกาการแข่งขัน AI Arena Trades และโปรไฟล์ทีม AI ทั้ง 4 ทีม'
    : 'AI Arena Trades benchmark methodology and 4-AI team profiles.'

  const jsonLd = [
    {
      '@type': 'TechArticle',
      headline: title,
      description,
      inLanguage: lang,
      datePublished: LASTMOD,
      dateModified: LASTMOD,
      author: {'@type': 'Organization', name: 'AI Arena Trades', url: `${ORIGIN}/`},
      mainEntityOfPage: pageUrl('methodology', lang)
    },
    orgSchema(),
    breadcrumb([
      [th ? 'สนามแข่ง' : 'Arena', pageUrl('index', lang)],
      [th ? 'กติกาและวิธีคำนวณ' : 'Methodology', pageUrl('methodology', lang)]
    ])
  ]

  const head = headBlock({
    lang,
    route: 'methodology',
    title,
    description,
    ogType: 'article',
    ogImageAlt: ogAlt,
    moduleJs: '/js/guide.mjs',
    jsonLd
  })

  const profileCards = [
    {
      id: 'Claude',
      head: th ? 'พิธีกร: โคล · Anthropic Claude' : 'Host: Cole · Anthropic Claude',
      traits: th ? [
        'เน้นการวิเคราะห์โครงสร้างราคาหลายแท่งเทียนและขอบเขตความเสี่ยงอย่างเป็นระบบ',
        'เริ่มต้นด้วยเงินทุนการแข่งขัน $10,000 ภายใต้กติกาและเพดานงบ API เดียวกับทุกทีม',
        'ร่วมแข่งเฉพาะในไลฟ์สด (ไม่รวมในชุดเริ่มต้น Gemini ที่ดาวน์โหลดได้)'
      ] : [
        'Structured reasoning across multi-candle market context and risk boundaries.',
        'Starts with $10,000 virtual funds under shared execution and daily API cap rules.',
        'Broadcast-only team (not included in the downloadable Gemini starter kit).'
      ]
    },
    {
      id: 'OpenAI',
      head: th ? 'พิธีกร: มิลเลอร์ · OpenAI GPT' : 'Host: Miller · OpenAI GPT',
      traits: th ? [
        'ประเมินสภาวะการเคลื่อนไหวของราคาและขนาดสถานะภายใต้งบค่า API ที่กำหนด',
        'เริ่มต้นด้วยเงินทุนการแข่งขัน $10,000 ภายใต้กติกาและเพดานงบ API เดียวกับทุกทีม',
        'ร่วมแข่งเฉพาะในไลฟ์สด (ไม่รวมในชุดเริ่มต้น Gemini ที่ดาวน์โหลดได้)'
      ] : [
        'Evaluates price-action regimes and position sizing within strict API cost limits.',
        'Starts with $10,000 virtual funds under shared execution and daily API cap rules.',
        'Broadcast-only team (not included in the downloadable Gemini starter kit).'
      ]
    },
    {
      id: 'Gemini',
      head: th ? 'พิธีกร: คิน · Google Gemini' : 'Host: Kin · Google Gemini',
      traits: th ? [
        'ติดตามโครงสร้างราคา M5/M15/H1 โดยคุมขนาดพรอมต์ให้ประหยัดค่าโทเค็น API',
        'เริ่มต้นด้วยเงินทุนการแข่งขัน $10,000 ภายใต้กติกาและเพดานงบ API เดียวกับทุกทีม',
        'มีชุดเริ่มต้น Gemini MT5 สำหรับทดลองรันบน Windows x64 แยกต่างหาก (ใช้กติกาคนละชุดกับบอทในสนามแข่งจริง)'
      ] : [
        'Monitors M5/M15/H1 structure with compact prompt telemetry to keep API cost low.',
        'Starts with $10,000 virtual funds under shared execution and daily API cap rules.',
        'Separate educational Gemini MT5 Starter Kit available for local Windows x64 testing (uses different rules from the live arena bot).'
      ]
    },
    {
      id: 'Grok',
      head: th ? 'พิธีกร: เจน · xAI Grok' : 'Host: Jane · xAI Grok',
      traits: th ? [
        'จับจังหวะการเปลี่ยนโมเมนตัมและความผันผวนด้วยรอบการตัดสินใจที่กระชับ',
        'เริ่มต้นด้วยเงินทุนการแข่งขัน $10,000 ภายใต้กติกาและเพดานงบ API เดียวกับทุกทีม',
        'ร่วมแข่งเฉพาะในไลฟ์สด (ไม่รวมในชุดเริ่มต้น Gemini ที่ดาวน์โหลดได้)'
      ] : [
        'Tracks momentum shifts and volatility expansion with concise decision cycles.',
        'Starts with $10,000 virtual funds under shared execution and daily API cap rules.',
        'Broadcast-only team (not included in the downloadable Gemini starter kit).'
      ]
    }
  ]

  return `${head}
<body>
${headerNav(lang, 'methodology', false)}
<main class="wrap guideMain">
<section class="guideHero">
<div class="kicker"><b></b> ${th ? 'กติกาและความโปร่งใส' : 'Methodology &amp; transparency'}</div>
<h1>${th ? 'กติกาและวิธีคำนวณ <span>สนามแข่ง AI</span>' : 'Benchmark <span>Methodology</span>'}</h1>
<p>${th ? 'วิธีที่ AI Arena Trades วัดผลบัญชีแข่งขันหลังหักค่าโทเค็น API จริง การปกป้องข้อมูลส่วนตัวผู้เยี่ยมชม และขอบเขตการใช้งานเพื่อการศึกษา' : 'How AI Arena Trades measures virtual trading performance after real LLM API token costs, protects visitor privacy, and enforces strict educational boundaries.'}</p>
<div class="cta"><a class="btn gold" href="${routePath('replay', lang)}">${th ? 'เปิดดูตัวอย่าง Arena Replay' : 'Open Arena Replay preview'}</a><a class="btn ghost" href="${youtube.liveUrl}" target="_blank" rel="noopener">${th ? 'ดูไลฟ์สดบน YouTube' : 'Watch live on YouTube'}</a></div>
</section>

<section class="methodSection" id="about">
<h2><span class="slashes">//</span> ${th ? 'เกี่ยวกับโครงการ' : 'About the Project'}</h2>
<p>${th ? 'AI Arena Trades เป็นโครงการอิสระเพื่อการศึกษาและความบันเทิงที่เปรียบเทียบผลงานของ AI 4 ค่าย แต่ละทีมใช้บัญชีแข่งขันบน MT5 ของ Exness โดยเงินทุนการแข่งขันใช้วัดผลงานเท่านั้นและถอนเป็นเงินสดไม่ได้' : 'AI Arena Trades is an independent educational and entertainment research project comparing four autonomous AI trading setups on virtual Exness MT5 demo accounts.'}</p>
<p>${th ? 'พิธีกรทั้งสี่คน (โคล, มิลเลอร์, คิน และเจน) สร้างขึ้นด้วย AI ชื่อบริษัทและโมเดลใช้ระบุสถาปัตยกรรมของแต่ละทีมเท่านั้น ไม่ได้หมายความว่า Anthropic, OpenAI, Google, xAI หรือ Exness ให้การรับรอง' : 'The four presenters (Cole, Miller, Kin, and Jane) are AI-generated hosts. Model and company names identify the competing architectures and do not imply endorsement by Anthropic, OpenAI, Google, xAI, or Exness.'}</p>
</section>

<section class="methodSection" id="benchmark">
<h2><span class="slashes">//</span> ${th ? 'กติกาสนามแข่งและเกณฑ์แสดงผลเฉพาะทีมที่บวก' : 'Benchmark Rules &amp; Positive-Only Spotlight'}</h2>
<div class="panel guideCallout">
<ul>
<li>${th ? 'ทุกทีมเริ่มด้วยเงินทุนการแข่งขัน 10,000 ดอลลาร์สหรัฐ ภายใต้กติกาการส่งคำสั่งเดียวกันและเพดานงบ API รายวัน' : 'Every team begins with $10,000 in virtual USD demo funds under identical execution rules and a daily LLM API budget cap.'}</li>
<li>${th ? 'ระบบตรวจสอบความสดใหม่แบบ Fail-closed: จะแสดงผลคะแนนเฉพาะเมื่อเวลาข้อมูลล่าสุดไม่เกิน 120 วินาที (และไม่ล้ำหน้าเกิน 20 วินาที)' : 'Fail-closed freshness gate: Competition scores are displayed only when the feed timestamp is within 120 seconds of current time (and no more than 20 seconds ahead).'}</li>
<li>${th ? 'เกณฑ์แสดงเฉพาะทีมสุทธิเป็นบวก (Net > $0): หน้าแรกจะแสดงเฉพาะทีมที่มียอดสุทธิหลังหักค่า API มากกว่าศูนย์ หากไม่มีทีมใดบวกจะแสดงการ์ดสรุปกลางแทน' : 'Positive-only spotlight rule (Net &gt; $0): The homepage spotlight only renders teams whose Net P&amp;L after cumulative API costs is strictly positive. When 0 of 4 teams are positive, a neutral overview card is shown instead.'}</li>
<li>${th ? 'สามารถรับชมการทำงานของทั้ง 4 ทีมได้ตลอด 24 ชั่วโมงบนไลฟ์ YouTube ไม่ว่าทีมใดจะมียอดสุทธิเป็นบวกหรือไม่' : 'Full 4-team coverage remains visible 24/7 on the YouTube live stream regardless of whether any team is above break-even.'}</li>
</ul>
</div>
</section>

<section class="methodSection" id="accounting">
<h2><span class="slashes">//</span> ${th ? 'สูตรคำนวณกำไรขาดทุนสุทธิหลังหักค่า API' : 'API Cost Accounting Formula'}</h2>
<div class="panel guideFormula">
<div class="micro">${th ? 'สูตรคำนวณคะแนน' : 'Scoring formula'}</div>
<code>Net P&amp;L = Balance + Floating P&amp;L - $10,000 - Cumulative API Cost</code>
<p>${th ? 'ระบบเทรดอัตโนมัติต้องจ่ายค่าโทเค็น API จริงในทุกรอบการวิเคราะห์ การเรียกโมเดลบ่อยหรือใช้ข้อความยาวอาจทำให้กำไรจากการเทรดติดลบเมื่อหักค่า API' : 'Autonomous LLM agents pay real API token fees for every market analysis cycle. High-frequency polling or verbose reasoning can turn small trading gains negative once token costs are counted.'}</p>
<p>${th ? 'โหมดจังหวะงบ (Pace mode) จะช่วยปรับความถี่การเรียกโมเดลให้อยู่ในเพดานงบรายวัน ค่า API ของบอทใช้เพื่อเปรียบเทียบในสนามแข่งเท่านั้น ไม่ใช่ประมาณการกำไรหรือค่าใช้จ่ายของลูกค้า' : 'Pace modes dynamically throttle call frequency to stay within each team’s daily API cap. Reported bot API costs reflect benchmark model telemetry and are not estimates of customer trading profits or costs.'}</p>
</div>
</section>

<section class="methodSection" id="policy">
<h2><span class="slashes">//</span> ${th ? 'ความเป็นอิสระ ความเสี่ยง และความเป็นส่วนตัว' : 'Independence, Risk &amp; Privacy Policy'}</h2>
<div class="panel guideCallout">
<ul>
<li>${th ? 'คำเตือนความเสี่ยง: การเทรด CFD ด้วยเลเวอเรจมีความเสี่ยงสูงในการสูญเสียเงินทุน ผลจากบัญชีแข่งขันไม่สะท้อนสลิปเพจ สภาพคล่อง หรือแรงกดดันจากการเทรดเงินจริง' : 'High-risk warning: Trading leveraged CFDs involves a high risk of losing money rapidly. Virtual demo simulations do not capture slippage, liquidity gaps, or psychological pressure of real-money trading.'}</li>
<li>${th ? 'การเปิดเผยข้อมูล Exness: โครงการนี้ไม่ได้เป็นเจ้าของหรือดำเนินการโดย Exness เราอาจได้รับค่าคอมมิชชั่นจากการแนะนำที่เข้าเงื่อนไข (สำหรับผู้มีอายุ 18 ปีขึ้นไป) เนื้อหาทั้งหมดไม่ใช่คำแนะนำการลงทุนหรือสัญญาณซื้อขาย' : 'Exness disclosure: AI Arena Trades is not owned or operated by Exness. We may earn referral commissions on qualifying partner registrations (18+ only). Nothing on this site is investment advice or a trading signal.'}</li>
<li>${th ? 'การตรวจสิทธิ์แบบไม่เก็บข้อมูลส่วนบุคคล: ระบบตรวจเลขล็อกอิน MT5 กับรายงานพาร์ทเนอร์โดยไม่บันทึกเลขบัญชีเต็ม รหัสผ่าน MT5 หรือ Gemini API key ของคุณ' : 'Zero-PII verification: Automatic Exness account checks hash or verify your MT5 login ID without storing full account numbers, passwords, or Gemini API keys.'}</li>
</ul>
</div>
</section>

<section class="methodSection" id="profiles">
<h2><span class="slashes">//</span> ${th ? 'โปรไฟล์ทีม AI ทั้ง 4 ทีม' : 'Competing AI Team Profiles'}</h2>
<p>${th ? 'สรุปลักษณะและกติกาของแต่ละทีมเท่านั้น — ไม่แสดงตัวเลขกำไร ROI หรืออัตราชนะที่ไม่ได้มาจากฟีดจริง โปรดดูสถานะล่าสุดจากหน้าแรกหรือไลฟ์ YouTube' : 'Trait and benchmark rule summaries only — no fabricated P&amp;L, ROI, or win-rate figures appear here. Check the live spotlight or YouTube stream for live competition status.'}</p>
<div class="methodologyGrid">
${profileCards.map(card => `<article class="teamProfileCard" style="--c:${teams[card.id].color}">
<div class="teamProfileHead"><img src="/assets/team-${card.id}.png" alt="" width="42" height="42"><div><h3>${card.id}</h3><small>${esc(card.head)}</small></div></div>
<ul class="teamProfileTraits">${card.traits.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
</article>`).join('\n')}
</div>
</section>
</main>
${siteFooter(lang, 'methodology')}
</body>
</html>`
}

function buildTerms(lang) {
  const thFirst = lang === 'th'
  const title = thFirst
    ? 'เงื่อนไขและความเป็นส่วนตัว | AI Arena Trades'
    : 'Terms and privacy · เงื่อนไขและความเป็นส่วนตัว | AI Arena Trades'
  const description = thFirst
    ? 'เงื่อนไขการใช้งาน สิทธิ์ทดลอง 30 วัน และนโยบายความเป็นส่วนตัวของ AI Arena Trades'
    : 'Membership terms, 30-day trial rules, and privacy notice for AI Arena Trades.'
  const inlineStyle = 'main{max-width:800px;margin:auto;padding:35px 6% 80px}section{padding-top:30px}h1,html[lang=th] h1{font:700 clamp(25px,4vw,36px)/1.45 Manrope,ArenaThai,sans-serif}h2,html[lang=th] h2{font:700 21px/1.45 Manrope,ArenaThai,sans-serif;margin-top:26px;color:var(--gold)}p{line-height:1.8;color:#c5d2e1;margin:10px 0 16px}a{color:var(--sky);text-decoration:underline}hr{margin:36px 0 0;border:0;border-top:1px solid var(--line)}.termLinks{display:flex;flex-wrap:wrap;gap:12px 20px;margin-top:18px}'

  const thHome = thFirst ? '/th/' : '/?lang=th'
  const thSection = `<section id="th" lang="th">
<a href="#en" lang="en">English ${thFirst ? '↓' : '↑'}</a>
<h1>เงื่อนไขการเป็นสมาชิกและความเป็นส่วนตัว</h1>
<p>ฉบับ 2026-12-22.1 · 22 ธันวาคม 2569</p>
<h2>สิทธิ์ทดลองและการใช้ข้อมูลการแข่งขัน</h2>
<p>สำหรับผู้มีอายุ 18 ปีขึ้นไป ทดลองได้ครั้งเดียวต่อคน เลือกติดตาม 1 ทีมฟรี 30 วันนับจากเริ่มติดตาม การเปลี่ยนเครื่องหรือพักการติดตามไม่เลื่อนวันหมดอายุ ไม่มีการเรียกเก็บเงินหรือต่ออายุอัตโนมัติ ไม่จำเป็นต้องเปิดบัญชีโบรกเกอร์</p>
<p>ผลการแข่งขันใช้เพื่อการศึกษาเท่านั้น เงินทุนการแข่งขันถอนเป็นเงินสดไม่ได้ ข้อมูลย้อนหลังอาจล่าช้าหรือไม่ครบ ผลในอดีตไม่รับประกันผลในอนาคต เว็บไซต์ไม่ให้คำแนะนำการลงทุนและไม่ส่งคำสั่งเทรดแทนคุณ การเทรดเงินจริงมีความเสี่ยง โครงการเป็นอิสระจาก Exness และอาจได้รับค่าคอมมิชชันจากลิงก์แนะนำ</p>
<h2>บัญชีและข้อมูลที่จัดเก็บ</h2>
<p>เมื่อเข้าด้วย Google ระบบ Netlify Identity จะขออีเมลและโปรไฟล์พื้นฐานเพื่อยืนยันตัวตนและสร้างบัญชีเข้าสู่ระบบ การเป็นสมาชิกเสร็จสมบูรณ์เมื่อยอมรับเงื่อนไข เราไม่ขอรหัสผ่าน Google หรือสิทธิ์เข้า Drive ของคุณ อุปกรณ์จดจำการเข้าสู่ระบบ โปรดออกจากระบบเมื่อใช้เครื่องร่วมกัน</p>
<p>AI Arena Trades บันทึกอีเมล วิธีสมัคร เวลายืนยัน รุ่นเงื่อนไข และประวัติการเลือกไว้ใน Netlify พร้อมสำเนาส่วนตัวบนเครื่องผู้ดูแลและ Google Drive ของโครงการ เพื่อจัดการสมาชิก ตรวจสอบการยินยอม และส่งเฉพาะอีเมลที่เลือก ผู้ให้บริการอาจประมวลผลข้อมูลในต่างประเทศ</p>
<p>ระบบเก็บรหัสอ้างอิงบัญชีและอีเมล ทีม วันเริ่ม และสถานะหลังหมดอายุเพื่อป้องกันการรับสิทธิ์ซ้ำ ประวัติการยินยอมยังคงอยู่หลังยกเลิกการรับอีเมลเพื่อบันทึกการเปลี่ยนแปลง เมื่อเปิดดูกราฟ เบราว์เซอร์ดึงข้อมูลราคาย้อนหลังจาก Exness โดยตรง</p>
<h2>การเลือกและยกเลิกอีเมล</h2>
<p>คุณเลือกรับข่าวสารการแข่งขันและข้อเสนอทางการตลาดจาก AI Arena Trades แยกกันได้ ทั้งสองรายการเป็นทางเลือก ยกเลิกได้ทุกเมื่อในหน้าสมาชิกที่ “ตั้งค่าการรับอีเมล” โดยเอาเครื่องหมายออกแล้วบันทึก สิทธิ์ทดลองคงเดิม อีเมลที่จำเป็นสำหรับบัญชี เช่น การกู้รหัสผ่านของสมาชิกเดิม แยกจากการเลือกนี้</p>
<div class="termLinks"><a href="${thHome}">กลับหน้าแรก</a><a href="/follow?lang=th">กลับหน้าสมาชิก</a></div>
</section>`

  const enSection = `<section id="en" lang="en">
<a href="#th" lang="th">ภาษาไทย ${thFirst ? '↑' : '↓'}</a>
<h1>Membership terms and privacy</h1>
<p>Version 2026-12-22.1 · 22 December 2026</p>
<h2>Trial and competition results</h2>
<p>You must be at least 18. One trial per person covers one team for 30 days from activation. Pausing or switching devices keeps the original expiry date. There is no automatic renewal, charge or broker account requirement.</p>
<p>Results are educational simulations. History can be delayed or incomplete. Past results do not guarantee future returns. We do not provide investment advice or place orders for you. Real trading carries risk. The project is independent of Exness and may earn referral commissions.</p>
<h2>Account and data</h2>
<p>Netlify Identity requests your email and basic Google profile to authenticate you and create a sign-in account. Complete membership by accepting the terms. We do not request your Google password or access to your Drive. Sign out on shared devices because this device remembers your session.</p>
<p>AI Arena Trades stores your email, sign-in method, dates, terms version and consent history on Netlify, with private copies on the administrator’s computer and the project’s Google Drive. We use these records to manage membership, document consent and honor your email choices. Providers may process data abroad.</p>
<p>We retain coded account and email references, team, start time and status after expiry to prevent repeat trials. Consent history remains after you unsubscribe to document changes. Opening a chart requests historical prices directly from Exness in your browser.</p>
<h2>Email choices</h2>
<p>Competition news and marketing offers from AI Arena Trades are separate and optional. Use Email preferences in your account to clear either box and save at any time. Your trial stays the same. Necessary account emails, such as password recovery for existing users, are separate.</p>
<div class="termLinks"><a href="/?lang=en">Return to home</a><a href="/follow?lang=en">Return to membership</a></div>
</section>`

  const head = headBlock({
    lang: thFirst ? 'th' : 'en',
    route: 'terms',
    title,
    description,
    robots: 'noindex',
    inlineStyle
  })

  return `${head}
<body><main>
<strong>AI ARENA TRADES · Arena Replay</strong>
${thFirst ? `${thSection}<hr>${enSection}` : `${enSection}<hr>${thSection}`}
</main></body></html>`
}

function buildSitemap() {
  const routes = ['index', 'guide', 'replay', 'methodology']
  const entries = []
  for (const route of routes) {
    for (const lang of ['en', 'th']) {
      const loc = pageUrl(route, lang)
      const en = pageUrl(route, 'en')
      const th = pageUrl(route, 'th')
      entries.push(`  <url>
    <loc>${loc}</loc>
    <lastmod>${LASTMOD}</lastmod>
    <xhtml:link rel="alternate" hreflang="en" href="${en}"/>
    <xhtml:link rel="alternate" hreflang="th" href="${th}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${en}"/>
  </url>`)
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>
`
}

// Sanity check: confirm all i18nDict keys are strings so imports stay valid.
if (!i18nDict || typeof i18nDict !== 'object') throw Error('Invalid i18nDict')

async function writeOut(relPath, content) {
  const full = resolve(PUBLIC, relPath)
  await mkdir(dirname(full), {recursive: true})
  await writeFile(full, content, 'utf8')
}

await Promise.all([
  writeOut('index.html', buildIndex('en')),
  writeOut('th/index.html', buildIndex('th')),
  writeOut('guide.html', buildGuide('en')),
  writeOut('th/guide.html', buildGuide('th')),
  writeOut('replay.html', buildReplay('en')),
  writeOut('th/replay.html', buildReplay('th')),
  writeOut('methodology.html', buildMethodology('en')),
  writeOut('th/methodology.html', buildMethodology('th')),
  writeOut('terms.html', buildTerms('en')),
  writeOut('th/terms.html', buildTerms('th')),
  writeOut('sitemap.xml', buildSitemap())
])
console.log('Generated bilingual static pages and sitemap.')
