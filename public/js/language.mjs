import thai from './locales/th.mjs?v=2.17.0'
import { languages, preferred, supported } from './locale-config.mjs'
export { preferred }

const storage = 'arena.language'
const packs = { en: {}, th: thai }
let lang = 'en'
const legacy = Object.create(null)
export function registerTranslations(dict) { Object.assign(legacy, dict) }
export const currentLang = () => lang
const keyOf = text => text.trim().replace(/\s+/g, ' ')
export function t(en, th) {
  if (lang === 'en') return en
  const key = keyOf(en)
  const value = Object.hasOwn(packs[lang], key) ? packs[lang][key] : lang === 'th' && (th || legacy[key])
  return value ? en.replace(en.trim(), () => value) : en
}

function save(choice) {
  try {
    if (choice) localStorage.setItem(storage, choice)
    else localStorage.removeItem(storage)
  } catch { /* Storage is optional. */ }
}

function pairedPage(onChange) {
  const page = document.documentElement.dataset.pageLang
  const requested = supported(new URL(location.href).searchParams.get('lang'))
  function navigate(value) {
    const next = new URL(location.href)
    next.pathname = (value === 'th' ? '/th' : '') + next.pathname.replace(/^\/th\//, '/')
    next.searchParams.set('lang', value)
    location.replace(next.href)
  }
  if (['th','en'].includes(requested) && requested !== page) return navigate(requested)
  lang = page
  for (const b of document.querySelectorAll('[data-lang]')) {
    b.setAttribute('aria-pressed', String(b.dataset.lang === page))
    b.onclick = () => {
      save(b.dataset.lang)
      if (b.dataset.lang !== page) navigate(b.dataset.lang)
    }
  }
  onChange()
}

export function startLanguage(onChange) {
  if (document.documentElement.dataset.pageLang && /\/(guide|replay|methodology)(\.html)?\/?$/.test(location.pathname)) {
    return pairedPage(onChange)
  }
  const entries = []
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.parentElement.closest('script,style,noscript,.langs')) continue
    const source = node.nodeValue
    if (Object.hasOwn(thai, keyOf(source))) entries.push(() => { node.nodeValue = t(source) })
  }
  for (const n of document.querySelectorAll('[aria-label],[alt]')) {
    for (const attr of ['aria-label', 'alt']) {
      const source = n.getAttribute(attr)
      if (source && Object.hasOwn(thai, source)) entries.push(() => n.setAttribute(attr, t(source)))
    }
  }

  const picker = document.createElement('select')
  picker.id = 'languageSelect'
  const multilingual = !!document.getElementById('otpRequestForm')
  const available = multilingual ? languages : { th: languages.th, en: languages.en }
  for (const [value, name] of Object.entries({ auto: 'Automatic', ...available })) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = name
    if (value !== 'auto') option.lang = value
    picker.append(option)
  }
  document.querySelector('.langs')?.replaceChildren(picker)
  const url = new URL(location.href)
  const query = url.searchParams.get('lang')
  let stored
  try { stored = localStorage.getItem(storage) } catch { /* optional */ }
  let choice = supported(query) || (/^\/th(?:\/(?:index\.html)?)?$/.test(url.pathname) ? 'th' : supported(stored))
  if (query === 'auto') choice = ''
  const devices = navigator.languages?.length ? navigator.languages : [navigator.language]
  let revision = 0

  function paint(value) {
    // Only translate known UI notices. Preserve actual form values, email addresses and licenses.
    const notices = []
    for (const el of document.querySelectorAll('#otpRequestMsg,#otpVerifyMsg,#verifyMsg,#actionNotice,#vpsFeedback,#portalNotice,#copyKeyBtn')) {
      if (!el.textContent) continue
      const key = Object.keys(thai).find(k => t(k) === el.textContent)
      if (key) notices.push([el, key])
    }
    lang = value
    document.documentElement.lang = lang
    picker.setAttribute('aria-label', t('Language'))
    picker.options[0].textContent = t('Automatic')
    picker.value = lang
    if (multilingual) picker.parentElement.dataset.short = lang === 'th' ? 'ไทย' : lang.toUpperCase()
    const terms = document.getElementById('termsLink')
    if (terms) terms.href = '/terms.html#' + (lang === 'th' ? 'th' : 'en')
    for (const apply of entries) apply()
    for (const [el, key] of notices) el.textContent = t(key)
    onChange()
  }

  async function apply() {
    const id = ++revision
    let value = preferred(choice, devices)
    if (!choice && value === 'en') {
      paint('en')
      try {
        const res = await fetch('/api/language', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
        const hint = await res.json()
        if (id !== revision || !res.ok) return
        value = preferred('', devices, hint.language || hint.th)
        if (value === 'en') return
      } catch { return }
    }
    if (!Object.hasOwn(available, value)) value = 'en'
    if (!packs[value]) {
      try { packs[value] = (await import(`./locales/${value}.mjs?v=2.17.0`)).default }
      catch { value = 'en' }
    }
    if (id === revision) paint(value)
  }
  picker.onchange = () => {
    choice = supported(picker.value)
    save(choice)
    const next = new URL(location.href)
    next.searchParams.set('lang', choice || 'auto')
    history.replaceState(history.state, '', next)
    return apply()
  }
  return apply()
}
