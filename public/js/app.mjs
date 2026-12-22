import {t,startLanguage,registerTranslations} from './language.mjs?v=2.0.0'
import {teams,cash,current,youtube,normalizeSource} from './core.mjs?v=2.0.0'
import {i18nDict} from './i18n-dict.mjs?v=2.0.0'

registerTranslations(i18nDict)

const callback=new URLSearchParams(location.hash.slice(1))
if(['confirmation_token','recovery_token','access_token','error','error_description'].some(key=>callback.has(key))){
  location.replace('/follow'+location.hash)
}
const $=s=>document.querySelector(s)
const sourceKey='arena.source'
function readSource(){
  const raw=new URLSearchParams(location.search).get('utm_source')
  if(raw!==null){
    const norm=normalizeSource(raw)
    try{sessionStorage.setItem(sourceKey,norm)}catch{}
    return norm
  }
  try{
    const stored=sessionStorage.getItem(sourceKey)
    if(stored)return normalizeSource(stored)
  }catch{}
  return 'direct'
}
let activeSource=readSource()
function syncSourceInputs(){
  activeSource=readSource()
  for(const input of document.querySelectorAll('input[name="source"]'))input.value=activeSource
}
syncSourceInputs()

const mark=name=>'<img alt="" width="32" height="32" src="/assets/team-'+name+'.png">'
$('#hosts').innerHTML=Object.keys(teams).map(n=>`<span class="identity" style="--c:${teams[n].color}">${mark(n)}<span><strong>${teams[n].host}</strong><small>${n}</small></span></span>`).join('')
let scores,fetching=false
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const optStr=v=>v===undefined||(typeof v==='string'&&v.trim().length>0)
const optInt=v=>v===undefined||(Number.isInteger(v)&&v>=0)
const valid=r=>r&&typeof r==='object'&&Object.hasOwn(teams,r.id)&&[r.net,r.gross,r.cost].every(Number.isFinite)&&r.net>0&&r.cost>=0&&Math.round((r.gross-r.cost)*100)/100===r.net&&optStr(r.model)&&optStr(r.budgetMode)&&(r.apiToday===undefined||(Number.isFinite(r.apiToday)&&r.apiToday>=0))&&(r.apiCap===undefined||(Number.isFinite(r.apiCap)&&r.apiCap>0))&&optInt(r.wins)&&optInt(r.losses)&&optInt(r.entries)&&optInt(r.cycles)&&(r.profitFactor===undefined||(Number.isFinite(r.profitFactor)&&r.profitFactor>=0))&&(r.bestTrade===undefined||Number.isFinite(r.bestTrade))&&optInt(r.openPositions)
function render(){
  const fresh=current(scores?.stamp)
  $('#health').classList.toggle('on',fresh)
  $('#health').textContent=fresh?(()=>{const d=new Date(scores.stamp),utc=d.toISOString().slice(11,19)+' UTC';try{return new Intl.DateTimeFormat(t('en-US','th-TH'),{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZoneName:'short'}).format(d)+` (${utc}) · `+t('DEMO','ทดลอง')}catch{return utc+t(' · DEMO',' · ทดลอง')}})():t('Feed paused','รอข้อมูลใหม่')
  const modeLabel=m=>m==='NORMAL_24H_PACE'?t('24h normal pace','รอบปกติ 24 ชม.'):m.replace(/_/g,' ').toLowerCase()
  const costBar=r=>{
    const costPct=r.gross>0?Math.min(100,Math.max(0,(r.cost/r.gross)*100)):0
    const netPct=Math.max(0,100-costPct)
    const costFill=r.cost>0&&r.gross>0?Math.min(100,Math.max(costPct,1.8)):0
    const netFill=100-costFill
    const costTxt=r.cost>0&&costPct<0.1?'<0.1%':costPct.toFixed(1)+'%'
    return `<div class="costbar">
      <div class="costbarHead"><span>${t('Trading P&amp;L vs API cost','กำไรเทรดเทียบค่า API')}</span><span>${cash(r.gross,false)} ${t('gross','ขั้นต้น')} · ${netPct.toFixed(1)}% ${t('kept','คงเหลือ')}</span></div>
      <div class="costbarTrack" role="img" aria-label="${esc(t(`Net kept ${netPct.toFixed(1)}%, API cost ${costTxt}`,`สุทธิคงเหลือ ${netPct.toFixed(1)}%, ค่า API ${costTxt}`))}">
        <span class="costbarFill costbarNet" style="width:${netFill.toFixed(2)}%"></span>${costFill>0?`<span class="costbarFill costbarCost" style="width:${costFill.toFixed(2)}%"></span>`:''}
      </div>
      <div class="costbarLegend"><span class="legendNet"><i aria-hidden="true"></i>${t('Net kept','สุทธิคงเหลือ')} ${cash(r.net,false)} (${netPct.toFixed(1)}%)</span><span class="legendCost"><i aria-hidden="true"></i>${t('API cost','ค่า API')} ${cash(r.cost,false,4)} (${costTxt})</span></div>
    </div>`
  }
  const telemetryStrip=r=>{
    const chips=[]
    if(r.wins!==undefined&&r.losses!==undefined)chips.push(`<span class="telemetryChip"><span>${t('W / L','ชนะ / แพ้')}</span><b>${r.wins} / ${r.losses}</b></span>`)
    else if(r.wins!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Wins','ชนะ')}</span><b>${r.wins}</b></span>`)
    else if(r.losses!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Losses','แพ้')}</span><b>${r.losses}</b></span>`)
    if(r.entries!==undefined&&r.cycles!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Entries / cycles','เข้าเทรด / รอบ')}</span><b>${r.entries} / ${r.cycles}</b></span>`)
    else if(r.entries!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Entries','เข้าเทรด')}</span><b>${r.entries}</b></span>`)
    else if(r.cycles!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Cycles','รอบ')}</span><b>${r.cycles}</b></span>`)
    if(r.profitFactor!==undefined)chips.push(`<span class="telemetryChip"><span>${t('PF','PF')}</span><b>${r.profitFactor.toFixed(2)}</b></span>`)
    if(r.bestTrade!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Best trade','ไม้ดีสุด')}</span><b>${cash(r.bestTrade)}</b></span>`)
    if(r.openPositions!==undefined)chips.push(`<span class="telemetryChip"><span>${t('Open','เปิดอยู่')}</span><b>${r.openPositions}</b></span>`)
    if(r.apiToday!==undefined&&r.apiCap!==undefined)chips.push(`<span class="telemetryChip"><span>${t('API today / cap','API วันนี้ / เพดาน')}</span><b>${cash(r.apiToday,false,2)} / ${cash(r.apiCap,false,Number.isInteger(r.apiCap)?0:2)}</b></span>`)
    else if(r.apiToday!==undefined)chips.push(`<span class="telemetryChip"><span>${t('API today','API วันนี้')}</span><b>${cash(r.apiToday,false,2)}</b></span>`)
    else if(r.apiCap!==undefined)chips.push(`<span class="telemetryChip"><span>${t('API cap','เพดาน API')}</span><b>${cash(r.apiCap,false,Number.isInteger(r.apiCap)?0:2)}</b></span>`)
    if(r.budgetMode)chips.push(`<span class="telemetryChip telemetryMode"><span>${t('Pace','จังหวะงบ')}</span><b>${esc(modeLabel(r.budgetMode))}</b></span>`)
    return chips.length?`<div class="telemetry">${chips.join('')}</div>`:''
  }
  $('#teams').innerHTML=!fresh?'<div class="panel muted">'+t('Waiting for fresh competition data. No results displayed.','กำลังรอข้อมูลล่าสุดจากสนามแข่งขัน')+'</div>':!scores.rows.length?`<article class="panel neutralCard"><div class="neutralBody"><div class="neutralBadge" aria-hidden="true">0 / 4</div><div><h3>${t('0 of 4 teams are currently positive after API costs','0 จาก 4 ทีมมีกำไรสุทธิหลังหักค่า API ในขณะนี้')}</h3><p>${t('The spotlight only features teams above break-even after cumulative API costs, so no team cards are displayed right now.','หน้านี้แสดงเฉพาะทีมที่มียอดสุทธิเป็นบวกหลังหักค่า API สะสม จึงยังไม่แสดงการ์ดทีมเด่นในขณะนี้')}</p><p class="neutralNote">${t('Virtual funds · Simulation results do not predict returns.','ใช้เงินจำลอง · ผลจากบัญชีจำลองไม่รับประกันผลตอบแทนในอนาคต')}</p></div></div><button type="button" class="btn gold watch">${t('Watch all four teams on YouTube','ดูครบทั้ง 4 ทีมบน YouTube')}</button></article>`:scores.rows.map(r=>
    `<article class="panel resultcard" style="--c:${teams[r.id].color}">
      <div class="team">${mark(r.id)}<div><h3>${r.id}</h3><small>${t('Team','ทีม')} ${teams[r.id].host}</small>${r.model?`<span class="modelTag">${esc(r.model)}</span>`:''}</div></div>
      <div><small>${t('Trading P&amp;L','กำไรขาดทุน')}</small><strong>${cash(r.gross)}</strong></div>
      <div><small>${t('API cost','ค่า API')}</small><strong>${cash(r.cost,false,4)}</strong></div>
      <div class="total"><small>${t('Net after API','สุทธิหลังหักค่า API')}</small><strong>${cash(r.net)}</strong></div>${costBar(r)}${telemetryStrip(r)}</article>`).join('')
  const teamWatch=$('#teams .watch');if(teamWatch)teamWatch.onclick=()=>$('.topWatch')?.click()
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
let state='loading',configured=false,erasable=false,verification='',busy=false,manual=false,handoffSent=false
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
  const guidance=$('#handoffGuidance')
  if(guidance){
    guidance.hidden=!handoffSent||state==='approved'
    $('#handoffNote').textContent=t(
      'Exness opened in a new tab. After completing registration, return here and tap "Enter account number" to enter your MT5 login ID.',
      'หน้าสมัคร Exness เปิดในแท็บใหม่แล้ว หลังสมัครเสร็จให้กลับมาหน้านี้และกด "กรอกเลขบัญชี" เพื่อระบุเลขล็อกอิน MT5 ของคุณ'
    )
    const fallbackBtn=guidance.querySelector('button[type="submit"]')
    if(fallbackBtn)fallbackBtn.textContent=t("Didn't open? Open Exness in this tab",'หน้าต่างไม่เปิด? เปิด Exness ในแท็บนี้')
  }
  const acctInput=$('input[name="account"]')
  if(acctInput)acctInput.placeholder=t('e.g. 123456789','เช่น 123456789')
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
if($('#mobileRegister'))$('#mobileRegister').onclick=()=>$('#partnerOpen').click()
$('#retry').onclick=async()=>{$('#retry').disabled=true;await check();$('#retry').disabled=false}
$('#partnerOpen').onclick=()=>{syncSourceInputs();$('#eligibility').checked=false;$('#register').disabled=true;$('#access').showModal()}
$('#handoff').onsubmit=()=>{syncSourceInputs();handoffSent=true;$('#access').close();$('#demo').scrollIntoView();renderAccess();setTimeout(check,1400)}
if($('#handoffFallback'))$('#handoffFallback').onsubmit=()=>{syncSourceInputs();handoffSent=true}
$('#returningShortcut').onclick=()=>$('#apply').click()
$('#recoveryAction').onclick=()=>{$('#request').close();$('#register-exness').scrollIntoView({behavior:'smooth',block:'center'});$('#partnerOpen').focus({preventScroll:true})}
$('#apply').onclick=()=>{syncSourceInputs();manual=false;verification='';renderAccess();$('#request').showModal();check()}
$('#request').addEventListener('close',()=>{$('#accountForm').reset();$('#requestForm').reset();syncSourceInputs()})
$('#manual').onclick=()=>{manual=!manual;verification='';renderAccess()}
$('#accountForm').onsubmit=async e=>{
  e.preventDefault()
  if(busy)return
  syncSourceInputs()
  busy=true;verification='checking';renderAccess()
  try{
    const form=e.target
    const fields=new URLSearchParams(new FormData(form))
    fields.set('source',activeSource)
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
  syncSourceInputs()
  const form=e.target
  $('#send').disabled=true
  try{
    const fields=new URLSearchParams(new FormData(form))
    fields.set('source',activeSource)
    const r=await fetch('/api/request',{method:'POST',body:fields})
    if(!r.ok)throw Error()
    form.reset();verification='';await check()
  }catch{verification='failed';renderAccess()}
  finally{$('#send').disabled=false}
}
if($('#download'))$('#download').onsubmit=()=>syncSourceInputs()
if($('#directKit'))$('#directKit').onsubmit=()=>syncSourceInputs()
$('#erase').onclick=async()=>{
  if(!confirm(t('Delete this request and revoke any download access in this browser?','ลบคำขอและยกเลิกสิทธิ์ดาวน์โหลดในเบราว์เซอร์นี้หรือไม่')))return
  try{
    const r=await fetch('/api/erase',{method:'POST'})
    if(!r.ok)throw Error()
    verification='';await check()
  }catch{verification='deletedError';renderAccess()}
}
startLanguage(()=>{
  const lang=document.documentElement.lang
  $('#memberLogin').href='/follow?mode=login&lang='+lang
  $('#openTrial').href='/follow?lang='+lang
  syncSourceInputs()
  if(scores)render()
  renderAccess()
})
check().then(()=>{if(location.hash==='#register-exness'&&!$('#access').open)$('#partnerOpen').click()})
