import {t,startLanguage,registerTranslations} from './language.mjs?v=2.15.0'
import {teams,normalizeSource} from './core.mjs?v=2.3.0'
import {i18nDict} from './i18n-dict.mjs?v=2.15.0'
import {M5,groupBars,visibleBars} from './market-bars.mjs?v=2.0.1'

registerTranslations(i18nDict)

const sourceKey='arena.source'
const rawSource=new URLSearchParams(location.search).get('utm_source')
if(rawSource!==null){
  try{sessionStorage.setItem(sourceKey,normalizeSource(rawSource))}catch{}
}
const $=id=>document.getElementById(id)
const put=(id,text)=>{const el=$(id);if(el)el.textContent=text}
const sign=n=>n>0?'gain':n<0?'loss':'flat'
const decimalsFor=sym=>sym==='XAUUSD'?2:sym==='USDJPY'?3:5
const fmtPrice=(n,sym)=>n.toLocaleString('en-US',{minimumFractionDigits:decimalsFor(sym),maximumFractionDigits:decimalsFor(sym)})
const money=cents=>(cents<0?'−':cents>0?'+':'')+'$'+(Math.abs(cents)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})

const teamProfiles={
  Claude:{
    en:'Cole (Anthropic Claude) style: Multi-candle structure and risk-boundary review. Fictional sample trades below demonstrate chart inspection only — no live competition P&L is implied.',
    th:'แนวทางทีม Cole (Anthropic Claude): วิเคราะห์โครงสร้างราคาหลายแท่งเทียนและขอบเขตความเสี่ยง รายการด้านล่างเป็นข้อมูลตัวอย่างสมมติเพื่อสาธิตการใช้งานกราฟเท่านั้น'
  },
  OpenAI:{
    en:'Miller (OpenAI GPT) style: Price-action regime evaluation within strict API cost limits. Fictional sample trades below demonstrate chart inspection only — no live competition P&L is implied.',
    th:'แนวทางทีม Miller (OpenAI GPT): ประเมินสภาวะราคาและขนาดสถานะภายใต้งบ API ที่กำหนด รายการด้านล่างเป็นข้อมูลตัวอย่างสมมติเพื่อสาธิตการใช้งานกราฟเท่านั้น'
  },
  Gemini:{
    en:'Kin (Google Gemini) style: Compact M5/M15/H1 context checks for lower token overhead. Fictional sample trades below demonstrate chart inspection only — no live competition P&L is implied.',
    th:'แนวทางทีม Kin (Google Gemini): ตรวจสอบโครงสร้าง M5/M15/H1 แบบกระชับเพื่อลดต้นทุนโทเค็น รายการด้านล่างเป็นข้อมูลตัวอย่างสมมติเพื่อสาธิตการใช้งานกราฟเท่านั้น'
  },
  Grok:{
    en:'Jane (xAI Grok) style: Momentum shift and volatility cycle tracking. Fictional sample trades below demonstrate chart inspection only — no live competition P&L is implied.',
    th:'แนวทางทีม Jane (xAI Grok): ติดตามการเปลี่ยนโมเมนตัมและความผันผวนของราคา รายการด้านล่างเป็นข้อมูลตัวอย่างสมมติเพื่อสาธิตการใช้งานกราฟเท่านั้น'
  }
}

