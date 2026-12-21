import {t,startLanguage} from './language.mjs?v=1.3.0'
import {teams,cash,current,youtube} from './core.mjs?v=1.3.0'
const $=s=>document.querySelector(s)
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
  $('#health').textContent=fresh?new Date(scores.stamp).toISOString().slice(11,19)+t(' UTC · DEMO',' UTC · ทดลอง'):t('Feed paused','รอข้อมูลใหม่')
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
