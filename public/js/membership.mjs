import GoTrue from './gotrue.mjs?v=1.0.2'
import {t} from './language.mjs?v=2.0.0'

const auth=new GoTrue()
const $=id=>document.getElementById(id)
const put=(id,en,th)=>{$(id).textContent=t(en,th)}
const params=new URLSearchParams(location.hash.slice(1))
let recovery=params.get('recovery_token'),confirmation=params.get('confirmation_token')
const oauth=['access_token','error','error_description'].some(key=>params.has(key))
const intent='arena.google'
const queryMode=new URLSearchParams(location.search).get('mode')
if(recovery||confirmation||oauth)history.replaceState(null,'',location.pathname+location.search)
let mode=recovery?'reset':(!recovery&&!confirmation&&!oauth&&queryMode==='login'?'login':'google')
let message='',pending=false
const messages={
  google:['Google sign-in did not finish. Try again in the same tab.','เข้าสู่ระบบ Google ไม่สำเร็จ กรุณาลองอีกครั้งในแท็บเดิม'],
  recovered:['If the account exists, a password reset link will arrive by email. Check your spam folder too.','หากมีบัญชีนี้ ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้ทางอีเมล โปรดตรวจจดหมายขยะด้วย'],
  changed:['Password changed. Sign in with your new password.','เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่ได้เลย'],
  confirmed:['Email verified. Sign in to continue.','ยืนยันอีเมลแล้ว เข้าสู่ระบบเพื่อใช้งานต่อ'],
  login:['Check your email and password and confirm your email before signing in.','ตรวจสอบอีเมลและรหัสผ่าน และกดยืนยันอีเมลก่อนเข้าสู่ระบบ'],
  invalid:['This link could not be verified. Try signing in or request a new password link.','ยืนยันลิงก์ไม่ได้ ลองเข้าสู่ระบบหรือขอลิงก์ตั้งรหัสผ่านใหม่'],
  unavailable:['Could not connect. Allow site storage, check your connection and retry.','เชื่อมต่อไม่ได้ โปรดอนุญาตการจัดเก็บข้อมูลเว็บไซต์ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง'],
  limited:['Too many requests. Please wait before trying again.','มีคำขอหลายครั้ง กรุณารอสักครู่แล้วลองใหม่'],
  long:['Use a password of at most 72 bytes.','ใช้รหัสผ่านความยาวไม่เกิน 72 ไบต์'],
  expired:['Please sign in again to view your trial.','กรุณาเข้าสู่ระบบอีกครั้งเพื่อดูสิทธิ์ทดลองของคุณ']
}
export function renderAuth(){
  const reset=mode==='reset',login=mode==='login',forgot=mode==='forgot'
  $('googleBox').hidden=mode!=='google'
  $('credentials').hidden=mode==='google'
  $('legacy').setAttribute('aria-expanded',String(mode!=='google'))
  put('googleText','Continue with Google','ดำเนินการต่อด้วย Google')
  put('identityNote','Google will show Netlify Identity. After sign-in, review the terms and choose which emails to receive. We keep your email and choices in a private Google Drive folder.','หน้าขอสิทธิ์ Google จะแสดงชื่อ Netlify Identity จากนั้นอ่านเงื่อนไขและเลือกอีเมลที่ต้องการรับ เราเก็บอีเมลและประวัติการยินยอมใน Google Drive ส่วนตัวของโครงการ')
  put('readTerms','Terms and privacy ↗','เงื่อนไขและความเป็นส่วนตัว ↗')
  $('readTerms').href='/terms.html?lang='+document.documentElement.lang+'#'+document.documentElement.lang
  put('legacy',...(mode==='google'?['Already have a password? Sign in','สมาชิกเดิมที่มีรหัสผ่าน เข้าสู่ระบบที่นี่']:['← Back to Google sign-in','← กลับไปเข้าด้วย Google']))
  put('authTitle',...({
    google:['Join or sign in','สมัครหรือเข้าสู่ระบบ'],
    login:['Member sign-in','เข้าสู่ระบบสมาชิก'],
    forgot:['Forgot your password?','ลืมรหัสผ่าน'],
    reset:['Choose a new password','ตั้งรหัสผ่านใหม่']
  })[mode])
  put('emailLabel','Email','อีเมล')
  put('passwordLabel',...(reset?['New password','รหัสผ่านใหม่']:['Password','รหัสผ่าน']))
  $('emailField').hidden=$('email').disabled=reset
  $('passwordField').hidden=$('password').disabled=forgot
  $('password').autocomplete=login?'current-password':'new-password'
  $('password').minLength=login?1:10
  $('pwHelp').hidden=forgot||login
  put('pwHelp','At least 10 characters. Use a unique password.','อย่างน้อย 10 ตัวอักษร ใช้รหัสใหม่ที่ไม่ซ้ำกับบัญชีอื่น')
  $('forgot').hidden=!login
  put('forgot','Forgot password?','ลืมรหัสผ่าน?')
  put('submit',...(pending?['Please wait…','กรุณารอสักครู่…']:({
    google:['Continue','ดำเนินการต่อ'],
    login:['Sign in','เข้าสู่ระบบ'],
    forgot:['Email me a reset link','ส่งลิงก์ตั้งรหัสผ่านใหม่'],
    reset:['Save new password','บันทึกรหัสผ่านใหม่']
  })[mode]))
  for(const el of $('auth').querySelectorAll('button'))el.disabled=pending
  $('message').dataset.error=String(!['confirmed','changed','recovered'].includes(message))
  $('message').textContent=message?t(...messages[message]):''
  put('how','Your first 30 days','เริ่มทดลองใน 3 ขั้นตอน')
  put('howEmail','Sign in with Google and accept the terms. All email subscriptions are optional.','เข้าด้วย Google และยอมรับเงื่อนไข เลือกได้ว่าจะรับข่าวสารหรือการตลาดหรือไม่')
  put('howTeam','Choose one team. Your 30 days start when you press Follow.','เลือก 1 ทีม เริ่มนับ 30 วันเมื่อกดลองติดตาม')
  put('howDevice','Sign in on any device to see the same team and expiry. No automatic renewal.','เข้าสู่ระบบจากเครื่องไหนก็ได้ ทีมและวันหมดอายุจะเหมือนเดิม ไม่มีการต่ออายุอัตโนมัติ')
  put('privacy','Account data and earlier trials','ข้อมูลสมาชิกและสิทธิ์ทดลองเดิม')
  put('dataNote','Netlify Identity manages your email and sign-in. This device remembers your session until sign-out or expiry. We keep a coded account and email reference, team, status and start time after expiry to prevent repeat trials. Sign out on shared devices.','Netlify Identity ดูแลอีเมลและการเข้าสู่ระบบ เครื่องนี้จะจำการเข้าสู่ระบบจนกว่าจะออกหรือหมดอายุ เราเก็บรหัสอ้างอิงบัญชีและอีเมล ทีม สถานะ และวันเริ่มไว้หลังหมดอายุเพื่อป้องกันการใช้สิทธิ์ซ้ำ โปรดออกจากระบบเมื่อใช้เครื่องร่วมกัน')
  put('migration','For an earlier guest trial, sign in on the original browser first to link the remaining time.','หากเคยทดลองก่อนมีระบบสมาชิก ให้เข้าสู่ระบบครั้งแรกบนเบราว์เซอร์เดิมที่ยังมีคุกกี้ แล้วกดเชื่อมสิทธิ์เดิม')
  put('signout','Sign out','ออกจากระบบ')
  put('used','This mailbox has already used its trial. Sign in with the original email.','อีเมลนี้ใช้สิทธิ์ทดลองแล้ว โปรดเข้าสู่ระบบด้วยอีเมลเดิมที่เริ่มทดลอง')
}
function switchMode(next,notice=''){
  mode=next
  message=notice
  $('password').value=''
  renderAuth()
  if(notice)$('message').focus()
}
export function session(){
  return recovery||confirmation?null:auth.currentUser()
}
export function resetLogin(){
  auth.currentUser()?.clearSession()
  switchMode('google','expired')
}
export async function initAuth(refresh){
  $('legacy').onclick=()=>{recovery=null;switchMode(mode==='google'?'login':'google')}
  $('google').onclick=()=>{
    try{
      sessionStorage.setItem(intent,JSON.stringify({at:Date.now(),lang:document.documentElement.lang}))
      location.assign(auth.loginExternalUrl('google'))
    }catch{switchMode('google','unavailable')}
  }
  $('forgot').onclick=()=>switchMode('forgot')
  $('signout').onclick=async()=>{
    $('signout').disabled=true
    try{await auth.currentUser()?.logout()}finally{
      auth.currentUser()?.clearSession()
      location.replace('/follow?mode=login&lang='+document.documentElement.lang)
    }
  }
  $('credentials').onsubmit=async e=>{
    e.preventDefault()
    if(pending||mode==='google')return
    const email=$('email').value.trim(),password=$('password').value
    if(mode==='reset'&&new TextEncoder().encode(password).length>72){
      switchMode(mode,'long');return
    }
    message=''
    pending=true
    renderAuth()
    try{
      if(mode==='forgot'){
        await auth.requestPasswordRecovery(email)
        switchMode('login','recovered')
      }else if(mode==='reset'){
        const user=await auth.recover(recovery,false)
        try{await user.update({password})}finally{await user.logout()}
        recovery=null
        switchMode('login','changed')
      }else{
        await auth.login(email,password,true)
        $('credentials').reset()
        await refresh()
      }
    }catch(err){
      const status=err.status
      if(mode==='reset'){
        recovery=null
        switchMode('forgot','invalid')
      }else if(status===429)switchMode(mode,'limited')
      else if(!status||status>=500)switchMode(mode,'unavailable')
      else if(mode==='forgot')switchMode('login','recovered')
      else switchMode(mode,mode)
    }finally{pending=false;renderAuth()}
  }
  if(oauth){
    try{
      const begin=JSON.parse(sessionStorage.getItem(intent))
      sessionStorage.removeItem(intent)
      const age=Date.now()-begin?.at
      const access_token=params.get('access_token'),refresh_token=params.get('refresh_token')
      if(!Number.isFinite(age)||age<0||age>600000||recovery||confirmation||params.has('error')||
        !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(access_token)||!refresh_token||auth.currentUser())throw Error()
      if(['en','th'].includes(begin.lang))document.querySelector('[data-lang="'+begin.lang+'"]').click()
      try{
        await auth.createUser({access_token,refresh_token,token_type:'bearer',expires_in:Number(params.get('expires_in'))},true)
      }catch(err){auth.currentUser()?.clearSession();throw err}
    }catch{switchMode('google','google')}
    finally{
      confirmation=null
      recovery=null
      for(const key of [...params.keys()])params.delete(key)
    }
  }else if(confirmation){
    try{
      const verified=await auth.confirm(confirmation,false)
      $('email').value=verified.email
      verified.clearSession()
      switchMode('login','confirmed')
    }catch{switchMode('login','invalid')}
    finally{confirmation=null}
  }
  await refresh()
}
