import { evaluateCopierAccount } from '../lib/auto-approve.mjs'
import { getRepo } from '../lib/db.mjs'
import { getConfig } from '../lib/env.mjs'

export async function runRecheckSweep({ repo = getRepo(), env, send = fetch, now = Date.now() } = {}) {
  const cfg = getConfig(env)
  const nowIso = new Date(now).toISOString()

  await repo.purgeExpired(nowIso)

  const due = await repo.listCopierAccountsForRecheck(nowIso, 20)
  const summary = { checked: 0, approved: 0, stillPending: 0 }

  for (const acc of due) {
    const member = await repo.getMemberById(acc.member_id)
    const ev = await evaluateCopierAccount({
      repo,
      cfg,
      accountRow: acc,
      member,
      actor: 'auto_cron',
      issueKeyNow: false,
      send,
      now,
    })
    summary.checked += 1
    if (ev.account.status === 'active') summary.approved += 1
    else summary.stillPending += 1
  }

  return summary
}

// Runs every 15 minutes in UTC to advance Layer 3 Fallback Queue and purge expired auth rows.
export default async function copierRecheck() {
  try {
    const result = await runRecheckSweep()
    console.log('copier-recheck summary:', JSON.stringify(result))
  } catch (err) {
    console.error('copier-recheck error:', err?.message || err)
  }
}

export const config = { schedule: '*/15 * * * *' }
