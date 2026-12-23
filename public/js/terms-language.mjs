function displayTerms() {
  const requested = new URL(location.href).searchParams.get('lang') || location.hash.slice(1)
  const lang = ['en', 'th'].includes(requested) ? requested : document.documentElement.dataset.pageLang
  document.documentElement.lang = lang
  for (const section of document.querySelectorAll('main section[lang]')) section.hidden = section.lang !== lang
  document.querySelector('main hr')?.setAttribute('hidden', '')
  for (const link of document.querySelectorAll('section > a[lang]')) link.href = '?lang=' + link.lang + '#' + link.lang
  const heading = document.querySelector('section:not([hidden]) h1')
  if (heading) document.title = heading.textContent + ' · AI Arena Live'
}
window.addEventListener('hashchange', displayTerms)
displayTerms()
