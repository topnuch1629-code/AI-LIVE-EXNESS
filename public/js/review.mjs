import {startLanguage,t} from './language.mjs?v=2.0.1'
import {attributionSources} from './core.mjs?v=2.0.1'
const $=s=>document.querySelector(s)
let key='',snapshot=null,metricsSnapshot=null
function lock(){
  $('#destination').hidden=true;$('#configuredURL').textContent=''
  key='';snapshot=null;metricsSnapshot=null;$('#owner').value='';$('#owner').required=true;$('#owner').parentElement.hidden=false
  $('#info').textContent=t('Locked','ล็อกแล้ว');$('#queue').replaceChildren();$('#logout').hidden=true
  $('#bulk').hidden=true;$('#rosterForm').reset()
  $('#metricsPanel').hidden=true;$('#metricsPanel').replaceChildren()
}
window.addEventListener('pagehide',lock)
$('#logout').onclick=lock
async function post(data){
  const r=await fetch('/api/review',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(data),cache:'no-store'})
  if(!r.ok)throw Error()
  return r.json()
}
function node(type,text,style=''){
  const n=document.createElement(type);n.textContent=text;n.className=style;return n
}
function formatTime(ms){
  const d=new Date(ms),utc=d.toISOString().slice(0,16).replace('T',' ')+' UTC'
  try{return new Intl.DateTimeFormat(t('en-US','th-TH'),{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZoneName:'short'}).format(d)+' ('+utc+')'}
  catch{return utc}
}
function metricCard(label,value){
  const card=node('div','','metricCard')
  card.append(node('small',label),node('strong',String(value)))
  return card
}
function pct(num,den){
  return den>0?((100*num)/den).toFixed(1)+'%':'—'
}
function renderMetrics(){
  const panel=$('#metricsPanel')
  if(!snapshot){
    panel.hidden=true
    panel.replaceChildren()
    return
  }
  panel.hidden=false
  panel.replaceChildren()
  const head=node('div','','metricsHead')
  head.append(
    node('h3',t('90-day funnel & attribution','สถิติ 90 วันและที่มาผู้สมัคร')),
    node('span',t('Aggregate counts only · zero PII','นับยอดรวมเท่านั้น · ไม่เก็บข้อมูลส่วนบุคคล'),'note')
  )
  panel.append(head)
  if(!metricsSnapshot||metricsSnapshot.available!==true){
    panel.append(node('p',t('Metrics storage is currently unavailable in this environment.','ยังใช้งานตัวนับสถิติในระบบนี้ไม่ได้ในขณะนี้'),'note'))
    return
  }
  const days=[...(metricsSnapshot.days||[])].sort((a,b)=>b.date.localeCompare(a.date))
  const totals={register:0,verify_match:0,verify_unmatched:0,verify_limited:0,verify_offline:0,request:0,kit:0}
  for(const d of days){
    for(const k of Object.keys(totals))totals[k]+=Number.isInteger(d[k])&&d[k]>=0?d[k]:0
  }
  const cards=node('div','','metricsCards')
  cards.append(
    metricCard(t('Registrations','กดสมัคร Exness'),totals.register),
    metricCard(t('Auto-verified','ตรวจผ่านอัตโนมัติ'),totals.verify_match),
    metricCard(t('Unmatched','ยังไม่พบในรายงาน'),totals.verify_unmatched),
    metricCard(t('Rate-limited','ติดจำกัดชั่วคราว'),totals.verify_limited),
    metricCard(t('Offline','API ขัดข้อง'),totals.verify_offline),
    metricCard(t('Manual requests','ขอตรวจด้วยตนเอง'),totals.request),
    metricCard(t('Kit downloads','ดาวน์โหลดชุด Gemini'),totals.kit)
  )
  panel.append(cards)
  panel.append(node('div',t('Conversion rates','อัตราเปลี่ยนเป็นดาวน์โหลด'),'metricsSubhead'))
  const rates=node('div','','metricsRates')
  rates.append(
    metricCard(t('Match rate (verified / reg)','อัตราตรวจผ่าน (ผ่าน / สมัคร)'),pct(totals.verify_match,totals.register)),
    metricCard(t('Download completion (kit / verified)','อัตราดาวน์โหลด (โหลด / ผ่าน)'),pct(totals.kit,totals.verify_match)),
    metricCard(t('End-to-end rate (kit / reg)','อัตราสำเร็จรวม (โหลด / สมัคร)'),pct(totals.kit,totals.register))
  )
  panel.append(rates)
  panel.append(node('div',t('90-day source attribution (registrations)','ที่มาผู้สมัคร 90 วัน (นับเฉพาะการกดสมัคร)'),'metricsSubhead'))
  const sourceLabels={
    'yt-live':t('YouTube Live (yt-live)','ไลฟ์ YouTube (yt-live)'),
    'yt-desc':t('YouTube Desc (yt-desc)','ใต้คลิป YouTube (yt-desc)'),
    google:t('Google Search (google)','ค้นหา Google (google)'),
    guide:t('Setup Guide (guide)','หน้าคู่มือ (guide)'),
    replay:t('Arena Replay (replay)','หน้า Replay (replay)'),
    direct:t('Direct / None (direct)','เข้าตรง / ไม่ระบุ (direct)'),
    other:t('Other (other)','อื่นๆ (other)')
  }
  const sources=node('div','','metricsSources')
  for(const s of attributionSources){
    const count=Number.isInteger(metricsSnapshot.sources?.[s])&&metricsSnapshot.sources[s]>=0?metricsSnapshot.sources[s]:0
    sources.append(metricCard(sourceLabels[s]||s,count))
  }
  panel.append(sources)
  panel.append(node('div',t('Daily breakdown','สรุปรายวัน'),'metricsSubhead'))
  if(!days.length){
    panel.append(node('p',t('No daily activity recorded yet.','ยังไม่มีสถิติรายวัน'),'note'))
    return
  }
  const wrap=node('div','','metricsTableWrap')
  const table=node('table','','metricsTable')
  const thead=document.createElement('thead')
  const headRow=document.createElement('tr')
  for(const label of [
    t('Date','วันที่'),
    t('Reg','สมัคร'),
    t('Match','ผ่าน'),
    t('Unmatched','ไม่พบ'),
    t('Limited','จำกัด'),
    t('Offline','ขัดข้อง'),
    t('Req','ขอตรวจ'),
    t('Kit','โหลด')
  ])headRow.append(node('th',label))
  thead.append(headRow)
  const tbody=document.createElement('tbody')
  for(const d of days){
    const tr=document.createElement('tr')
    tr.append(
      node('td',d.date),
      node('td',String(d.register)),
      node('td',String(d.verify_match)),
      node('td',String(d.verify_unmatched)),
      node('td',String(d.verify_limited)),
      node('td',String(d.verify_offline)),
      node('td',String(d.request)),
      node('td',String(d.kit))
    )
    tbody.append(tr)
  }
  table.append(thead,tbody)
  wrap.append(table)
  panel.append(wrap)
}
function render(){
  if(!snapshot)return
  const {items,destination,online,listed}=snapshot
  $('#configuredURL').textContent=destination||t('No partner destination configured','ยังไม่ได้ตั้งลิงก์แนะนำ')
  $('#destination').hidden=false;$('#bulk').hidden=false
  $('#mode').textContent=(online?t('API configured','ตั้งค่า API แล้ว'):t('API setup pending','ยังไม่ได้เชื่อม API'))+' · '+t('Backup accounts ','จำนวนบัญชีสำรอง ')+listed
  $('#owner').required=false;$('#owner').parentElement.hidden=true;$('#logout').hidden=false
  renderMetrics()
  $('#queue').replaceChildren();$('#info').textContent=t(items.length+' pending requests','รอตรวจ '+items.length+' คำขอ')
  for(const row of items){
    const card=node('article',''),check=node('input',''),label=node('label',t('I checked the partner report.','ฉันตรวจรายงานพาร์ทเนอร์แล้ว'))
    check.type='checkbox';label.prepend(check)
    card.append(node('small','#'+row.id.slice(-8)),node('h3','••• '+row.suffix),node('p',t('Registration date ','วันที่สมัคร ')+row.date+t(' · Requested ',' · ส่งคำขอ ')+formatTime(row.created)),label)
    const buttons=[]
    for(const action of ['approved','declined']){
      const b=node('button',action==='approved'?t('Approve','อนุมัติ'):t('Decline','ปฏิเสธ'),action==='approved'?'btn gold':'btn')
      b.disabled=true
      buttons.push(b)
      b.onclick=async()=>{
        if(!check.checked||!confirm(b.textContent+t(' request #','คำขอ #')+row.id.slice(-8)+t('? Matching fields will be erased.',' หรือไม่ ระบบจะลบข้อมูลที่ใช้ตรวจสอบ')))return
        card.querySelectorAll('button,input').forEach(n=>n.disabled=true)
        try{await post({id:row.id,action,checked:true});await load()}
        catch{$('#info').textContent=t('Reload to check the decision.','โปรดโหลดคำขออีกครั้งเพื่อตรวจผล')}
      }
      card.append(b)
    }
    check.addEventListener('change',()=>{for(const b of buttons)b.disabled=!check.checked})
    $('#queue').append(card)
  }
}
async function load(){
  const session=key
  try{
    const [data,metrics]=await Promise.all([
      post({action:'list'}),
      post({action:'metrics'}).catch(()=>({available:false,days:[]}))
    ])
    if(!key||key!==session)return
    snapshot=data;metricsSnapshot=metrics;render()
  }catch{lock();$('#info').textContent=t('Check your key and connection.','ตรวจรหัสผู้ดูแลและการเชื่อมต่อ')}
}
$('#unlock').onsubmit=e=>{e.preventDefault();key=$('#owner').value.trim()||key;$('#owner').value='';load()}
$('#rosterForm').onsubmit=async e=>{
  e.preventDefault()
  const accounts=$('#numbers').value.split(/\s+/).filter(Boolean)
  if(accounts.length>40||accounts.some(a=>!/^[1-9][0-9]{4,19}$/.test(a))){$('#mode').textContent=t('Check the list. Use digits only.','กรุณาตรวจรายการ ใช้ตัวเลขเท่านั้น');return}
  if(!confirm(t('Replace the backup list? New count ','แทนที่รายการสำรองด้วยจำนวนบัญชีใหม่ ')+accounts.length))return
  try{await post({action:'roster',checked:$('#match').checked,accounts});$('#rosterForm').reset();await load()}
  catch{$('#mode').textContent=t('Could not update the list.','บันทึกรายการไม่สำเร็จ')}
}
startLanguage(render)
