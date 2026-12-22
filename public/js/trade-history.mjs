import {t} from './language.mjs?v=1.5.0'

const $=id=>document.getElementById(id)
const put=(id,text)=>{$(id).textContent=text}
const sign=n=>n>0?'gain':n<0?'loss':'flat'
const price=n=>n.toLocaleString('en-US',{maximumFractionDigits:10,minimumFractionDigits:2})
const money=cents=>(cents<0?'−':cents>0?'+':'')+'$'+(Math.abs(cents)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const pageSize=8
const stamp=row=>[row.symbol,row.side,row.opened,row.closed,row.entry,row.exit,row.cents].join('/')
let current=null,selection='',page=0,rows=[],language=''
function time(at,format='full'){
  const opts={timeZone:'Asia/Bangkok',day:'numeric',month:'short'}
  if(format==='full')Object.assign(opts,{year:'numeric',second:'2-digit'})
  if(format!=='day')Object.assign(opts,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return new Intl.DateTimeFormat(t('en-GB','th-TH'),opts).format(at)
}
function child(node,tag,text){
  const el=document.createElement(tag)
  el.textContent=text
  node.append(el)
  return el
}
function amount(id,cents){
  $(id).dataset.outcome=sign(cents)
  put(id,money(cents))
}
function detail(index){
  const row=rows[index]
  selection=stamp(row)
  put('symbolName',row.symbol)
  put('direction',row.side)
  $('direction').dataset.outcome=row.side==='BUY'?'gain':'loss'
  amount('tradeNet',row.cents)
  put('entryPrice',price(row.entry))
  put('exitPrice',price(row.exit))
  for(const [id,at] of [['entryTime',row.opened],['exitTime',row.closed]]){
    $(id).dateTime=new Date(at).toISOString()
    put(id,time(at))
  }
  // Show only two fills. Neither intermediate quotes nor OHLC are available.
  const move=Math.sign(row.exit-row.entry)
  const y=50+move*30, end=100-y
  $('guides').setAttribute('d','M18 0V100 M402 0V100 M0 '+y+'H60 M360 '+end+'H420')
  $('tradeLine').setAttribute('d','M18 '+y+'L402 '+end)
  $('tradeLine').dataset.outcome=sign(row.cents)
  $('entryDot').setAttribute('d','M18 '+(y-8)+'l8 8-8 8-8-8Z')
  $('exitDot').setAttribute('d','M395 '+(end-7)+'h14v14h-14Z')
  $('pathChart').setAttribute('aria-label',row.symbol+' '+row.side+' · '+t('Entry ','เข้า ')+price(row.entry)+' · '+t('Exit ','ออก ')+price(row.exit)+' · '+money(row.cents))
  const seconds=Math.floor((row.closed-row.opened)/1000)
  const held=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
  put('duration',t('Held ','ถือสถานะ ')+held+t(' · Entry and exit only. No prices between fills.',' · แสดงเฉพาะราคาเข้าและออก ไม่มีข้อมูลราคาระหว่างทาง'))
  for(const el of $('historyBody').querySelectorAll('[data-index]')){
    el.setAttribute('aria-pressed',String(Number(el.dataset.index)===index))
  }
}
function pageView(index){
  page=Math.floor(index/pageSize)
  const start=page*pageSize, list=rows.slice(start,start+pageSize)
  const max=Math.max(1,...list.map(r=>Math.abs(r.cents)))
  $('barScale').replaceChildren()
  for(const cents of [max,0,-max])child($('barScale'),'span',cents?money(cents):'0')
  const buttons=[],bars=[]
  list.forEach((r,i)=>{
    const item=document.createElement('button'),bar=document.createElement('button')
    const label=child(item,'span',r.symbol+' ')
    child(label,'small',r.side)
    child(label,'time',time(r.closed,'short'))
    child(item,'strong',money(r.cents)).dataset.outcome=sign(r.cents)
    bar.dataset.outcome=sign(r.cents)
    bar.style.setProperty('--height',Math.abs(r.cents)/max*44+'%')
    const desc=r.symbol+' '+r.side+' · '+time(r.closed)+' · '+money(r.cents)
    bar.title=desc
    for(const button of [item,bar]){
      button.setAttribute('aria-label',desc)
      button.dataset.index=start+i
      button.onclick=()=>{
        detail(start+i)
        const panel=$('symbolName').closest('.tradeFocus')
        if(panel.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start'})
      }
    }
    buttons.push(item)
    bars.unshift(bar)
  })
  $('list').replaceChildren(...buttons)
  $('bars').replaceChildren(...bars)
  put('oldest',time(list.at(-1).closed,'short'))
  put('newest',list.length>1?time(list[0].closed,'short'):'')
  put('pageLabel',(start+1)+'–'+(start+list.length)+' / '+rows.length)
  put('page',(page+1)+' / '+Math.ceil(rows.length/pageSize))
  $('older').disabled=start+list.length>=rows.length
  $('newer').disabled=page===0
  detail(index)
}
function filter(keep=false){
  const days=Number($('range').value)
  const market=$('market').value
  const since=days?current.now-days*86400000:0
  rows=current.history.trades.filter(r=>(!market||r.symbol===market)&&r.closed>=since)
  const total=rows.reduce((sum,r)=>sum+r.cents,0)
  put('totalLabel',t('Net · '+rows.length+' trades','สุทธิ · '+rows.length+' รายการ'))
  amount('totalNet',total)
  $('historyBody').hidden=!rows.length
  $('noTrades').hidden=!!rows.length
  if(!rows.length){
    put('totalNet','—')
    put('noTrades',t('No closed trades for these filters.','ไม่มีรายการปิดตามตัวกรองนี้'))
    return
  }
  const index=keep?rows.findIndex(r=>stamp(r)===selection):-1
  pageView(Math.max(0,index))
}
function clear(){
  current=null
  rows=[]
  page=0
  selection=''
  for(const id of ['list','market','bars','barScale'])$(id).replaceChildren()
  for(const id of ['asOf','symbolName','direction','tradeNet','totalNet','entryPrice','exitPrice','entryTime','exitTime','duration','oldest','newest','totalLabel','pageLabel','page'])put(id,'')
  for(const id of ['entryTime','exitTime'])$(id).removeAttribute('datetime')
  for(const id of ['tradeLine','entryDot','exitDot','guides'])$(id).removeAttribute('d')
  $('pathChart').removeAttribute('aria-label')
  $('range').value='0'
}
export function renderHistory(pass){
  $('history').hidden=!pass
  if(current&&current.team!==pass?.team)clear()
  if(!pass)return
  const lang=document.documentElement.lang
  const book=pass.history
  const available=!!book?.trades?.length
  put('historyTitle',t('Trade history','ประวัติการเทรด'))
  put('settled',t('Simulation · Closed trades','บัญชีจำลอง · ปิดแล้วเท่านั้น'))
  $('filters').hidden=$('historyBody').hidden=!available
  $('noTrades').hidden=available
  if(!available){
    clear()
    put('noTrades',book?t('No closed trades for this team yet.','ทีมนี้ยังไม่มีรายการปิด'):t('Trade history is currently unavailable. Please retry later.','ยังโหลดประวัติไม่ได้ กรุณาลองใหม่ภายหลัง'))
    return
  }
  const stale=pass.now-book.asOf>2*3600000
  const lag=(pass.summary?.wins+pass.summary?.losses)>book.trades.length&&book.trades.length<500
  const warning=stale||lag?t(' · Newer trades may be missing.',' · ประวัติอาจยังไม่รวมรายการล่าสุด'):''
  put('asOf',t('MT5 export · ','ข้อมูล MT5 ณ ')+time(book.asOf)+t(' Bangkok time',' เวลาไทย')+warning)
  $('asOf').classList.toggle('delayed',stale||lag)
  if(current?.history.asOf===book.asOf&&language===lang&&$('range').value==='0'){
    current=pass
    $('historyBody').hidden=!rows.length
    $('noTrades').hidden=!!rows.length
    return
  }
  language=lang
  current=pass
  const symbol=$('market').value
  const symbols=[...new Set(book.trades.map(r=>r.symbol))].sort()
  $('market').replaceChildren(new Option(t('All markets','ทุกสินทรัพย์'),''),...symbols.map(s=>new Option(s,s)))
  if(symbols.includes(symbol))$('market').value=symbol
  put('marketLabel',t('Market','สินทรัพย์'))
  put('rangeLabel',t('Closed within','ช่วงเวลาที่ปิด'))
  for(const opt of $('range').options){
    opt.textContent=opt.value==='0'?t('All available','ทั้งหมด'):opt.value==='1'?t('Last 24 hours','24 ชั่วโมงล่าสุด'):opt.value+t(' days',' วันล่าสุด')
  }
  put('entryLabel',t('◆ Entry price','◆ ราคาเข้า'))
  put('exitLabel',t('■ Exit price','■ ราคาออก'))
  put('netLabel',t('Net P&L','กำไรขาดทุนสุทธิ'))
  put('barLabel',t('P&L by trade · USD','กำไรขาดทุนรายออร์เดอร์ · USD'))
  put('barHelp',t('Select a bar to inspect a trade. Oldest to newest on this page.','กดแท่งกราฟเพื่อดูรายการ เรียงตามเวลาปิดจากเก่าไปใหม่ในหน้านี้'))
  put('orderTitle',t('Latest closes first','รายการปิดล่าสุด'))
  put('pnlHead',t('Net · USD','สุทธิ · USD'))
  put('older',t('← Older','← เก่ากว่า'))
  put('newer',t('Newer →','ใหม่กว่า →'))
  put('tradeNote',t('Bangkok time (UTC+7). Up to 500 recent closed trades. Net trading P&L includes commission and swap, before AI fees. The totals above reflect your filters.','เวลาไทย (UTC+7) แสดงสูงสุด 500 รายการปิดล่าสุด ยอดสุทธิตามตัวกรองรวมค่าคอมมิชชันและสวอปแล้ว ยังไม่หักค่าใช้ AI'))
  $('market').onchange=$('range').onchange=()=>filter()
  $('older').onclick=()=>pageView((page+1)*pageSize)
  $('newer').onclick=()=>pageView((page-1)*pageSize)
  filter(true)
}
