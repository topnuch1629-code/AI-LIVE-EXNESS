import {t,startLanguage} from './language.mjs'
import {teams,cash,current} from './core.mjs'
const $=s=>document.querySelector(s)
const mark=name=>'<img alt="" width="32" height="32" src="/assets/team-'+name+'.png">'
$('#hosts').innerHTML=Object.keys(teams).map(n=>`<span class="identity" style="--c:${teams[n].color}">${mark(n)}<span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`).join('')
let scores,fetching=false
const valid=r=>Object.hasOwn(teams,r.id)&&[r.net,r.gross,r.cost].every(Number.isFinite)&&r.net>0&&r.cost>=0&&Math.round((r.gross-r.cost)*100)/100===r.net
function render(){
  const fresh=current(scores?.stamp)
  $('#health').classList.toggle('on',fresh)
  $('#health').textContent=fresh?(()=>{const d=new Date(scores.stamp),utc=d.toISOString().slice(11,19)+' UTC';try{return new Intl.DateTimeFormat(t('en-US','th-TH'),{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZoneName:'short'}).format(d)+` (${utc}) · `+t('DEMO','ทดลอง')}catch{return utc+t(' · DEMO',' · ทดลอง')}})():t('Feed paused','รอข้อมูลใหม่')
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
  frame.src='https://www.youtube-nocookie.com/embed/4cNRzbFPfe4?autoplay=1&playsinline=1&rel=0'
  frame.title='AI Arena Trades on YouTube';frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';frame.allowFullscreen=true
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
    offline:t('Verification service or Exness partner report is temporarily unavailable. Your account was not rejected — please try again shortly.','ระบบตรวจสอบหรือรายงานพาร์ทเนอร์ Exness ขัดข้องชั่วคราว บัญชีของคุณไม่ได้ถูกปฏิเสธ โปรดลองใหม่อีกครั้งในภายหลัง'),
    checking:t('Checking the partner report…','กำลังตรวจรายงานพาร์ทเนอร์…'),
    unmatched:t('Not matched yet. Check that you entered your MT5 login number (not password or server). Newly opened Exness accounts can take time to appear in the partner report — retry shortly, or request manual review if you registered in this browser.','ยังไม่พบข้อมูลตรงกัน โปรดตรวจว่ากรอกเลขล็อกอิน MT5 (ไม่ใช่รหัสผ่านหรือเซิร์ฟเวอร์) บัญชี Exness ที่เพิ่งเปิดอาจใช้เวลาอัปเดตเข้าสู่รายงานพาร์ทเนอร์ โปรดลองใหม่ภายหลัง หรือขอให้ผู้ดูแลตรวจหากสมัครผ่านเบราว์เซอร์นี้'),
    limited:t('Too many checks (6 attempts per 15 minutes per network address). Shared Wi-Fi or Thai mobile CGNAT networks can share an IP across users — wait 15 minutes or switch between Wi-Fi and mobile data and retry.','ตรวจเกินโควตาแล้ว (จำกัด 6 ครั้งต่อ 15 นาทีต่อที่อยู่เครือข่าย) ในไทยเครือข่ายมือถือ CGNAT หรือ Wi-Fi สาธารณะอาจใช้ IP ร่วมกับผู้อื่น โปรดรอ 15 นาที หรือสลับระหว่าง Wi-Fi กับเน็ตมือถือแล้วลองใหม่'),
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
  $('#verification').dataset.state=verification
  $('#directKit').hidden=!approved
  $('#manual').hidden=state!=='started'||busy
  $('#manual').textContent=manual?t('Back to account verification','กลับไปตรวจเลขบัญชี'):t('Request manual review','ให้ผู้ดูแลตรวจสอบ')
  $('#requestForm').hidden=!manual||state!=='started'
  const showRecovery=!approved&&state!=='loading'&&state!=='started'
  $('#recoveryNote').hidden=!showRecovery
  $('#recoveryText').textContent=showRecovery?t('Automatic MT5 account verification above works in any browser — even if you registered in the YouTube in-app browser, switched browsers, or cleared cookies. Manual review (date + last 6 digits) requires the original browser session from Step 01 because it uses the registration cookie.','การตรวจเลขบัญชี MT5 อัตโนมัติด้านบนใช้ได้ในทุกเบราว์เซอร์ แม้สมัครผ่านเบราว์เซอร์ในแอป YouTube สลับเบราว์เซอร์ หรือล้างคุกกี้แล้ว ส่วนการขอให้ผู้ดูแลตรวจ (วันที่สมัคร + เลขท้าย 6 หลัก) ใช้ได้เฉพาะเบราว์เซอร์เดิมจากขั้นตอน 01 เพราะต้องใช้คุกกี้จากรอบสมัคร'):''
  $('#recoveryAction').hidden=!['none','declined'].includes(state)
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
$('#returningShortcut').onclick=()=>$('#apply').click()
$('#recoveryAction').onclick=()=>{$('#request').close();$('#register-exness').scrollIntoView({behavior:'smooth',block:'center'});$('#partnerOpen').focus({preventScroll:true})}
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
    const r=await fetch('/api/verify-account',{method:'POST',body:fields,signal:AbortSignal.timeout(12500),redirect:'error'})
    const d=await r.json().catch(()=>({}))
    if(r.ok&&d.state==='approved'){
      await check()
      if(state==='approved'){
        form.reset()
        verification=''
      }else verification='cookies'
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
