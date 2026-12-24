# AI LIVE EXNESS

**ลิงก์สำหรับทีมคอนเทนต์และ AI Agent** เลือก[ลิงก์เข้าเว็บตามช่องทางเผยแพร่ทั้ง 7 ช่องทาง](docs/promotion-links.md) สำหรับทุกโพสต์ โฆษณา คลิป และ QR Code · [CSV สำหรับระบบอัตโนมัติ](docs/promotion-links.csv)

**เริ่มต้นสำหรับ AI Agent** อ่าน [Master Prompt ฉบับเต็ม](MASTER_PROMPT.md) และ [แนวทางร่วมพัฒนา](AGENTS.md) ก่อนเริ่มงาน ใช้โจทย์จากเจ้าของโครงการหรือ GitHub Issue ที่ได้รับมอบหมาย

**AI contributors** Read the [Master Prompt in Thai](MASTER_PROMPT.md) and [contributor notes](AGENTS.md) before working on an issue.

[เว็บไซต์ภาษาไทย](https://ai-arena.live/?lang=th) · [English website](https://ai-arena.live/) · [หน้าสมาชิก](https://ai-arena.live/?lang=th#portal) · [YouTube](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ)

เว็บไซต์ **AI Arena Trades** (`ai-arena.live` v2.0) แสดงผลการแข่งขันของ AI ทั้ง 4 ทีมและสถานะสดของ Master Live เชื่อมรายการบน YouTube และให้บริการหน้าสมาชิกแบบยืนยันตัวตนด้วยอีเมล (Magic Link / OTP) ระบบตรวจสิทธิ์พาร์ทเนอร์ Exness และคิว VPS รวมถึงการส่งสัญญาณแบบควบคุมสิทธิ์สำหรับ `AIArenaCopier.ex5` โดยสามารถพัฒนาและทดสอบในเครื่องด้วยข้อมูลจำลองได้โดยไม่ต้องใช้คีย์จริง

This repository contains the website, member portal, owner review console and Netlify Functions for **AI Arena Trades** (`ai-arena.live` v2.0). The YouTube broadcast sender (`ai-trading-arena-live`), customer records, production secrets, VPS scripts and the private `AIArenaCopier.ex5` binary stay outside this repository.

![AI Arena Trades presenters](public/assets/arena.webp)

## Run locally

Use Node.js 22 or later, npm and Python 3.11. From the checkout root run:

```sh
npm ci
node scripts/identity.mjs
npm test
python3 -m unittest discover -s tests
npm start
```

Open [the Thai preview](http://127.0.0.1:18562/?lang=th) or [the English preview](http://127.0.0.1:18562/?lang=en). The tests run against in-memory records, mocked broker/mail/notification services and synthetic EA bytes — no brokerage credentials or production database are required. A clean checkout leaves mail delivery, broker checks and EA downloads unconfigured until environment variables (see [.env.example](.env.example)) and database migrations are set up.

## Where to contribute

| Area | Files |
| --- | --- |
| Layout, typography, member portal & 8 languages | [public/](public/), [language selection](public/js/language.mjs), [locale packs](public/js/locales/), [portal UI](public/js/portal.mjs), [membership card](public/js/membership.mjs) |
| Broadcast player, Master Live & scores | [YouTube guide](docs/YouTube.md), [website controller](public/js/app.mjs), [score feed](netlify/functions/scores.mjs), [master results](public/js/master-results.mjs), [core logic](public/js/core.mjs) |
| Email auth & session (`/api/me`, `/api/auth/*`) | [auth function](netlify/functions/auth.mjs), [mailer](netlify/lib/mailer.mjs), [session/env](netlify/lib/env.mjs) |
| Member copier, VPS setup/waitlist & EA download | [copier member function](netlify/functions/copier-member.mjs), [access checks](netlify/lib/access.mjs), [EA Blobs store](netlify/lib/ea-store.mjs), [VPS waitlist](netlify/lib/vps-waitlist.mjs) |
| Exness verification (Postback, API & cron recheck) | [postback endpoint](netlify/functions/exness-postback.mjs), [15-min recheck](netlify/functions/copier-recheck.mjs), [auto-approve logic](netlify/lib/auto-approve.mjs), [read-only Exness client](netlify/lib/exness.mjs) |
| Master signal relay, fill receipts & follower delivery | [ingest](netlify/functions/copier-ingest.mjs), [master fill receipt](netlify/functions/copier-master-fill.mjs), [telemetry](netlify/functions/copier-telemetry.mjs), [signals](netlify/functions/copier-signals.mjs), [delivery guards](netlify/lib/delivery.mjs), [member signals](netlify/lib/member-signals.mjs) |
| Owner Review (`/review.html` & `/api/review`) | [review function](netlify/functions/review.mjs), [Google owner auth](netlify/lib/review-google.mjs), [review UI](public/js/review.mjs), [Telegram alerts](netlify/lib/telegram.mjs) |
| Legacy Arena Replay & follow tracking | [follow function](netlify/functions/follow.mjs), [replay helper](netlify/lib/replay.mjs), [identity bundler](scripts/identity.mjs) |
| Postgres schema (6 migrations) | [netlify/database/migrations/](netlify/database/migrations/) |
| Tests, checklists & contributor rules | [tests/](tests/), [deploy checklist](docs/Deploy-Checklist.md), [operations](docs/Operations.md), [contributor notes](AGENTS.md) |

Open a pull request for one scoped change at a time. Describe how you tested it and preserve both Thai and English across the public interface (and the additional portal locales when updating translated UI keys). Keep real account data, member emails, VPS details and credentials out of issues, logs, commits and screenshots.

## How the website works

- **Languages:** The homepage, member portal and sign-in emails support 8 languages (`en`, `th`, `zh`, `lo`, `vi`, `ko`, `ru`, `hi`) via [language selection](public/js/language.mjs) and `/api/language`. An explicit `?lang=` parameter overrides the saved preference. Legacy guide, terms and replay pages have Thai and English editions; Owner Review is in English. Language does not determine account eligibility.
- **Competition & Master Live display:** Public scores and telemetry separate simulated 4-AI competition results from Master Live equity and trade counts. Master Live account identifiers are not exposed on public endpoints. Simulation and historical results do not predict future returns.
- **Member sign-in vs registration:** Returning members sign in with an email Magic Link or 6-digit OTP without creating duplicate records or changing marketing consent. New visitors create an account separately and choose optional communications independently.
- **Exness registration & EA entitlement:** Automated verification combines Exness Global Postbacks, read-only Exness Partnership API checks and a scheduled 15-minute fallback recheck (`copier-recheck`). New Exness Copy Trade strategy enrollments remain **closed by default** unless an approved `EXNESS_COPY_STRATEGY_URL` and `EXNESS_COPY_ENROLLMENT_OPEN=true` are explicitly configured; the homepage button routes to the Exness Personal Area for eligibility checking only.
- **Signal opt-in & delivery safety:** Approved Cent EA accounts start paused (`entry_enabled = false`). Members must connect an account-bound EA key and opt in per account. New `OPEN` deliveries require fresh Master Live risk telemetry, an active Top-2 team, per-account claim guards and an authenticated Master Live fill receipt (`/api/copier/master-fill`).
- **Private EA storage:** The compiled `AIArenaCopier.ex5` binary is never committed to this public repository. Production serves authorized downloads from private Netlify Blobs (uploaded via `/review.html`). During local/private builds, [scripts/package.py](scripts/package.py) creates the gitignored `netlify/lib/copier-ea.mjs` module; Netlify runs it with `--optional` so public builds succeed cleanly. Public requests for `/AIArenaCopier.ex5` return HTTP 404.
- **Owner Review & legacy Replay:** `/review.html` uses authorized Google Sign-In or `ARENA_REVIEW_KEY` and manages account review, Exness API field probing, private EA uploads and the VPS sourcing queue. Legacy Arena Replay (`/replay`, `/api/follow`) keeps its own bundled `gotrue.mjs` script generated by [scripts/identity.mjs](scripts/identity.mjs) at build time.

## Publishing from `main`

Netlify watches `main` and publishes successful builds to **AI Arena Trades** (`ai-arena-trades` / [ai-arena.live](https://ai-arena.live/)). Per [netlify.toml](netlify.toml), every build runs:

```sh
node scripts/identity.mjs && python3 scripts/package.py --optional && npm test
```

and publishes `public/` together with the 12 server functions in `netlify/functions/` (including the `*/15 * * * *` `copier-recheck` schedule). A failed build leaves the last successful deployment live. Changes merge to `main` via reviewed pull requests; see [docs/Deploy-Checklist.md](docs/Deploy-Checklist.md) and [docs/Operations.md](docs/Operations.md#continuous-delivery) for migrations, environment variables, VPS pairing and acceptance checks. The YouTube broadcaster (`ai-trading-arena-live`) uses its own separate project and deployment process.

## License

The website code uses the [MIT license](LICENSE). Font licenses are in [public/assets/type](public/assets/type). Show artwork, channel branding and third-party marks are excluded from the code license. Use your own branding for other projects. This project is independent of the AI vendors and Exness.
