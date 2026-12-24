# Contributor notes

## Publishing links for AI Arena Live

For every post, ad, video, live description, profile CTA or QR code, read [the promotion link guide](docs/promotion-links.md). Pick the exact website URL from [the channel list](docs/promotion-links.csv) for each publishing platform. Preserve its utm_source. Never publish a broker redirect, a click ID or a postback URL. Include the partner commission disclosure and trading risk warning. Preparing copy does not authorize publishing it.

## Before you start

Read the [AI LIVE EXNESS Master Prompt](MASTER_PROMPT.md) before planning or editing. It describes the project goals, the live broadcast boundary, referral checks, protected downloads and release process. Use the assigned issue or owner request as the task brief. Leave the shared template unchanged for individual tasks.

ให้สรุปเป้าหมายของงาน ขอบเขตที่จะแก้ และวิธีตรวจรับเป็นภาษาไทยก่อนลงมือ หากยังไม่มีโจทย์เฉพาะ ให้ทำเฉพาะการสำรวจตาม [Master Prompt](MASTER_PROMPT.md)

## Working agreements

Keep the website, broadcaster, approval service and Windows client separate. Coordinate changes through small scoped patches with test evidence. Maintain both Thai and English on the public interface. Keep language selection separate from eligibility. Preserve the positive-only selection disclosure, simulation labels, referral disclosure and the path to full contest coverage. Never fill missing values with made-up profits. Do not expose visitor details, owner keys, .env files, provider credentials or private trading accounts in source, screenshots, fixtures or test output.

Run npm ci and npm test with Node 22+ and Python 3.11. The public build has no MT5 archive. Keep demo-agent/, generated netlify/lib/kit.mjs, environment files and all real records outside Git. Use mocks for redirects, account data and APIs. Review UI changes at phone and desktop widths. Do not run real orders, change production services or contact customers during tests. Document the purpose, paths changed, test evidence and remaining risks in each pull request. Coordinate overlapping work before editing the same file.

Netlify builds and publishes the website from main. Keep the tests and private-release checks enabled. Changes to the website must preserve the session key, access store, referral checks and download URL. Use a branch and a reviewed pull request for changes from outside collaborators. Never publish the live sender through this project.
