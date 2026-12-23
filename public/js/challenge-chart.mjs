import { quote, visible } from './challenge-core.mjs?v=1'

// Hide both the candles and their influence on axis bounds until the choice
// is locked. Chart strings come only from validated numbers and UTC times.
export function chartMarkup(game, revealed, width, isPractice) {
  const w = Math.max(322, Math.min(900, Math.round(width || 560)))
  const h = w < 490 ? 230 : 265
  const bars = revealed ? [...game.past, ...game.future] : game.past
  const step = (w-77)/(visible+3)
  const split = 6 + visible*step
  const top = Math.max(game.upper, ...bars.map(b => b.high))
  const bottom = Math.min(game.lower, ...bars.map(b => b.low))
  const y = v => 18+(top-v)/(top-bottom)*(h-56)
  const x = i => 6+(i+0.5)*step
  const middle = game.past.at(-1).close
  const part = (x,y,w,h,color) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="${color}"/>`
  const line = (x,y,x2,y2,c,dash='') =>
    `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-dasharray="${dash}" />`
  const text = (x,y,str,c='#a4bdd5',size=11) =>
    `<text x="${x}" y="${y}" fill="${c}" font-size="${size}" text-anchor="middle">${str}</text>`
  let svg = `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">`
  for (let i=0;i<=4;i++) {
    const value = top-i*(top-bottom)/4
    svg += line(0,y(value),w-70,y(value),'#1d3449')
    svg += text(w-35,y(value)+4,quote(value))
  }
  for (let i=1;i<visible;i+=6) {
    const label = isPractice ? String(i+1) : new Date(bars[i].at).toISOString().slice(11,16)
    svg += line(x(i),7,x(i),h-26,'#162c41') + text(x(i),h-7,label)
  }
  svg += part(0,y(game.upper),w-70,y(game.lower)-y(game.upper),'#ffc64a24')
  for (const price of [game.lower,game.upper]) svg += line(0,y(price),w-70,y(price),'#b08e48','4 4')
  svg += part(split,4,3*step,h-28,'#80daff12') + line(split,4,split,h-24,'#70caf2','4 3')
  svg += line(0,y(middle),w-70,y(middle),'#71bfea','2 3')
  for (const [i,bar] of bars.entries()) {
    const color = bar.close >= bar.open ? '#4ce4b3' : '#ff7284'
    const a = y(bar.open), b = y(bar.close)
    svg += line(x(i),y(bar.high),x(i),y(bar.low),color)
    svg += part(x(i)-step*0.31,Math.min(a,b),step*0.62,Math.max(1.6,Math.abs(a-b)),color)
  }
  if (!revealed) svg += text(split+step*1.5,h/2,'?','#ffd56a',25)
  else svg += `<circle cx="${x(bars.length-1)}" cy="${y(bars.at(-1).close)}" r="4" stroke="#fff" fill="#ffc64a"/>`
  svg += text(split+1.5*step,h-7,'+15′','#80dfff')
  return svg+'</svg>'
}