const baseDay=Date.UTC(2026,11,18,0,0,0)
const sampleDatasets={
  Claude:[
    {symbol:'XAUUSD',side:'BUY',opened:baseDay+20*3600000+15*60000,closed:baseDay+22*3600000+40*60000,entry:2642.40,exit:2651.80,cents:9400,seed:11},
    {symbol:'EURUSD',side:'SELL',opened:baseDay+14*3600000+10*60000,closed:baseDay+16*3600000+25*60000,entry:1.05420,exit:1.05180,cents:4800,seed:23},
    {symbol:'USDJPY',side:'BUY',opened:baseDay+8*3600000+5*60000,closed:baseDay+10*3600000+30*60000,entry:154.210,exit:153.890,cents:-3200,seed:37},
    {symbol:'GBPUSD',side:'BUY',opened:baseDay+3*3600000+20*60000,closed:baseDay+5*3600000+45*60000,entry:1.26340,exit:1.26690,cents:5600,seed:41},
    {symbol:'XAUUSD',side:'SELL',opened:baseDay-4*3600000+30*60000,closed:baseDay-2*3600000+15*60000,entry:2638.90,exit:2643.10,cents:-4200,seed:53}
  ],
  OpenAI:[
    {symbol:'EURUSD',side:'BUY',opened:baseDay+21*3600000+5*60000,closed:baseDay+23*3600000+20*60000,entry:1.05110,exit:1.05460,cents:7000,seed:17},
    {symbol:'XAUUSD',side:'SELL',opened:baseDay+15*3600000+20*60000,closed:baseDay+17*3600000+50*60000,entry:2656.30,exit:2648.90,cents:7400,seed:29},
    {symbol:'GBPUSD',side:'SELL',opened:baseDay+9*3600000+10*60000,closed:baseDay+11*3600000+15*60000,entry:1.26720,exit:1.26950,cents:-3450,seed:43},
    {symbol:'USDJPY',side:'BUY',opened:baseDay+4*3600000+25*60000,closed:baseDay+6*3600000+50*60000,entry:153.680,exit:154.190,cents:6200,seed:59},
    {symbol:'EURUSD',side:'SELL',opened:baseDay-3*3600000+15*60000,closed:baseDay-1*3600000+35*60000,entry:1.05610,exit:1.05740,cents:-2600,seed:67}
  ],
  Gemini:[
    {symbol:'XAUUSD',side:'BUY',opened:baseDay+19*3600000+10*60000,closed:baseDay+21*3600000+35*60000,entry:2639.50,exit:2647.20,cents:7700,seed:13},
    {symbol:'USDJPY',side:'SELL',opened:baseDay+13*3600000+15*60000,closed:baseDay+15*3600000+40*60000,entry:154.820,exit:154.340,cents:5800,seed:31},
    {symbol:'GBPUSD',side:'BUY',opened:baseDay+7*3600000+30*60000,closed:baseDay+9*3600000+45*60000,entry:1.26180,exit:1.26010,cents:-2550,seed:47},
    {symbol:'EURUSD',side:'BUY',opened:baseDay+2*3600000+10*60000,closed:baseDay+4*3600000+25*60000,entry:1.04980,exit:1.05240,cents:5200,seed:61},
    {symbol:'USDJPY',side:'BUY',opened:baseDay-5*3600000+20*60000,closed:baseDay-3*3600000+10*60000,entry:153.950,exit:153.720,cents:-2800,seed:71}
  ],
  Grok:[
    {symbol:'GBPUSD',side:'SELL',opened:baseDay+20*3600000+30*60000,closed:baseDay+22*3600000+55*60000,entry:1.26840,exit:1.26410,cents:6450,seed:19},
    {symbol:'XAUUSD',side:'BUY',opened:baseDay+14*3600000+45*60000,closed:baseDay+17*3600000+5*60000,entry:2644.10,exit:2639.80,cents:-4300,seed:35},
    {symbol:'USDJPY',side:'SELL',opened:baseDay+8*3600000+20*60000,closed:baseDay+10*3600000+50*60000,entry:155.120,exit:154.510,cents:7300,seed:49},
    {symbol:'EURUSD',side:'BUY',opened:baseDay+3*3600000+10*60000,closed:baseDay+5*3600000+20*60000,entry:1.05230,exit:1.05510,cents:5600,seed:63},
    {symbol:'GBPUSD',side:'BUY',opened:baseDay-4*3600000+15*60000,closed:baseDay-2*3600000+40*60000,entry:1.25940,exit:1.25760,cents:-2700,seed:79}
  ]
}

