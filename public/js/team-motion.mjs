// Four teams, three styles. Only the team sharing a style with another
// can change without making a style disappear. Hand the next move to the
// team whose style was copied, visiting all four once per round.
export function createCycle(ids, random = Math.random) {
  const pick = items => items[Math.floor(random() * items.length)]
  const styles = ['orbit', 'coin', 'radar']
  let next = pick(ids)
  let waiting = ids.slice()
  const current = new Map([[next, pick(styles)]])
  const previous = new Map()
  for (const id of ids) {
    if (id === next) continue
    const style = pick(styles)
    current.set(id, style)
    styles.splice(styles.indexOf(style), 1)
  }
  function advance() {
    const id = next
    waiting = waiting.filter(other => other !== id)
    if (!waiting.length) waiting = ids.slice()
    const options = waiting.filter(other => current.get(other) !== current.get(id))
    const fresh = options.filter(other => current.get(other) !== previous.get(id))
    next = pick(fresh.length ? fresh : options)
    previous.set(id, current.get(id))
    current.set(id, current.get(next))
    return id
  }
  return { current, advance }
}

function mount(button, style) {
  const layer = document.createElement('span')
  layer.className = 'teamFx'
  layer.dataset.effect = style
  layer.setAttribute('aria-hidden', 'true')
  layer.innerHTML = '<span class="fxRing"></span><span class="fxLogo"><img alt="" width="48" height="48" draggable="false"></span>'
  layer.querySelector('img').src = '/assets/team-' + button.dataset.line + '.png'
  button.append(layer)
}

export async function createTeamMotion(t) {
  const sheet = document.createElement('link')
  sheet.rel = 'stylesheet'
  sheet.href = '/team-motion.css?v=2.18.0'
  await new Promise((resolve, reject) => {
    sheet.onload = resolve
    sheet.onerror = reject
    document.head.append(sheet)
  })

  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const bar = document.createElement('div')
  bar.className = 'teamMotionBar'
  bar.innerHTML = '<span role="status"></span><button type="button"></button>'
  const status = bar.firstElementChild
  const toggle = bar.lastElementChild
  let legend, cycle, timer, pending
  let visible = false
  let paused = false

  function playing() {
    return legend && visible && !document.hidden && !paused && !reduced.matches
  }

  // Reuse the same four images. Switch the CSS at the dimmest point.
  function finishChange() {
    if (!pending) return
    const { layer, style } = pending
    pending = null
    layer.onanimationend = null
    layer.dataset.effect = style
    layer.classList.remove('leaving')
    if (playing()) layer.classList.add('arriving')
  }

  function schedule() {
    timer = setTimeout(() => {
      if (!playing()) return
      finishChange()
      const id = cycle.advance()
      const layer = legend.querySelector('[data-line="' + id + '"] .teamFx')
      pending = { layer, style: cycle.current.get(id) }
      layer.onanimationend = event => { if (event.animationName === 'teamLeave') finishChange() }
      legend.querySelector('.arriving')?.classList.remove('arriving')
      layer.classList.add('leaving')
      schedule()
    }, 3000 + Math.random() * 2000)
  }

  function update() {
    clearTimeout(timer)
    if (!playing()) finishChange()
    if (!legend) return
    if (!playing()) legend.querySelector('.arriving')?.classList.remove('arriving')
    const still = reduced.matches || paused || !observer
    legend.classList.toggle('still', still)
    legend.classList.toggle('frozen', !playing())
    toggle.hidden = reduced.matches || !observer
    toggle.textContent = paused ? t('Resume motion') : t('Pause motion')
    if (playing()) schedule()
  }

  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    const entry = entries.at(-1)
    if (entry.target !== legend) return
    visible = entry.isIntersecting
    update()
  }) : null
  toggle.onclick = () => { paused = !paused; update() }
  reduced.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)

  function sync(keys, selected) {
    if (legend !== keys) {
      observer?.disconnect()
      visible = false
      bar.remove()
      legend = keys
      if (keys) {
        const buttons = Array.from(keys.querySelectorAll('button'))
        cycle = createCycle(buttons.map(button => button.dataset.line))
        keys.classList.add('motionKeys')
        for (const button of buttons) mount(button, cycle.current.get(button.dataset.line))
        keys.after(bar)
        observer?.observe(keys)
      }
      update()
    }
    if (keys) {
      const description = selected ? t('Highlighting {team}').replace('{team}', selected) : t('All 4 teams')
      if (status.textContent !== description) status.textContent = description
      toggle.textContent = paused ? t('Resume motion') : t('Pause motion')
    }
  }
  return { sync }
}
