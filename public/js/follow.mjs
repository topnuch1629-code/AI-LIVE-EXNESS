import {renderHistory} from './trade-history.mjs?v=1.7.0'
import {initAuth,renderAuth,session,resetLogin} from './membership.mjs?v=1.5.0'
import {startLanguage,t} from './language.mjs?v=1.5.0'
import {teams,youtube,current} from './core.mjs?v=1.3.0'

const $=id=>document.getElementById(id)
const put=(id,en,th)=>{$(id).textContent=t(en,th)}
const show=(id,on)=>{$(id).hidden=!on}
const day=86400000
let choice='Gemini', pass=null, busy=false, error=false, step=0, lastSeen=0, notify=false
let expiryTimer,account='',clockOffset=0
const serverTime=()=>Date.now()+clockOffset
const names=Object.keys(teams)
for(const name of names){
  const button=document.createElement('button')
  button.className='pick'
  button.dataset.team=name
  button.innerHTML='<img alt="" src="/assets/team-'+name+'.png"><span><strong>'+teams[name].host+'</strong><small>'+name+'</small></span>'
  button.onclick=()=>{choice=name;renderChoice()}
  $('options').append(button)
}
function renderChoice(){
  for(const button of $('options').children){
    button.setAttribute('aria-pressed',String(button.dataset.team===choice))
    button.disabled=busy
  }
  const name=teams[choice].host
  if(pass?.previous){
    put('start','Link my existing trial →','เชื่อมสิทธิ์ทดลองเดิม →')
    return
  }
  put('start','Follow '+name+' free for 30 days →','ลองตาม '+name+' ฟรี 30 วัน →')
}
function date(epoch){
  return new Intl.DateTimeFormat(t('en-GB','th-TH'),{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'}).format(epoch)
}
function renderPractice(){
  const phases=[
    t('Waiting','รอรายการ'),
    t('Position opened','เปิดสถานะ'),
    t('Protection updated','ปรับการป้องกัน'),
    t('Position closed','ปิดสถานะ')
  ]
  const stories=[
    t('The simulated team waits for a candle to close.','ทีมจำลองรอให้แท่งเทียนปิดก่อนประเมิน'),
    t('The team opens a simulated position when its conditions are met.','ทีมเปิดสถานะจำลองเมื่อเงื่อนไขครบ'),
    t('The team adjusts its protection as volatility rises.','ทีมปรับการป้องกันเมื่อความผันผวนเพิ่มขึ้น'),
    t('The team exits when the original conditions change.','ทีมปิดสถานะเมื่อเงื่อนไขเปลี่ยนไป')
  ]
  put('lesson','Walk through a simulated trade','ลองตามจังหวะเข้า–ออก')
  put('fiction','Fictional example','ตัวอย่างสมมติ')
  put('lessonText','Step through a practice position. This example is separate from the competition and sends no orders.','กดทีละขั้นเพื่อดูพอร์ตจำลองทำตามทีม เหตุการณ์นี้แต่งขึ้นเพื่อสาธิต แยกจากผลการแข่งขัน ไม่มีการส่งคำสั่งซื้อขาย')
  put('masterTitle',teams[pass.team].host+' · Example','ตัวอย่างทีม '+teams[pass.team].host)
  put('mirrorTitle','My simulated portfolio','พอร์ตจำลองของฉัน')
  $('master').textContent=$('mirror').textContent=phases[step]
  $('events').replaceChildren(...stories.slice(0,step+1).map(text=>{
    const li=document.createElement('li')
    li.textContent=text
    return li
  }))
  $('next').textContent=[t('Simulate opening','จำลองการเปิดสถานะ'),t('Simulate adjustment','จำลองการปรับการป้องกัน'),t('Simulate closing','จำลองการปิดสถานะ'),t('Start again','เริ่มตัวอย่างใหม่')][step]
}
function showRounds(rounds){
  const expanded=new Set([...$('rounds').querySelectorAll('details[open]')].map(el=>el.dataset.stamp))
  $('rounds').replaceChildren(...rounds.map(({from,changes,trimmed,to,wins,losses})=>{
    const block=document.createElement('details'),label=document.createElement('summary'),line=document.createElement('ol')
    block.dataset.stamp=String(to)
    block.open=expanded.has(block.dataset.stamp)
    label.textContent=date(to)+' · '+t(wins+' wins / '+losses+' losses','ชนะ '+wins+' · แพ้ '+losses)
    const legend=document.createElement('p')
    legend.className='note'
    legend.textContent=t('Open positions at each observed change','จำนวนสถานะที่เปิดอยู่ ณ แต่ละจังหวะที่ตรวจพบ')
    const peak=Math.max(1,...changes.map(([,n])=>n))
    const samples=[[from,0],...changes,[to,0]]
    if(!changes.length)samples.splice(1,0,[null,null])
    if(trimmed)samples.splice(2,0,[null,null])
    for(const [stamp,count] of samples){
      const item=document.createElement('li')
      if(stamp){
        const bar=document.createElement('span')
        bar.className='observation'
        bar.style.setProperty('--ratio',(100*count/peak)+'%')
        bar.textContent=String(count)
        item.append(date(stamp),bar)
      }else{
        item.textContent=trimmed?t('Intermediate observations omitted.','ละบางจุดระหว่างรอบ'):t('Entry was between observations.','เข้าเทรดระหว่างรอบเก็บข้อมูล จึงไม่ทราบเวลาเข้า')
      }
      line.append(item)
    }
    block.append(label,legend,line)
    return block
  }))
}
function renderSummary(){
  const {state,summary}=pass
  put('records','Competition recap','สรุปผลการแข่งขันจำลอง')
  const active=state==='active'
  show('counts',active&&!!summary)
  show('method',active&&!!summary)
  $('notice').textContent=$('date').textContent=''
  showRounds(active&&summary?summary.rounds:[])
  if(!active){
    $('notice').textContent=state==='paused'?t('Updates are paused. Resume to view the latest recap.','พักการติดตามแล้ว กดติดตามต่อเพื่อดูสรุปล่าสุด'):t('Your trial has ended. No payment was taken.','ครบกำหนดทดลองแล้ว ไม่มีการเรียกเก็บเงิน')
    return
  }
  if(!summary){
    put('notice','Waiting for a verified team summary. You can explore the example below.','กำลังรอสรุปที่ตรวจสอบได้ของทีมนี้ ระหว่างนี้ลองเล่นตัวอย่างด้านล่างได้')
    return
  }
  $('date').textContent=t('Snapshot taken ','บันทึกเมื่อ ')+date(summary.stamp)
  put('winLabel','Total wins','ชนะสะสม')
  put('loseLabel','Total losses','แพ้สะสม')
  $('won').textContent=summary.wins
  $('lost').textContent=summary.losses
  if(error||!current(summary.stamp)){
    put('notice','Updates delayed. Showing a historical summary only.','ข้อมูลล่าช้า แสดงเฉพาะสรุปย้อนหลัง')
  }else if(notify){
    put('notice','New completed round available. Expand the first row to review it.','มีรอบที่ปิดครบแล้ว กดรายการแรกเพื่อดูย้อนหลัง')
  }else if(!summary.rounds.length){
    put('notice','Waiting for a full round with no positions open at either end.','รอเก็บข้อมูลครบหนึ่งรอบ ตั้งแต่ก่อนเข้าเทรดจนปิดสถานะทั้งหมด')
  }
  put('method','Team totals cover the contest. Each row groups all trades between two observations with no open positions. Times are observation times. Some updates may be missing. Up to 60 rounds from the last 30 days.','ยอดสะสมเป็นของทีมตลอดการแข่งขัน แต่ละแถวรวมรายการระหว่างสองช่วงที่ไม่มีสถานะค้าง เวลาเป็นเวลาที่ระบบตรวจพบ อาจมีช่วงที่ไม่ได้เก็บข้อมูล แสดงสูงสุด 60 รอบใน 30 วันล่าสุด')
}
function render(){
  const lang=document.documentElement.lang
  $('home').href='/?lang='+lang
  $('standings').href=$('back').href='/?lang='+lang+'#standings'
  $('watch').href=youtube.liveUrl
  put('back','← Back to results','← กลับไปดูผลการแข่งขัน')
  put('watch','Watch on YouTube ↗','ดูไลฟ์บน YouTube ↗')
  put('warning','Educational simulation only. No trading signals or real orders. Past performance does not predict returns. AI Arena Trades is independent of Exness.','ใช้เงินจำลองเพื่อการศึกษาเท่านั้น ไม่มีสัญญาณให้เทรดตามหรือการส่งคำสั่งจริง ผลในอดีตไม่รับประกันผลในอนาคต AI Arena Trades เป็นโครงการอิสระจาก Exness')
  put('heading','Follow an AI team','ลองตามทีม AI')
  put('offer','Free for 30 days','ฟรี 30 วัน')
  put('lead','Pick a team and review entry prices, exits and net results on a chart. No MT5 or API key needed.','เลือกทีมจากไลฟ์ ดูราคาเข้า–ออกและกำไรขาดทุนย้อนหลังบนกราฟ ไม่ต้องติดตั้ง MT5 หรือใช้ API Key')
  put('choose','Choose one team','เลือกทีมที่อยากติดตาม 1 ทีม')
  const previous=pass?.previous
  show('options',!previous)
  if(previous){
    $('choose').textContent=t('Earlier trial · ','สิทธิ์เดิมของทีม ')+teams[previous.team].host
    $('terms').textContent=t('Keep the same team and end date · ','ใช้ทีมและวันหมดอายุเดิม · ')+date(previous.expires)
  }else put('terms','One trial per verified account. Your 30 days begin when you follow a team. Use the same email on all your devices.','ทดลองได้ครั้งเดียวต่อบัญชีที่ยืนยันอีเมล เริ่มนับ 30 วันเมื่อกดติดตามทีม ใช้อีเมลเดิมได้ทุกเครื่อง')
  put('error','Could not check membership. Allow site storage and try again.','ตรวจสิทธิ์ไม่ได้ โปรดอนุญาตการจัดเก็บข้อมูลเว็บไซต์แล้วลองอีกครั้ง')
  put('retry','Retry','ลองอีกครั้ง')
  put('loading','Checking your trial…','กำลังตรวจสิทธิ์ทดลอง…')
  show('alert',error)
  show('loading',!pass&&!error)
  renderAuth()
  const member=['active','paused','expired'].includes(pass?.state)
  show('auth',pass?.state==='anonymous')
  show('profile',!!account)
  $('account').textContent=account
  show('used',pass?.state==='used')
  show('intro',!member)
  show('select',pass?.state==='new')
  show('member',member)
  show('practice',pass?.state==='active')
  renderHistory(pass?.state==='active'?pass:null)
  renderChoice()
  if(!member)return
  const {state,team,expires}=pass
  const left=Math.max(0,Math.min(30,Math.ceil((expires-serverTime())/day)))
  $('myTeam').textContent=teams[team].host+' / '+team
  $('state').textContent=state==='expired'?t('Expired','หมดอายุ'):state==='paused'?t('Paused','พักการติดตาม'):t('Following','กำลังติดตาม')
  put('pass',left+' days left', 'เหลือ '+left+' วัน')
  $('timebar').style.width=(100*left/30)+'%'
  $('expires').textContent=t('Trial ends ','วันหมดอายุ ')+date(expires)
  put('passNote','One trial across all devices. Pausing won’t extend it. No charges or automatic renewal.','ทุกเครื่องใช้สิทธิ์เดียวกัน การพักไม่เลื่อนวันหมดอายุ ไม่มีค่าใช้จ่ายและไม่ต่ออายุอัตโนมัติ')
  show('pause',state!=='expired')
  $('pause').textContent=state==='paused'?t('Resume','ติดตามต่อ'):t('Pause updates','พักการติดตาม')
  renderSummary()
  if(state==='active')renderPractice()
}
function expire(){
  if(pass?.expires&&pass.expires<=serverTime()){
    pass={state:'expired',team:pass.team,expires:pass.expires}
    render()
  }
}
async function update(action){
  if(busy)return
  busy=true
  for(const id of ['start','retry','pause'])$(id).disabled=true
  renderChoice()
  try{
    const user=session()
    if(!user){
      account=''
      pass={state:'anonymous'}
      error=false
      return
    }
    account=user.email
    const get=async method=>{
      const jwt=await user.jwt()
      const res=await fetch('/api/follow',{method,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+jwt,...(method==='POST'?{'X-Arena-Action':action,'X-Arena-Team':choice}:{})}})
      if(res.status===401){
        resetLogin()
        return {state:'anonymous'}
      }
      if(method==='POST'&&res.status===409)return get('GET')
      if(!res.ok)throw Error()
      return res.json()
    }
    const result=await get(action?'POST':'GET')
    if(result.state==='anonymous')account=''
    else if(!['new','used','active','paused','expired'].includes(result.state))throw Error()
    if(['active','paused','expired'].includes(result.state)){
      if(!Object.hasOwn(teams,result.team)||!Number.isFinite(result.expires)||!Number.isFinite(result.now))throw Error()
      clockOffset=result.now-Date.now()
    }
    const latest=result.summary?.rounds?.[0]?.to
    if(result.state!=='active'||action){lastSeen=0;notify=false;step=0}
    if(latest&&latest>lastSeen){
      notify=!!lastSeen||(!action&&!!pass?.summary?.stamp&&latest>pass.summary.stamp)
      lastSeen=latest
    }
    pass=result
    error=false
    clearTimeout(expiryTimer)
    if(pass.expires>serverTime())expiryTimer=setTimeout(expire,Math.min(pass.expires-serverTime()+50,day))
  }catch{
    pass=null
    error=true
    try{if(!session()){account='';pass={state:'anonymous'};resetLogin()}}catch{}
  }
  finally{
    busy=false
    for(const id of ['start','retry','pause'])$(id).disabled=false
    expire()
    render()
    if(action==='start'&&pass?.team&&!error)$('myTeam').focus()
  }
}
$('start').onclick=()=>update('start')
$('pause').onclick=()=>update(pass.state==='active'?'pause':'resume')
$('retry').onclick=()=>update()
$('next').onclick=()=>{expire();if(pass.state==='active'){step=(step+1)%4;renderPractice()}}
$('rounds').addEventListener('click',()=>{if(notify){notify=false;$('notice').textContent=''}})
startLanguage(render)
initAuth(()=>update())
window.addEventListener('storage',event=>{
  if((event.key==='gotrue.user'||!event.key)&&!location.hash)location.reload()
})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&pass?.state!=='anonymous'){expire();update()}})
setInterval(()=>{expire();if(!document.hidden&&pass?.state==='active')update()},60000)
