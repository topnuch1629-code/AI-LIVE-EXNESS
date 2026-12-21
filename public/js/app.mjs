import {t,startLanguage} from './language.mjs?v=1.3.0'
import {teams,cash,current,youtube} from './core.mjs?v=1.3.0'
const $=s=>document.querySelector(s)
const mark=name=>'<img alt="" width="32" height="32" src="/assets/team-'+name+'.png">'
$('#hosts').innerHTML=Object.keys(teams).map(n=>`<span class="identity" style="--c:${teams[n].color}">${mark(n)}<span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`).join('')
let scores,fetching=false
const valid=r=>Object.hasOwn(teams,r.id)&&[r.net,r.gross,r.cost].every(Number.isFinite)&&r.net>0&&r.cost>=0&&Math.round((r.gross-r.cost)*100)/100===r.net
function render(){
  const fresh=current(scores?.stamp)
  $('#health').classList.toggle('on',fresh)
  $('#health').textContent=fresh?new Date(scores.stamp).toISOString().slice(11,19)+t(' UTC · DEMO',' UTC · ทดลอง'):t('Feed paused','รอข้อมูลใหม่')
  $('#teams').innerHTML=!fresh?'<div class="panel muted">'+t('Waiting for fresh competition data. No results displayed.','กำลังรอข้อมูลล่าสุดจากสนามแข่งขัน')+'</div>':!scores.rows.length?'<div class="panel muted">'+t('No team in the spotlight right now. Watch the full competition on YouTube.','ตอนนี้ยังไม่มีทีมเด่น ติดตามการแข่งขันทุกทีมได้ที่ YouTube')+'</div>':scores.rows.map(r=>
    `<article class="panel resultcard" style="--c:${teams[r.id].color}">
      <div class="team">${mark(r.id)}<div><h3>${r.id}</h3><small>${t('Team','ทีม')} ${teams[r.id].host}</small></div></div>
      <div><small>${t('Trading P&amp;L','กำไรขาดทุน')}</small><strong>${cash(r.gross)}</strong></div>
      <div><small>${t('API cost','ค่า API')}</small><strong>${cash(r.cost,false,4)}</strong></div>
      <div class="total"><small>${t('Net after API','สุทธิหลังหักค่า API')}</small><strong>${cash(r.net)}</strong></div></article>`).join('')
  $('#basis').textContent=(fresh?t(scores.rows.length+' of 4 teams featured · ','แสดง '+scores.rows.length+' จาก 4 ทีม · '):'')+t('Virtual funds · Includes open trades · Past results do not predict returns.','ใช้เงินจำลอง · รวมออร์เดอร์ที่ยังเปิดอยู่ · ผลในอดีตไม่รับประกันผลตอบแทนในอนาคต')
}
async function refresh(){
  if(document.hidden||fetching)return
  fetching=true
  try{
    const r=await fetch('/api/scores',{signal:AbortSignal.timeout(8000)})
    if(!r.ok)throw Error()
    const d=await r.json()
    if(d.total!==4||d.rows.length>4||!d.rows.every(valid))throw Error()
    scores=d
  }catch{scores=null}finally{render();fetching=false}
}
refresh();setInterval(refresh,60000)
setInterval(()=>{if(scores&&!current(scores.stamp)){scores=null;render()}},3000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();refresh();check()}})
document.querySelectorAll('[data-close]').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close())
document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d&&e.clientX!==0){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}}))
document.querySelectorAll('.watch').forEach(btn=>btn.onclick=()=>{
  const frame=document.createElement('iframe')
  frame.src=youtube.embedUrl
  frame.title='AI Arena Trades on YouTube';frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';frame.allowFullscreen=true
  $('#externalVideo').href=youtube.watchUrl
  $('#player').replaceChildren(frame);$('#video').showModal()
})
$('#video').addEventListener('close',()=>$('#player').replaceChildren())
$('#eligibility').onchange=()=>{$('#register').disabled=!$('#eligibility').checked}
const label=(s,t)=>$(s).firstChild.textContent=t+' '
let state='loading',configured=false,erasable=false,verification='',busy=false,manual=false
function renderAccess(){
  const messages={
    loading:t('Loading…','กำลังโหลด…'),
    none:t('Already registered through our link? Enter your trading account number.','สมัครผ่านลิงก์ของเราแล้วใช่ไหม กรอกเลขบัญชีเทรดของคุณได้เลย'),
    started:t('Enter the trading account number linked to your registration.','กรอกเลขบัญชีเทรดที่สมัครผ่านลิงก์ของเรา'),
    pending:t('Manual review pending. You can also retry the automatic check.','กำลังรอผู้ดูแลตรวจสอบ คุณลองตรวจอัตโนมัติอีกครั้งได้'),
    approved:t('Verified. Your Gemini starter kit is ready.','ตรวจสอบสำเร็จ ดาวน์โหลดชุดเริ่มต้น Gemini ได้แล้ว'),
    declined:t('The earlier request was not verified. You can retry the account check.','คำขอก่อนหน้ายังตรวจสอบไม่ได้ ลองตรวจเลขบัญชีอีกครั้งได้'),
    offline:t('Unable to check access right now. Please try again shortly.','ขณะนี้ตรวจสอบสิทธิ์ไม่ได้ โปรดลองใหม่อีกครั้ง'),
    checking:t('Checking the partner report…','กำลังตรวจรายงานพาร์ทเนอร์…'),
    unmatched:t('No match yet. Check your number or wait for the partner report to update.','ยังไม่พบข้อมูลตรงกัน โปรดตรวจเลขบัญชีหรือรอรายงานพาร์ทเนอร์อัปเดต'),
    limited:t('Too many checks. Try again in 15 minutes.','ตรวจหลายครั้งเกินไป โปรดลองอีกครั้งใน 15 นาที'),
    failed:t('Check the date, last six digits and browser session.','ตรวจวันที่สมัคร เลขท้าย 6 หลัก และเบราว์เซอร์ที่ใช้สมัคร'),
    deletedError:t('Could not delete. Please retry.','ลบข้อมูลไม่สำเร็จ โปรดลองอีกครั้ง'),
    cookies:t('Allow first-party cookies in this browser and retry.','โปรดเปิดใช้งานคุกกี้ของเว็บไซต์นี้แล้วลองอีกครั้ง')
  }
  const approved=state==='approved'
  $('#allowed').hidden=!configured;$('#accessError').hidden=configured
  $('#reason').textContent=state==='loading'?messages.loading:messages.offline
  $('#accessTitle').textContent=configured?t('Continue to Exness','ไปยัง Exness'):t('Exness registration','สมัครบัญชี Exness')
  $('#status').textContent=['pending','approved','declined'].includes(state)?messages[state]:''
  label('#apply',approved?t('My access','สิทธิ์ของฉัน'):t('Enter account number','กรอกเลขบัญชี'))
  $('#getKit').disabled=!approved
  $('#getKit').textContent=approved?t('Download Gemini kit ↓','ดาวน์โหลดชุด Gemini ↓'):t('Verify to download','ตรวจสอบก่อนดาวน์โหลด')
  $('#getKit').classList.toggle('gold',approved)
  $('#feedback').textContent=messages[state]||messages.offline
  $('#accountForm').hidden=approved||manual||state==='loading'
  $('#verify').disabled=busy
  $('#verification').textContent=messages[verification]||''
  $('#directKit').hidden=!approved
  $('#manual').hidden=state!=='started'||busy
  $('#manual').textContent=manual?t('Back to account verification','กลับไปตรวจเลขบัญชี'):t('Request manual review','ให้ผู้ดูแลตรวจสอบ')
  $('#requestForm').hidden=!manual||state!=='started'
  $('#erase').hidden=!erasable||busy
}
let lookup=0
async function check(){
  const task=++lookup
  try{
    const r=await fetch('/api/access',{cache:'no-store',signal:AbortSignal.timeout(8000)})
    if(!r.ok)throw Error()
    const d=await r.json()
    if(task!==lookup)return
    configured=d.configured===true;state=d.state;erasable=d.erasable
  }catch{if(task!==lookup)return;state='offline';configured=false;erasable=false}
  if(state!=='started')manual=false
  if(state==='approved')verification=''
  renderAccess()
}
$('#startDemo').onclick=e=>{e.preventDefault();$('#partnerOpen').click()}
$('#retry').onclick=async()=>{$('#retry').disabled=true;await check();$('#retry').disabled=false}
$('#partnerOpen').onclick=()=>{$('#eligibility').checked=false;$('#register').disabled=true;$('#access').showModal()}
$('#handoff').onsubmit=()=>{$('#access').close();$('#demo').scrollIntoView();setTimeout(check,1400)}
$('#apply').onclick=()=>{manual=false;verification='';renderAccess();$('#request').showModal();check()}
$('#request').addEventListener('close',()=>{$('#accountForm').reset();$('#requestForm').reset()})
$('#manual').onclick=()=>{manual=!manual;verification='';renderAccess()}
$('#accountForm').onsubmit=async e=>{
  e.preventDefault()
  if(busy)return
  busy=true;verification='checking';renderAccess()
  try{
    const form=e.target
    const fields=new URLSearchParams(new FormData(form))
    form.reset()
    const r=await fetch('/api/verify-account',{method:'POST',body:fields,signal:AbortSignal.timeout(12500),redirect:'error'})
    const d=await r.json()
    if(r.ok&&d.state==='approved'){
      await check()
      verification=state==='approved'?'':'cookies'
    }else verification=['limited','unmatched'].includes(d.state)?d.state:'offline'
  }catch{verification='offline'}
  finally{busy=false;renderAccess()}
}
$('#requestForm').onsubmit=async e=>{
  e.preventDefault()
  const form=e.target
  $('#send').disabled=true
  try{
    const r=await fetch('/api/request',{method:'POST',body:new URLSearchParams(new FormData(form))})
    if(!r.ok)throw Error()
    form.reset();verification='';await check()
  }catch{verification='failed';renderAccess()}
  finally{$('#send').disabled=false}
}
$('#erase').onclick=async()=>{
  if(!confirm(t('Delete this request and revoke any download access in this browser?','ลบคำขอและยกเลิกสิทธิ์ดาวน์โหลดในเบราว์เซอร์นี้หรือไม่')))return
  try{
    const r=await fetch('/api/erase',{method:'POST'})
    if(!r.ok)throw Error()
    verification='';await check()
  }catch{verification='deletedError';renderAccess()}
}
startLanguage(()=>{if(scores)render();renderAccess()})
check().then(()=>{if(location.hash==='#register-exness'&&!$('#access').open)$('#partnerOpen').click()})
