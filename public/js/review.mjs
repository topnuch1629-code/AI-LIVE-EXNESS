import {startLanguage,t} from './language.mjs?v=1.3.0'
const $=s=>document.querySelector(s)
let key='',snapshot=null
function lock(){
  $('#destination').hidden=true;$('#configuredURL').textContent=''
  key='';snapshot=null;$('#owner').value='';$('#owner').required=true;$('#owner').parentElement.hidden=false
  $('#info').textContent=t('Locked','ล็อกแล้ว');$('#queue').replaceChildren();$('#logout').hidden=true
  $('#bulk').hidden=true;$('#rosterForm').reset()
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
function render(){
  if(!snapshot)return
  const {items,destination,online,listed}=snapshot
  $('#configuredURL').textContent=destination||t('No partner destination configured','ยังไม่ได้ตั้งลิงก์แนะนำ')
  $('#destination').hidden=false;$('#bulk').hidden=false
  $('#mode').textContent=(online?t('API configured','ตั้งค่า API แล้ว'):t('API setup pending','ยังไม่ได้เชื่อม API'))+' · '+t('Backup accounts ','จำนวนบัญชีสำรอง ')+listed
  $('#owner').required=false;$('#owner').parentElement.hidden=true;$('#logout').hidden=false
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
    const data=await post({action:'list'})
    if(!key||key!==session)return
    snapshot=data;render()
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