const barCache=new Map()
function syntheticBars(trade){
  const key=[trade.symbol,trade.opened,trade.closed,trade.seed].join(':')
  if(barCache.has(key))return barCache.get(key)
  const total=600
  const anchorHour=Math.floor(trade.opened/3600000)*3600000
  const start=anchorHour-24*3600000
  const entrySlot=Math.floor((trade.opened-start)/M5)
  const exitSlot=Math.floor((trade.closed-start)/M5)
  const stepAmp=trade.symbol==='XAUUSD'?1.35:trade.symbol==='USDJPY'?0.085:0.00065
  const bars=[]
  let price=trade.entry
  let s=trade.seed
  const nextRand=()=>{s=(s*1664525+1013904223)>>>0;return (s/4294967296)-0.5}
  for(let i=0;i<total;i++){
    const at=start+i*M5
    let open=price
    let close
    if(i<entrySlot){
      const target=trade.entry-Math.sin((entrySlot-i)*0.28)*stepAmp*1.8
      close=open*0.65+target*0.35+nextRand()*stepAmp*0.9
    }else if(i<=exitSlot){
      const ratio=(i-entrySlot)/Math.max(1,exitSlot-entrySlot)
      const target=trade.entry+(trade.exit-trade.entry)*ratio
      close=i===exitSlot?trade.exit:target+nextRand()*stepAmp*0.8
      if(i===entrySlot)open=trade.entry
    }else{
      close=open+nextRand()*stepAmp*1.1
    }
    const wickUp=Math.abs(nextRand())*stepAmp*1.15+stepAmp*0.2
    const wickDn=Math.abs(nextRand())*stepAmp*1.15+stepAmp*0.2
    const high=Math.max(open,close)+wickUp
    const low=Math.min(open,close)-wickDn
    bars.push({at,open,high,low,close})
    price=close
  }
  barCache.set(key,bars)
  return bars
}

const svg=$('candlePlot')
const colors={entry:'#79dfff',exit:'#ffc64a',grid:'#1d3146',label:'#9eb3c9',up:'#27d5ab',down:'#ff687d'}
let activeTeam='Claude',rows=[],page=0,selectedIndex=0,period=M5,layout=null,cursor=null
const pageSize=5

const clock=ms=>new Date(ms+7*3600000).toISOString().slice(11,16)
const dateFmt=ms=>new Date(ms+7*3600000).toISOString().slice(5,10).split('-').reverse().join('/')
function timeLabel(at,format='full'){
  const opts={timeZone:'Asia/Bangkok',day:'numeric',month:'short'}
  if(format==='full')Object.assign(opts,{year:'numeric',second:'2-digit'})
  if(format!=='day')Object.assign(opts,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return new Intl.DateTimeFormat(t('en-GB','th-TH'),opts).format(at)
}
function el(tag,attrs,text){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v))
  if(text!==undefined)node.textContent=text
  svg.append(node)
  return node
}
const line=(x1,y1,x2,y2,stroke,attrs={})=>el('line',{x1,y1,x2,y2,stroke,'stroke-width':1,...attrs})
const label=(x,y,s,anchor='middle',color=colors.label)=>el('text',{x,y,'text-anchor':anchor,fill:color},s)
function marker(kind,x,y,up,w,h){
  const color=colors[kind],d=up?1:-1
  const text=kind==='entry'?t('Entry','เข้า'):t('Exit','ออก')
  const ty=up?h-39:18
  const cx=Math.max(29,Math.min(w-29,x))
  line(x,y+d*19,x,ty-d*10,color,{'stroke-dasharray':'2 3',opacity:0.8})
  el('path',{d:'M0 0L-8 11H-3V22H3V11H8Z',transform:`translate(${x} ${y}) scale(1 ${d})`,
    'data-marker':kind,fill:color,stroke:'#07111e','stroke-width':1.3,'stroke-linejoin':'round'})
  el('rect',{x:cx-25,y:ty-11,width:50,height:22,rx:6,fill:color})
  const caption=label(cx,ty+4,text,'middle','#061320')
  caption.setAttribute('class','arrowText')
}

