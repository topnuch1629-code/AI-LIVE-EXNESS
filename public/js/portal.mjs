import { escapeHtml } from './core.mjs'
import { t, currentLang } from './language.mjs?v=2.16.0'

const $ = selector => document.querySelector(selector)

export function friendlyError(result) {
  const messages = {
    strategy_unavailable: t('The Exness strategy is not available yet.', 'กลยุทธ์ Exness ยังไม่เปิดให้บริการ'),
    invalid_login: t('Check the MT5 number.', 'ตรวจสอบเลขบัญชี MT5'),
    cent_required: t('Use an Exness Cent account.', 'รองรับเฉพาะบัญชี Exness Cent'),
    service_conflict: t('This account already uses a different service.', 'บัญชีนี้ผูกกับบริการอื่นแล้ว'),
    conflict: t('This account is already linked. Contact support.', 'บัญชีนี้ถูกผูกแล้ว กรุณาติดต่อทีมงาน'),
    rate_limited: t('Please retry in 15 minutes.', 'กรุณาลองใหม่ในอีก 15 นาที'),
    unauthorized: t('Sign in again.', 'กรุณาเข้าสู่ระบบใหม่'),
  }
  return messages[result?.error] || t('Unable to complete this request. Check your status.', 'ทำรายการไม่ได้ โปรดตรวจสถานะอีกครั้ง')
}

function status(a) {
  if (a.status === 'suspended') return t('Suspended', 'ระงับชั่วคราว')
  if (a.status === 'declined') return t('Declined', 'ไม่ผ่านการตรวจ')
  if (a.approved) return t('Approved', 'อนุมัติแล้ว')
  if (a.status === 'active') return t('Review required', 'ต้องตรวจสอบสิทธิ์')
  if (a.last_verify_error === 'account_deposit_unverified') return t('Verifying the deposit for this MT5 account', 'รอยืนยันยอดฝากของบัญชี MT5 นี้')
  if (a.last_verify_error === 'cent_unverified') return t('Verifying Cent account type', 'รอยืนยันประเภทบัญชี Cent')
  if (['strategy_unavailable', 'cent_required'].includes(a.last_verify_error)) return friendlyError({ error: a.last_verify_error })
  if (a.status === 'pending_deposit') return t('Waiting for the deposit report', 'รอรายงานยอดฝาก')
  if (a.status === 'pending_ib') return t('Checking partner attribution', 'รอยืนยันพาร์ทเนอร์')
  return t('Verification pending', 'กำลังตรวจสอบบัญชี')
}

export function renderJourney(state) {
  const signedIn = state?.authenticated
  const accounts = state?.accounts || []
  const current = accounts.find(a => a.ea_connected) || accounts.find(a => a.approved) || accounts[0]
  const hosted = current?.service_path === 'exness_copy'
  const done = hosted ? !!state?.config?.copyStrategyUrl : !!current?.ea_connected
  const index = !signedIn ? 0 : !current ? 1 : !current.approved ? 2 : 3
  const steps = [
    t('Email', 'อีเมล'), t('Link MT5', 'ผูกบัญชี MT5'),
    t('Verify deposit', 'ตรวจยอดฝาก'), hosted ? t('Strategy', 'กลยุทธ์') : t('PC or VPS', 'เครื่องหรือ VPS'),
  ]
  const targets = ['#portalAuth', '#memberRegister', '#accountsList',
    hosted || !current?.has_license_key || done ? '#accountsList' : '#vpsGuide']
  const titles = [
    t('Sign in to track your progress', 'เข้าสู่ระบบเพื่อติดตามทุกขั้นตอน'),
    t('Link your Exness Cent account', 'เชื่อมบัญชี Exness Cent ของคุณ'),
    current ? status(current) : '',
    hosted ? (done ? t('Strategy link ready', 'ลิงก์กลยุทธ์พร้อมแล้ว') : t('Strategy unavailable', 'กลยุทธ์ยังไม่พร้อม'))
      : done ? t('EA connected', 'EA เชื่อมต่อแล้ว') : t('Connect your MT5 terminal', 'เชื่อม MT5 บนเครื่องของคุณ'),
  ]
  const notes = [
    t('Use a one-time code or a link sent to your inbox. Never share your MT5 password.',
      'รับรหัสครั้งเดียวหรือลิงก์เข้าสู่ระบบในอีเมล เก็บรหัสผ่าน MT5 ไว้กับตัวคุณเท่านั้น'),
    t('Use the partner link if you need a new account. If you already registered, enter your MT5 number.',
      'ใช้ลิงก์พาร์ทเนอร์หากต้องการบัญชีใหม่ หากลงทะเบียนแล้วให้กรอกเลขบัญชี MT5'),
    t('We check partner attribution, account type and the deposit report. Review the result below before taking any further action.',
      'ระบบตรวจพาร์ทเนอร์ ประเภทบัญชี และรายงานยอดฝาก ตรวจผลด้านล่างก่อนทำรายการเพิ่ม'),
    hosted ? t('Review the strategy inside Exness. This site cannot start copying for you.',
      'ตรวจเงื่อนไขกลยุทธ์ใน Exness คุณเป็นผู้ตัดสินใจเริ่มใช้งานเอง')
      : done ? t('The EA recently checked in. Review actual orders in your own MT5 terminal.',
        'EA ติดต่อเว็บแล้ว ตรวจสอบออร์เดอร์จริงใน MT5 ของคุณ')
        : t('Use the key for this account on your own PC or Windows VPS. Setup help is available below.',
          'ใช้คีย์ของบัญชีนี้บนพีซีหรือ Windows VPS ของคุณ ขอความช่วยเหลือในการติดตั้งได้ด้านล่าง'),
  ]
  const stage = signedIn && !current ? t('Optional MT5 setup') : t('Your progress', 'ความคืบหน้า')
  $('#journeyStage').textContent = stage + '  ·  0' + (index + 1) + ' / 04'
  $('#journeyTitle').textContent = titles[index]
  $('#journeyNote').textContent = notes[index]
  $('#journeyNext').href = targets[index]
  $('#journeyNext').textContent = [t('Sign in', 'เข้าสู่ระบบ'), t('Link account', 'ผูกบัญชี'),
    t('View status', 'ตรวจสถานะ'), targets[3] === '#vpsGuide' ? t('Setup guide', 'วิธีติดตั้ง') : t('Accounts', 'ดูบัญชี')][index] + ' ↓'
  $('#journeySteps').innerHTML = steps.map((label, i) =>
    `<li class="${i < index || done ? 'done' : ''}" ${i === index ? 'aria-current="step"' : ''}><span>${i < index || done ? '✓' : i + 1}</span>${label}</li>`
  ).join('')
}

