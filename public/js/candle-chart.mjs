import {t} from './language.mjs?v=2.0.1'
import {daysFor,groupBars,visibleBars,M5} from './market-bars.mjs?v=2.0.1'

const $=id=>document.getElementById(id)
const svg=$('candlePlot')
const colors={entry:'#79dfff',exit:'#ffc64a',grid:'#1d3146',label:'#9eb3c9',up:'#27d5ab',down:'#ff687d'}
const cache=new Map()
let worker,timer,id=0,trade,key,days=[],period=M5,quotes=[],state,layout,cursor
function element(tag,attrs,text){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
  if(text!==undefined)el.textContent=text
  svg.append(el)
  return el
}
const line=(x1,y1,x2,y2,stroke,attrs={})=>element('line',{x1,y1,x2,y2,stroke,'stroke-width':1,...attrs})
const label=(x,y,s,anchor='middle',color=colors.label)=>element('text',{x,y,'text-anchor':anchor,fill:color},s)
const clock=ms=>new Date(ms+7*3600000).toISOString().slice(11,16)
const date=ms=>new Date(ms+7*3600000).toISOString().slice(5,10).split('-').reverse().join('/')
const num=x=>x.toLocaleString('en-US',{maximumFractionDigits:10,minimumFractionDigits:2})
function marker(kind,x,y,up,w,h){
  const color=colors[kind],d=up?1:-1
  const text=kind==='entry'?t('Entry','เข้า'):t('Exit','ออก')
  const ty=up?h-39:18
  const cx=Math.max(29,Math.min(w-29,x))
  line(x,y+d*19,x,ty-d*10,color,{'stroke-dasharray':'2 3',opacity:0.8})
  element('path',{d:'M0 0L-8 11H-3V22H3V11H8Z',transform:'translate('+x+' '+y+') scale(1 '+d+')',
    'data-marker':kind,fill:color,stroke:'#07111e','stroke-width':1.3,'stroke-linejoin':'round'})
  element('rect',{x:cx-25,y:ty-11,width:50,height:22,rx:6,fill:color})
  const caption=label(cx,ty+4,text,'middle','#061320')
  caption.setAttribute('class','arrowText')
}
function draw(){
  if(!trade)return
  const w=svg.clientWidth,h=svg.clientHeight
  if(!w||!h)return
  const view=quotes.length?visibleBars(groupBars(quotes,period),trade,period):null
  const bars=view?.bars||[]
  const isLoading=state==='loading'
  const hint=view?t('Tap a candle to see its prices.','แตะแท่งเทียนเพื่อดูราคา'):
    isLoading?t('Loading historical candles…','กำลังโหลดแท่งเทียนย้อนหลัง…'):
    t('Candles unavailable for this period. Showing MT5 fills only.','ยังไม่มีแท่งเทียนที่ตรงกับช่วงนี้ แสดงเฉพาะจุดเข้าออก MT5')
  $('candleStatus').textContent=hint
  $('retryCandles').hidden=!!view||isLoading
  $('candleBox').dataset.state=view?'ready':isLoading?'loading':'unavailable'
  const range=[trade.entry,trade.exit,...bars.flatMap(b=>[b.high,b.low])]
  const min=Math.min(...range),max=Math.max(...range)
  const gap=Math.max(max-min,max*0.000001,1e-10)
  const digits=Math.max(2,Math.min(8,1-Math.floor(Math.log10(gap/4))))
  const tickPrice=n=>n.toFixed(digits)
  const left=10,right=w-12-tickPrice(max).length*(w<400?6.1:6.9),width=right-left
  const top=57,bottom=h-78
  const y=n=>max===min?(bottom+top)/2:top+(max-n)*(bottom-top)/gap
  const step=width/Math.max(1,bars.length)
  const x=i=>left+step*(i+0.5)
  svg.setAttribute('viewBox','0 0 '+w+' '+h)
  svg.setAttribute('aria-label',trade.symbol+' '+trade.side+' · '+t('Entry ','เข้า ')+num(trade.entry)+' · '+t('Exit ','ออก ')+num(trade.exit)+' · '+hint)
  svg.replaceChildren()
  $('quote').hidden=true
  layout=null
  for(let i=0;i<=(max===min?0:4);i++){
    const v=max-i*gap/4
    line(left,y(v),right,y(v),colors.grid)
    label(right+6,y(v)+3,tickPrice(v),'start')
  }
  if(view){
    const n=w<430?3:5
    const multi=date(bars[0].at)!==date(bars.at(-1).at)
    for(let i=0;i<n;i++){
      const idx=Math.round((bars.length-1)*i/(n-1))
      const b=bars[idx],px=x(idx)
      line(px,9,px,h-23,colors.grid)
      label(px,h-8,clock(b.at),i===0?'start':i===n-1?'end':'middle')
    }
    const body=Math.max(0.8,Math.min(13,step*0.71))
    bars.forEach((b,i)=>{
      const px=x(i),color=b.close>=b.open?colors.up:colors.down
      const hi=y(b.high),lo=y(b.low),open=y(b.open),close=y(b.close)
      if(i&&b.at>bars[i-1].at+period){
        line(px-step/2,31,px-step/2,h-56,colors.label,{'stroke-dasharray':'2 5'})
      }
      line(px,hi,px,lo,color)
      element('rect',{x:px-body/2,y:Math.min(open,close),width:body,height:Math.max(1,Math.abs(open-close)),fill:color,'data-bar':i})
    })
    if(multi)$('candleStatus').textContent=hint+' · '+date(bars[0].at)+' – '+date(bars.at(-1).at)
    layout={bars,left,right,step,x,top,bottom}
  }else{
    label(left,h-8,clock(trade.opened),'start')
    label(right,h-8,clock(trade.closed),'end')
  }
  const ax=view?x(view.entry):left+width*.16,bx=view?x(view.exit):left+width*.84
  const ay=y(trade.entry),by=y(trade.exit)
  const buy=trade.side==='BUY'
  line(left,ay,ax,ay,colors.entry,{'stroke-dasharray':'3 3',opacity:0.6})
  line(bx,by,right,by,colors.exit,{'stroke-dasharray':'3 3',opacity:0.6})
  marker('entry',ax,ay,buy,right,h)
  marker('exit',bx,by,!buy,right,h)
  cursor=line(0,30,0,h-26,'#e9f6ff',{'stroke-dasharray':'3 3',visibility:'hidden'})
}
function inspect(i){
  if(!layout)return
  const {bars,left,right,x}=layout
  const index=Math.min(bars.length-1,Math.max(0,i))
  const b=bars[index],px=x(index)
  layout.index=index
  cursor.setAttribute('x1',px)
  cursor.setAttribute('x2',px)
  cursor.setAttribute('visibility','visible')
  const tip=$('quote')
  tip.textContent=date(b.at)+' '+clock(b.at)+'\nO  '+num(b.open)+'\nH  '+num(b.high)+'\nL  '+num(b.low)+'\nC  '+num(b.close)
  tip.hidden=false
  tip.style.left=px>(left+right)/2?'7px':'auto'
  tip.style.right=px>(left+right)/2?'auto':'7px'
}
function hideQuote(){
  $('quote').hidden=true
  cursor?.setAttribute('visibility','hidden')
}
function point(e){
  if(layout)inspect(Math.floor((e.clientX-svg.getBoundingClientRect().left-layout.left)/layout.step))
}
svg.addEventListener('pointermove',point)
svg.addEventListener('pointerdown',point)
svg.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch')hideQuote()})
svg.addEventListener('blur',hideQuote)
svg.addEventListener('keydown',e=>{
  if(!layout)return
  if(e.key==='Escape')hideQuote()
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault()
    inspect((layout.index??Math.floor(layout.bars.length/2))+(e.key==='ArrowRight'?1:-1))
  }
})
new ResizeObserver(draw).observe(svg)
function labels(){
  $('bidSource').textContent='Exness · Bid'
  $('timeframes').setAttribute('aria-label',t('Candle interval','ช่วงเวลาแท่งเทียน'))
  $('retryCandles').textContent=t('Retry','ลองอีกครั้ง')
  $('chartMethod').textContent=t('Chart data and arrows','ที่มาของแท่งเทียนและลูกศร')
  $('candleNote').textContent=t('Arrows mark actual simulated MT5 fills. Up means buy, down means sell. Your browser reads Exness daily Bid ticks for this market directly to draw candles. These reference prices may differ from MT5 fills and TradingView on the broadcast. Archives can arrive later. Empty intervals are skipped and marked with a dotted divider.',
    'ลูกศรชี้ขึ้นคือซื้อ ชี้ลงคือขาย แสดงราคาในบัญชีแข่งขัน MT5 เบราว์เซอร์โหลดข้อมูลราคารับซื้อ (Bid) รายวันจาก Exness โดยตรงเพื่อสร้างแท่งเทียน ราคาอ้างอิงอาจต่างจากราคาที่เทรดได้และกราฟ TradingView ในไลฟ์ ไฟล์รายวันอาจมาช้า เส้นประแนวตั้งคั่นช่วงเวลาที่ไม่มีข้อมูล')
  for(const btn of $('timeframes').children)btn.setAttribute('aria-pressed',String(+btn.dataset.minutes*60000===period))
}
for(const btn of $('timeframes').children)btn.onclick=()=>{
  period=+btn.dataset.minutes*60000
  labels()
  draw()
}
function load(){
  const job=++id
  clearTimeout(timer)
  worker?.postMessage({id})
  quotes=[]
  state='loading'
  draw()
  const fail=()=>{
    if(job!==id)return
    state='unavailable'
    draw()
  }
  try{days=daysFor(trade.opened,trade.closed)}catch{fail();return}
  const cacheKey=d=>trade.symbol+'/'+d
  const missing=days.filter(d=>!cache.has(cacheKey(d)))
  function ready(){
    if(job!==id)return
    quotes=days.flatMap(d=>cache.get(cacheKey(d)))
    state='loaded'
    draw()
  }
  if(!missing.length){ready();return}
  timer=setTimeout(()=>{
    try{
      worker??=new Worker('/js/candle-worker.mjs?v=2.0.1',{type:'module'})
      worker.onerror=()=>{worker?.terminate();worker=null;fail()}
      worker.onmessage=({data})=>{
        if(data.id!==job||job!==id)return
        if(data.failed){fail();return}
        cache.set(cacheKey(data.day),data.bars)
        if(days.every(d=>cache.has(cacheKey(d)))){
          ready()
          while(cache.size>12)cache.delete(cache.keys().next().value)
        }
      }
      worker.postMessage({id:job,symbol:trade.symbol,days:missing})
    }catch{fail()}
  },180)
}
$('retryCandles').onclick=()=>{
  if(!trade)return
  for(const d of days)cache.delete(trade.symbol+'/'+d)
  load()
}
export function showCandles(row){
  const next=[row.symbol,row.side,row.opened,row.closed,row.entry,row.exit].join('/')
  trade=row
  labels()
  if(next===key){draw();return}
  key=next
  load()
}
export function clearCandles(){
  id++
  clearTimeout(timer)
  worker?.terminate()
  worker=null
  trade=key=layout=null
  days=quotes=[]
  cache.clear()
  svg.replaceChildren()
  svg.removeAttribute('aria-label')
  $('quote').textContent=''
  $('quote').hidden=true
}
