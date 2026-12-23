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
- `EXNESS_COPY_STRATEGY_URL` = *(optional HTTPS Exness Copy Trade strategy link for Option 1)*
- `INGEST_SECRET` = *(generate 32+ random bytes — also copy to VPS `C:\Trading\SignalHub\state\relay_ingest_secret.txt`)*
- `EXNESS_POSTBACK_TOKEN` = *(generate 32+ random bytes — used in Exness Postback URL)*
- `RESEND_API_KEY` = *(Resend API key for Email Magic Link / OTP)* + `MAIL_FROM` = `AI Arena Live <no-reply@ai-arena.live>` *(or `EMAIL_WEBHOOK_URL`)*
- `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID` = *(Admin alerts for Auto-Approve / Fallback Queue)*

**Never set `ALLOW_TEST_OTP_ECHO` in production.**

## 2. Database Provisioning & Deploy Preview First
- `@netlify/database` triggers automatic Postgres provisioning + runs `netlify/database/migrations/20261223134500_init_ai_arena_copier.sql` on deploy.
- Always run a **Deploy Preview** first (`netlify deploy`, no `--prod`) to verify migrations, preview URL, and API health before publishing to production.
- If Git CD is connected to `ai-arena-trades`, push through Git instead of manual `netlify deploy --prod` (otherwise the next Git push silently overwrites a manual deploy).

## 3. Probe Exness Partnership API (Field Names Only)
1. Open `https://ai-arena.live/review.html` (or preview URL) and sign in with `ARENA_REVIEW_KEY`.
2. Click **Probe Exness API Fields** (`POST /api/review` `{"action":"probe"}`).
3. Confirm `accounts.connected`, `clients.connected`, `depositFieldsFound`, and `uidFieldsFound`. No client data is returned or printed.

## 4. Configure Exness Global Postbacks
In Exness Partner Personal Area → **Profile → Account → Marketing Network Integration → Create postbacks**:
- **Registration:** `https://ai-arena.live/api/exness/postback?token=<EXNESS_POSTBACK_TOKEN>&event=registration&aff_client={aff_client}&aff_cid={aff_cid}&clickid={clickid}`
- **Deposit / Aggregated Deposit:** `https://ai-arena.live/api/exness/postback?token=<EXNESS_POSTBACK_TOKEN>&event=aggregated_deposit&aff_client={aff_client}&aff_cid={aff_cid}&aff_value={aff_value}&clickid={clickid}`

## 5. Pair VPS `relay_pusher.py`
1. Save the exact same `INGEST_SECRET` to `C:\Trading\SignalHub\state\relay_ingest_secret.txt` (ACL restricted to `Administrator`).
2. Set `"enabled": true` in `C:\Trading\SignalHub\relay_config.json`.
3. Test once: `python -I -B -X utf8 C:\Trading\SignalHub\relay_pusher.py --once`
4. Register scheduled task `MT5-4AI-RelayPusher`.
5. Confirm `Master Live (Real Cent)` card populates on `https://ai-arena.live` (without displaying any account number).

## 6. 24-Hour End-to-End Verification
1. Sign in via Email Magic Link / OTP on `https://ai-arena.live/#portal`.
2. Open Exness Cent via IB link → submit MT5 login → confirm Auto-Approve (or Fallback Queue → Postback / 15-min Cron / Admin 1-click Approve).
3. Generate License Key → verify wrong login returns `403` (`AUTH/LOGIN LOCKED`) on `/api/copier/signals`.
4. Download `AIArenaCopier.ex5` → verify `STATUS : CONNECTED` on MT5 → test `OPEN / MODIFY / REDUCE / CLOSE`.
5. Verify **Export members.csv** and **Export consent-history.csv** match the Thai headers in Google Drive.
