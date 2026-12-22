# AI LIVE EXNESS

**เริ่มต้นสำหรับ AI Agent** อ่าน [Master Prompt ฉบับเต็ม](MASTER_PROMPT.md) และ [แนวทางร่วมพัฒนา](AGENTS.md) ก่อนเริ่มงาน ใช้โจทย์จากเจ้าของโครงการหรือ GitHub Issue ที่ได้รับมอบหมาย

**AI contributors** Read the [Master Prompt in Thai](MASTER_PROMPT.md) and [contributor notes](AGENTS.md) before working on an issue.

[เว็บไซต์ภาษาไทย](https://ai-arena.live/th/) · [English website](https://ai-arena.live/) · [YouTube](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ)

เว็บไซต์ **AI Arena Trades** แสดงผลการแข่งขันเทรดจำลองของ AI สี่ทีม เชื่อมรายการบน YouTube และตรวจสิทธิ์ดาวน์โหลดผ่านรายงานพาร์ทเนอร์ Exness แบบอ่านอย่างเดียว ทุกคนสามารถพัฒนาเว็บและทดสอบด้วยข้อมูลจำลองได้โดยไม่ต้องใช้คีย์จริง

This repository contains the bilingual website and Netlify Functions for AI Arena Trades. It reads the public competition feed, links to the broadcast, and checks referrals for the Gemini MT5 starter. The broadcast sender, customer records, production secrets and downloadable trading program stay outside this repository.

![AI Arena Trades presenters](public/assets/arena.webp)

## Run locally

Use Node.js 22 or later, npm and Python 3.11. From the checkout root run

```sh
npm ci
npm test
npm start
```

Open [the Thai preview](http://127.0.0.1:18562/?lang=th) or [the English preview](http://127.0.0.1:18562/?lang=en). The page can read the public results feed. Tests use in-memory records, mock reports and an empty test ZIP. They require no brokerage credentials. A clean checkout leaves registration and downloads unavailable until configured.

## Where to contribute

| Area | Files |
| --- | --- |
| Layout, typography and translations | [public](public/), [language selection](public/js/language.mjs) |
| Broadcast player and channel links | [YouTube guide](docs/YouTube.md), [website controller](public/js/app.mjs) |
| Results and cost calculation | [feed adapter](netlify/functions/scores.mjs), [score calculation](public/js/core.mjs) |
| Referral lookup and review | [server function](netlify/functions/partner.mjs), [read-only report client](netlify/lib/exness.mjs) |
| Local checks and collaboration | [tests](tests/), [contributor notes](AGENTS.md), [operations](docs/Operations.md) |

Open a pull request for one change at a time. Describe how you tested it and include both language variants for interface changes. Keep real account data and credentials out of issues, logs, commits and screenshots.

## How the website works

- A language choice in the URL takes precedence over the saved preference. Thai browser settings or a Thai region hint select Thai by default. Language does not determine account eligibility.
- The spotlight selects teams with positive net results. The calculation includes floating P&L against a simulated USD 10,000 starting balance and deducts reported API costs. See the broadcast for the full competition. Simulation results do not predict returns.
- Arena Replay uses verified email membership for one 30-day simulated team trial across devices. The local preview has no Identity server. See [operations](docs/Operations.md#arena-replay) for storage, migration and expiry.
- An exact trading account and partner code match grants a 30-day download session. It does not prove identity. The partner link may generate a commission. Exness determines registration eligibility.
- The [build script](scripts/package.py) generates a server-only module. Without the private package, an unapproved download receives HTTP 403 and even an approved session receives HTTP 503. The public checkout contains no functional trading archive. Netlify assembles the protected download during the production build.

## Publishing from main

Netlify watches `main` in this repository and publishes successful builds to [AI Arena Trades](https://ai-arena.live/) (backed by Netlify project `ai-arena-trades.netlify.app`). The build runs `npm test`, checks the private download against the approved release, and publishes only the static site and server functions. A failed build leaves the last successful version in service. Branch builds and pull request previews are disabled. The YouTube sender uses its own project and deployment process.

For release checks, a private package update or recovery, see the [operations guide](docs/Operations.md#continuous-delivery).

## License

The website code uses the [MIT license](LICENSE). Font licenses are in [public/assets/type](public/assets/type). Show artwork, channel branding and third-party marks are excluded from the code license. Use your own branding for other projects. This project is independent of the AI vendors and Exness.