function drawChart(){
  const trade=rows[selectedIndex]
  if(!trade||!svg)return
  const w=svg.clientWidth||640,h=svg.clientHeight||292
  const view=visibleBars(groupBars(syntheticBars(trade),period),trade,period)
  const bars=view?.bars||[]
  const hint=t('Tap or hover a candle to inspect sample OHLC prices.','แตะหรือเลื่อนเมาส์บนแท่งเทียนเพื่อดูราคาตัวอย่าง OHLC')
  put('candleStatus',hint)
  $('retryCandles').hidden=true
  $('candleBox').dataset.state='ready'
  const range=[trade.entry,trade.exit,...bars.flatMap(b=>[b.high,b.low])]
  const min=Math.min(...range),max=Math.max(...range)
  const gap=Math.max(max-min,max*0.000001,1e-10)
  const digits=decimalsFor(trade.symbol)
  const tickPrice=n=>n.toFixed(digits)
  const left=10,right=w-12-tickPrice(max).length*(w<400?6.1:6.9),width=right-left
  const top=57,bottom=h-78
  const y=n=>max===min?(bottom+top)/2:top+(max-n)*(bottom-top)/gap
  const step=width/Math.max(1,bars.length)
  const x=i=>left+step*(i+0.5)
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`)
  svg.setAttribute('aria-label',`${trade.symbol} ${trade.side} · ${t('Entry ','เข้า ')}${fmtPrice(trade.entry,trade.symbol)} · ${t('Exit ','ออก ')}${fmtPrice(trade.exit,trade.symbol)} · ${hint}`)
  svg.replaceChildren()
  $('quote').hidden=true
  layout=null
  for(let i=0;i<=(max===min?0:4);i++){
    const v=max-i*gap/4
    line(left,y(v),right,y(v),colors.grid)
    label(right+6,y(v)+3,tickPrice(v),'start')
  }
  if(view&&bars.length){
    const n=w<430?3:5
    for(let i=0;i<n;i++){
      const idx=Math.round((bars.length-1)*i/(n-1))
      const b=bars[idx],px=x(idx)
      line(px,9,px,h-23,colors.grid)
      label(px,h-8,clock(b.at),i===0?'start':i===n-1?'end':'middle')
    }
    const body=Math.max(1.2,Math.min(13,step*0.71))
    bars.forEach((b,i)=>{
      const px=x(i),color=b.close>=b.open?colors.up:colors.down
      const hi=y(b.high),lo=y(b.low),open=y(b.open),close=y(b.close)
      line(px,hi,px,lo,color)
      el('rect',{x:px-body/2,y:Math.min(open,close),width:body,height:Math.max(1,Math.abs(open-close)),fill:color,'data-bar':i})
    })
    layout={bars,left,right,step,x,symbol:trade.symbol}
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
  const {bars,left,right,x,symbol}=layout
  const index=Math.min(bars.length-1,Math.max(0,i))
  const b=bars[index],px=x(index)
  layout.index=index
  cursor.setAttribute('x1',px)
  cursor.setAttribute('x2',px)
  cursor.setAttribute('visibility','visible')
  const tip=$('quote')
  tip.textContent=`${dateFmt(b.at)} ${clock(b.at)}\nO  ${fmtPrice(b.open,symbol)}\nH  ${fmtPrice(b.high,symbol)}\nL  ${fmtPrice(b.low,symbol)}\nC  ${fmtPrice(b.close,symbol)}`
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
new ResizeObserver(drawChart).observe(svg)

function renderDetail(index){
  selectedIndex=index
  const row=rows[index]
  if(!row)return
  put('symbolName',row.symbol)
  put('direction',row.side)
  $('direction').dataset.outcome=row.side==='BUY'?'gain':'loss'
  $('tradeNet').dataset.outcome=sign(row.cents)
  put('tradeNet',money(row.cents))
  put('entryPrice',fmtPrice(row.entry,row.symbol))
  put('exitPrice',fmtPrice(row.exit,row.symbol))
  for(const [id,at] of [['entryTime',row.opened],['exitTime',row.closed]]){
    $(id).dateTime=new Date(at).toISOString()
    put(id,timeLabel(at))
  }
  const seconds=Math.floor((row.closed-row.opened)/1000)
  const held=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
  put('duration',t('Sample duration ','ระยะเวลาตัวอย่าง ')+held+t(' · Fictional data (UTC+7)',' · ข้อมูลสมมติ (UTC+7)'))
  for(const el of $('historyBody').querySelectorAll('[data-index]')){
    el.setAttribute('aria-pressed',String(Number(el.dataset.index)===index))
  }
  drawChart()
}

function renderList(index=0){
  page=Math.floor(index/pageSize)
  const start=page*pageSize,list=rows.slice(start,start+pageSize)
  const max=Math.max(1,...list.map(r=>Math.abs(r.cents)))
  $('barScale').replaceChildren()
  for(const cents of [max,0,-max]){
    const sp=document.createElement('span')
    sp.textContent=cents?money(cents):'0'
    $('barScale').append(sp)
  }
  const buttons=[],bars=[]
  list.forEach((r,i)=>{
    const item=document.createElement('button'),bar=document.createElement('button')
    item.type='button';bar.type='button'
    const lbl=document.createElement('span')
    lbl.textContent=r.symbol+' '
    const sm=document.createElement('small');sm.textContent=r.side
    const tm=document.createElement('time');tm.textContent=timeLabel(r.closed,'short')
    lbl.append(sm,tm)
    const st=document.createElement('strong');st.textContent=money(r.cents);st.dataset.outcome=sign(r.cents)
    item.append(lbl,st)
    bar.dataset.outcome=sign(r.cents)
    bar.style.setProperty('--height',Math.abs(r.cents)/max*44+'%')
    const desc=`${r.symbol} ${r.side} · ${timeLabel(r.closed)} · ${money(r.cents)}`
    item.title=desc
    bar.title=desc
    bar.setAttribute('aria-label',desc)
    for(const btn of [item,bar]){
      btn.dataset.index=start+i
      btn.onclick=()=>renderDetail(start+i)
    }
    buttons.push(item)
    bars.unshift(bar)
  })
  $('list').replaceChildren(...buttons)
  $('bars').replaceChildren(...bars)
  put('oldest',timeLabel(list.at(-1).closed,'short'))
  put('newest',list.length>1?timeLabel(list[0].closed,'short'):'')
  put('pageLabel',`${start+1}–${start+list.length} / ${rows.length}`)
  put('page',`${page+1} / ${Math.ceil(rows.length/pageSize)}`)
  $('older').disabled=start+list.length>=rows.length
  $('newer').disabled=page===0
  renderDetail(index)
}

function applyFilters(){
  const all=sampleDatasets[activeTeam]||sampleDatasets.Claude
  const market=$('market').value
  const sideFilter=$('range').value
  rows=all.filter(r=>(!market||r.symbol===market)&&(!sideFilter||r.side===sideFilter))
  const total=rows.reduce((s,r)=>s+r.cents,0)
  put('totalLabel',t(`Sample net · ${rows.length} trades`,`สุทธิตัวอย่าง · ${rows.length} รายการ`))
  $('totalNet').dataset.outcome=rows.length?sign(total):'flat'
  put('totalNet',rows.length?money(total):'—')
  $('historyBody').hidden=!rows.length
  $('noTrades').hidden=!!rows.length
  if(!rows.length){
    put('noTrades',t('No sample trades match this filter.','ไม่มีรายการตัวอย่างที่ตรงกับตัวกรองนี้'))
    return
  }
  renderList(0)
}

function renderAll(){
  const lang=document.documentElement.lang
  for(const btn of $('replayTeamBar').children){
    btn.setAttribute('aria-pressed',String(btn.dataset.team===activeTeam))
  }
  const prof=teamProfiles[activeTeam]
  put('replayTeamContext',t(prof.en,prof.th))
  put('historyTitle',t('Sample trade history','ตัวอย่างรายการเทรดสมมติ'))
  put('settled',t('Fictional sample · Not live data','ตัวอย่างสมมติ · ไม่ใช่ผลจริง'))
  put('asOf',t(`Fictional demo dataset · ${teams[activeTeam].host} (${activeTeam}) style preview`,
    `ชุดข้อมูลสาธิตสมมติ · ตัวอย่างมุมมองทีม ${teams[activeTeam].host} (${activeTeam})`))
  const curMarket=$('market').value
  const all=sampleDatasets[activeTeam]||sampleDatasets.Claude
  const symbols=[...new Set(all.map(r=>r.symbol))].sort()
  $('market').replaceChildren(new Option(t('All markets','ทุกสินทรัพย์'),''),...symbols.map(s=>new Option(s,s)))
  if(symbols.includes(curMarket))$('market').value=curMarket
  const curRange=$('range').value
  $('range').replaceChildren(
    new Option(t('All sample trades','ตัวอย่างทั้งหมด'),''),
    new Option(t('BUY only','เฉพาะ BUY'),'BUY'),
    new Option(t('SELL only','เฉพาะ SELL'),'SELL')
  )
  if(['','BUY','SELL'].includes(curRange))$('range').value=curRange
  put('marketLabel',t('Market','สินทรัพย์'))
  put('rangeLabel',t('Direction','ทิศทาง'))
  put('entryLabel',t('Entry price','ราคาเข้า'))
  put('exitLabel',t('Exit price','ราคาออก'))
  put('netLabel',t('Sample P&L','กำไรขาดทุนตัวอย่าง'))
  put('bidSource',t('Synthetic · Preview','กราฟตัวอย่าง · สาธิต'))
  $('timeframes').setAttribute('aria-label',t('Candle interval','ช่วงเวลาแท่งเทียน'))
  for(const btn of $('timeframes').children)btn.setAttribute('aria-pressed',String(+btn.dataset.minutes*60000===period))
  put('chartMethod',t('About this preview','เกี่ยวกับตัวอย่างกราฟนี้'))
  put('candleNote',t('This standalone preview generates synthetic M5, M15, and H1 candlesticks in your browser from fictional sample trades. It makes zero external requests and does not reflect live competition trades.',
    'หน้าตัวอย่างนี้สร้างแท่งเทียน M5, M15 และ H1 แบบจำลองในเบราว์เซอร์จากรายการตัวอย่างสมมติ ไม่มีการเชื่อมต่อข้อมูลสดและไม่ใช่รายการเทรดจริง'))
  put('barLabel',t('Sample P&L by trade · USD','กำไรขาดทุนตัวอย่างรายออร์เดอร์ · USD'))
  put('barHelp',t('Select a bar or row to inspect a sample trade.','กดแท่งกราฟหรือรายการด้านขวาเพื่อดูรายละเอียดตัวอย่าง'))
  put('orderTitle',t('Sample closes','รายการตัวอย่าง'))
  put('pnlHead',t('Sample · USD','ตัวอย่าง · USD'))
  put('older',t('← Older','← เก่ากว่า'))
  put('newer',t('Newer →','ใหม่กว่า →'))
  put('tradeNote',t('Fictional sample data only — never real orders or investment advice. Sign in to Arena Replay to inspect live 30-day team recap and up to 500 competition demo trades.',
    'ข้อมูลตัวอย่างสมมติเพื่อการศึกษาเท่านั้น — ไม่ใช่คำสั่งซื้อขายจริงหรือคำแนะนำการลงทุน เข้าสู่ระบบ Arena Replay เพื่อดูสรุปจริงในพอร์ตจำลองสูงสุด 500 ออร์เดอร์ต่อทีม'))
  $('replayFollowCta').href='/follow?lang='+lang
  const homeBase=document.documentElement.dataset.pageLang==='th'?'/th/':'/'
  $('replayRegisterCta').href=`${homeBase}?utm_source=replay${lang==='th'&&homeBase==='/'?'&lang=th':''}#register-exness`
  applyFilters()
}

for(const btn of $('replayTeamBar').children){
  btn.onclick=()=>{activeTeam=btn.dataset.team;renderAll()}
}
for(const btn of $('timeframes').children){
  btn.onclick=()=>{period=+btn.dataset.minutes*60000;renderAll()}
}
$('market').onchange=$('range').onchange=()=>applyFilters()
$('older').onclick=()=>renderList((page+1)*pageSize)
$('newer').onclick=()=>renderList((page-1)*pageSize)
$('replayRegisterCta').addEventListener('click',()=>{
  try{if(!sessionStorage.getItem(sourceKey))sessionStorage.setItem(sourceKey,'replay')}catch{}
})

startLanguage(renderAll)