export function renderConnection(cfg, accounts) {
  const available = cfg.copyEnrollmentOpen === true
  const select = $('#verifyAccountForm').elements.service_path
  select.querySelector('[value="exness_copy"]').disabled = !available
  if (!available) select.value = 'mt5_vps_ea'
  const copy = $('#copyStrategyBtn')
  // Checking the broker's Personal Area does not grant access to a strategy.
  copy.href = available ? '#portal' : 'https://my.exness.com/pa/'
  copy.target = available ? '_self' : '_blank'
  copy.textContent = available ? t('Select Exness Copy Trade') : t('Check access in Exness ↗')
  $('#copyStrategyNote').textContent = available
    ? t('Approved members can open the strategy in their portal.', 'สมาชิกที่ยืนยันสิทธิ์แล้วเปิดลิงก์กลยุทธ์ได้ในหน้าสมาชิก')
    : t('You can join AI Arena. This site has no Exness strategy available for new connections. No deposit is needed to check access.')
  const useEa = accounts.some(a => a.ea_allowed)
  const useStrategy = !!cfg.copyStrategyUrl && accounts.some(a => a.approved && a.service_path === 'exness_copy')
  const strategy = $('#openStrategy')
  strategy.hidden = !useStrategy
  if (useStrategy) strategy.href = cfg.copyStrategyUrl
  else strategy.removeAttribute('href')
  const eaSection = useEa || (!accounts.length && select.value === 'mt5_vps_ea')
  $('#downloadEaForm').hidden = !eaSection
  $('#webRequestNote').hidden = !eaSection
  $('#vpsGuide').hidden = !eaSection
  $('#downloadEaBtn').disabled = !useEa
  $('#downloadEaBtn').classList.toggle('ghost', !useEa)
  $('#downloadEaBtn').classList.toggle('gold', useEa)
  $('#downloadEaBtn').textContent = useEa ? t('Download EA (.ex5) ↓', 'ดาวน์โหลด EA (.ex5) ↓') : t('Approval required', 'รออนุมัติ')
  $('#connectTitle').textContent = t('Connect your account', 'เชื่อมต่อบัญชี')
  $('#connectHint').textContent = eaSection
    ? t('After approval, download the EA and use the license for the matching MT5 number.', 'เมื่ออนุมัติแล้วให้ดาวน์โหลด EA และใช้คีย์ที่ตรงกับเลขบัญชี MT5')
    : useStrategy ? t('Review the strategy in Exness.', 'ตรวจสอบกลยุทธ์ใน Exness')
      : t('Check the status of each linked account above.', 'ตรวจสถานะของแต่ละบัญชีที่ผูกไว้ด้านบน')
  const steps = [
    t('On your PC or Windows VPS, open the MT5 terminal for the approved Cent account.',
      'เปิด MT5 บนพีซีหรือ Windows VPS ของคุณ ตรวจว่าเลขบัญชี Cent ตรงกับบัญชีที่ได้รับอนุมัติ'),
    t('Place AIArenaCopier.ex5 in File → Open Data Folder → MQL5 → Experts. Refresh Expert Advisors in Navigator.',
      'นำไฟล์ AIArenaCopier.ex5 ไปไว้ที่ File → Open Data Folder → MQL5 → Experts จากนั้นกด Refresh ใน Navigator ที่ Expert Advisors'),
    t('Add https://ai-arena.live to the allowed WebRequest URLs. Keep automatic trading off during setup.',
      'เพิ่ม https://ai-arena.live ในรายการ WebRequest ที่อนุญาต ปิดการเทรดอัตโนมัติไว้ระหว่างตั้งค่า'),
    t('Use one chart per account. Set InpLicenseKey in the EA locally. Check the connection in MT5 and in this portal.',
      'ติดตั้ง EA บนกราฟเดียวต่อบัญชี ใส่คีย์ในช่อง InpLicenseKey ของ EA ที่เครื่องคุณ แล้วตรวจการเชื่อมต่อทั้งใน MT5 และหน้านี้'),
    t('Keep MT5 running when disconnecting from your VPS. After a restart, verify the session and connection again.',
      'เมื่อตัดการเชื่อมต่อ VPS ให้เปิด MT5 ค้างไว้ หลังรีสตาร์ตให้ตรวจเซสชันและการเชื่อมต่ออีกครั้ง'),
  ]
  $('#setupSteps').innerHTML = steps.map(step => `<li>${step}</li>`).join('')
  $('#setupSafety').textContent = t('Never send a password or license to support. VPS hosting is separate. Connection status does not confirm trade execution.',
    'ไม่ส่งรหัสผ่านหรือคีย์ให้ทีมงาน ค่าเช่า VPS แยกต่างหาก สถานะเชื่อมต่อไม่ได้ยืนยันการส่งคำสั่งเทรด')
}

