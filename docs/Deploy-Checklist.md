# AI Arena Live v2.0 — Deploy & VPS Pairing Checklist

> **Do NOT touch `ai-trading-arena-live` (broadcaster site).** Deploy only to **`ai-arena-trades`** (`a059196f-09f8-484d-bf8e-fdef286659ae` / `https://ai-arena.live`).

## 1. Environment Variables (Netlify UI → Site `ai-arena-trades` → Functions scope)

Keep existing production vars untouched:
- `EXNESS_PARTNER_URL` (`https://one.toexness.com/a/...`)
- `ARENA_SESSION_KEY` (>= 32 random chars)
- `ARENA_REVIEW_KEY` (>= 32 random chars)
- `EXNESS_REPORT_PKCS8`, `EXNESS_REPORT_ID`, `EXNESS_REPORT_ORIGIN`

Add new v2 vars (mark secrets with **Contains secret values**):
- `PUBLIC_BASE_URL` = `https://ai-arena.live`
- `COPIER_MIN_DEPOSIT_USD` = `100`
- `COPIER_MAX_DAILY_LOSS_PCT` = `5`
- `TERMS_VERSION` = `2026-12-v1`
- `EXNESS_COPY_STRATEGY_URL` is only for an approved Exness strategy on an HTTPS Exness domain. Leave it unset when unavailable.
- Leave `EXNESS_COPY_ENROLLMENT_OPEN` unset. New provider enrollments are closed by default, even with a link. A future release would require confirmation from the provider before using `true`. Existing approved strategy accounts have no EA entitlement.
- `INGEST_SECRET` = *(generate 32+ random bytes — also copy to VPS `C:\Trading\SignalHub\state\relay_ingest_secret.txt`)*
- `EXNESS_POSTBACK_TOKEN` = *(generate 32+ random bytes — used in Exness Postback URL)*
- `RESEND_API_KEY` = *(Resend API key for Email Magic Link / OTP)* + `MAIL_FROM` = `AI Arena Live <no-reply@ai-arena.live>` *(or `EMAIL_WEBHOOK_URL`)*
- `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID` = *(Admin alerts for Auto-Approve / Fallback Queue)*

**Never set `ALLOW_TEST_OTP_ECHO` in production.**

## 2. Website release and database migration
- Use the website project `ai-arena-trades` only. Keep the broadcast and its keys untouched. Use an isolated database for testing, with mocked broker, mail and notification services.
- Validate the initial migration and then `20261223193500_member_vps_setup.sql` before deploying the updated functions. The second migration adds the nullable `vps_setup` state and a unique client-level deposit assignment, deleted with the copier account. No existing approvals or keys are rewritten.
- Apply `20261223200500_member_vps_waitlist.sql` after the member tables. Verify that the website still signs in and that the new waitlist loads. This table is separate from per-account setup assistance.
- Review existing active rows for Cent evidence and partner and funding flags. Missing evidence may block access under the new checks. Keep existing EA downloads and key changes under observation. An old self-reported account type alone cannot confirm the broker account type.
- Owner review precedes merging to `main`. The production site follows that branch. On regression, restore the last working website deployment and revert the website change through review. Keep both additive schema changes in place. Do not reset accounts, keys, broker settings or the relay.

## 3. Probe Exness Partnership API (Field Names Only)
1. Open `https://ai-arena.live/review.html` (or preview URL) and sign in using an authorized Google owner account or the existing owner key.
2. Click **Probe Exness API Fields** (`POST /api/review` `{"action":"probe"}`).
3. Confirm `accounts.connected`, `clients.connected`, `depositFieldsFound`, and `uidFieldsFound`. No client data is returned or printed.

