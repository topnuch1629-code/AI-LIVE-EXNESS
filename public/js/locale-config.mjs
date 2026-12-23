export const languages = Object.freeze({
  th: 'ไทย', en: 'English', zh: '简体中文', lo: 'ລາວ', vi: 'Tiếng Việt', ko: '한국어', ru: 'Русский', hi: 'हिन्दी',
})

export function supported(value) {
  if (typeof value !== 'string' || !/^[a-z]{2}([-_][a-z0-9]{1,8})*$/i.test(value)) return ''
  const key = value.slice(0, 2).toLowerCase()
  return Object.hasOwn(languages, key) ? key : ''
}

export function preferred(explicit, devices = [], hint = '') {
  const choice = supported(explicit)
  if (choice) return choice
  const device = devices.map(supported).find(Boolean)
  if (device && device !== 'en') return device
  return hint === true ? 'th' : supported(hint) || device || 'en'
}