export function accountCard(a) {
  const ea = a.ea_allowed
  const id = Number(a.id)
  const name = a.service_path === 'exness_copy' ? 'Exness Copy Trade' : 'MT5 + VPS'
  const when = stamp => new Date(stamp).toLocaleString(currentLang(), { dateStyle: 'short', timeStyle: 'short' })
  const pending = a.status.startsWith('pending_')
  const help = {
    requested: t('VPS support requested', 'รับคำขอช่วยตั้งค่า VPS แล้ว'),
    assisting: t('VPS support in progress', 'ทีมงานกำลังช่วยตั้งค่า VPS'),
    completed: t('Support case closed', 'ปิดคำขอช่วยเหลือแล้ว'),
  }
  const badge = a.ea_connected ? t('EA connected', 'EA เชื่อมต่อแล้ว') : t('Waiting for EA', 'รอ EA เชื่อมต่อ')
  return `<article class="panel accCard">
    <div class="proofHead">
      <strong>MT5 ••••${escapeHtml(String(a.exness_login).slice(-4))} · ${name}</strong>
      <span class="badge ${a.approved ? 'mintBadge' : 'warnBadge'}">${status(a)}</span>
    </div>
    <div class="accMeta">
      <span>IB · <strong>${a.ib_verified ? t('Verified', 'ผ่าน') : t('Pending', 'รอตรวจ')}</strong></span>
      <span>${t('Deposit', 'ยอดฝาก')} · <strong>${a.min_deposit_verified ? t('Verified', 'ผ่าน') : t('Pending', 'รอตรวจ')}</strong></span>
      ${ea ? `<span>${badge}${a.last_seen_at ? ' · ' + when(a.last_seen_at) : ''}</span>` : ''}
    </div>
    ${pending ? `<div class="accActions">
      <span class="tiny">${a.next_check_at ? t('Next queue window from ', 'เข้าคิวตรวจรอบถัดไปตั้งแต่ ') + when(a.next_check_at) : t('Manual review', 'รอทีมงานตรวจสอบ')}</span>
      <button type="button" class="btn ghost sm" data-recheck="${id}">${t('Check again', 'ตรวจอีกครั้ง')}</button>
    </div>` : ''}
    ${ea ? `<div class="accActions">
      <span class="tiny">${a.has_license_key ? '••••' + escapeHtml(a.key_hint || '') : t('No key issued', 'ยังไม่มีคีย์')}</span>
      <button type="button" class="btn gold sm" data-rotate="${id}" data-replace="${a.has_license_key}">${a.has_license_key ? t('Replace key', 'เปลี่ยนคีย์') : t('Generate key', 'สร้างคีย์')}</button>
    </div>
    <div class="accActions signalChoice">
      <span>${a.signal_enabled ? t('New signals allowed. Check orders in MT5.') : a.ea_connected
        ? t('New entries paused. Existing positions remain open.') : t('New entries paused. Connect the EA to change this setting.')}</span>
      ${a.signal_enabled || a.ea_connected ? `<button type="button" class="btn ghost sm" data-signals="${id}">${a.signal_enabled
        ? t('Pause new trade signals') : t('Allow new trade signals')}</button>` : ''}
    </div>
    <div class="accActions supportLine">
      <span>${help[a.vps_setup] || t('Need help setting up your Windows VPS?', 'ต้องการให้ทีมงานช่วยตั้งค่า Windows VPS หรือไม่?')}</span>
      ${a.vps_setup ? '' : `<button type="button" class="btn ghost sm" data-vps="${id}">${t('Request setup help', 'ขอความช่วยเหลือ')}</button>`}
    </div>` : ''}
  </article>`
}