## 4. Configure Exness Global Postbacks
In Exness Partner Personal Area → **Profile → Account → Marketing Network Integration → Create postbacks**:
- **Registration:** `https://ai-arena.live/api/exness/postback?token=<EXNESS_POSTBACK_TOKEN>&event=registration&aff_client={aff_client}&aff_cid={aff_cid}&clickid={clickid}`
- **Deposit / Aggregated Deposit:** `https://ai-arena.live/api/exness/postback?token=<EXNESS_POSTBACK_TOKEN>&event=aggregated_deposit&aff_client={aff_client}&aff_cid={aff_cid}&aff_value={aff_value}&clickid={clickid}`

## 5. Keep master reporting separate from member delivery
- Leave the Windows sender in telemetry-only mode. Check three fresh master timestamps. The public event count measures received trade events. It does not establish execution on any terminal.
- For an approved EA account, check the setup request, owner assistance and completion in that order. Duplicate requests must not send a second alert. Completion only closes a help request. The customer manages hosting, installation, credentials and trading permissions.
- A recent EA poll is shown for less than 120 seconds. An open event must be no older than 60 seconds and must be at or after key issuance. Lifecycle events remain available for reconciliation. Verify cursor persistence and deduplication on the terminal separately.

### VPS sourcing queue
- Verified members may register interest before linking a trading account. One open request per member is allowed. Contact consent is separate from marketing, funding and equipment orders. The withdrawal control works for waiting and scheduled entries. Do not collect passwords, VPS credentials or EA keys.
- In Owner Review, choose waiting members, enter a batch number and confirm. Review up to 50 entries per page. Select scheduled to filter by batch. Return a selection to waiting when rescheduling. Mark complete only after a separate handoff. If anyone withdrew in the meantime the whole selection must be refreshed.
- This workflow records status only. It sends a minimal admin alert on registration and withdrawal. The team confirms costs and timing directly before arranging a machine. Scheduling does not acquire a server, change trading permissions, send an order, or report a successful MT5 connection.

## 6. Acceptance before inviting customers
1. Use a designated test inbox and test data. Verify OTP and Magic Link redemption, cookie flags, expiry and sign-out. Confirm actual mail and Telegram delivery separately from environment flags.
2. Verify the partner, Cent type, USD units and account attribution against the real field names before relying on auto-approval. A registration click alone does not identify the account owner. Client-level deposits are not account statements. Escalate disputes or multiple accounts to the owner. Check the postback path, queue and manual proof confirmation.
3. Verify a private EA download with its digest, wrong-account rejection, expired or suspended access, and key rotation. Check the Thai and English portal entry points.
4. In an isolated environment without real orders, test restart and reconnect, duplicate and stale opens, then modify, reduce and close. Reconcile terminal events with delivery receipts over 24 hours. No production order replay or live activation is part of this release.
5. Confirm both private CSV exports using synthetic records. Keep customer values out of public artifacts.

## Member language and signal controls

- On the website project, apply the additive migration `20261223211500_member_signal_choice.sql` after the waitlist migration. All accounts start paused. Deploy the functions and frontend together. Do not revert to a pre-consent signals handler while a live sender is running.
- Check explicit `?lang=en`, `?lang=th` and the six new languages on the main portal. A saved manual choice precedes device detection. English default devices may use the existing Netlify country hint. The hint does not grant broker access. Login mail and Magic Link return paths use an allowlisted language. Guides, terms and replay pages have separate Thai and English editions.
- A verified member with an approved Cent EA account, current key and recent EA connection may opt in to new entries per account. Require the explicit signal warning. A stale selection cannot overwrite a newer one. An account suspension or key replacement clears the choice. Pausing keeps position management available and cannot cancel an order already received.
- Require fresh LIVE master data including risk measurements, positive equity, two active teams and daily P&L above the configured stop threshold (at most 5% loss). Admit protected entries only from active teams and after consent and key issuance. The master guard cannot establish an individual follower's actual P&L.
- Check the isolated Windows EA with the production-compatible payload format, disabled broker execution and a persistent cursor. Verify fresh event delivery, restart behavior, duplicate suppression and stop conditions against terminal receipts. Do not send test packets through the production ingest route. Keep the installed broadcaster, owner credentials and customer terminals separate from this release.
