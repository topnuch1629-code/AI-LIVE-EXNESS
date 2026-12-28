# Operator guide

The station and the website are different Netlify projects. Publish only public/ and netlify/functions under the dedicated ai-arena-trades project. Do not change the sender, its keys or ai-trading-arena-live. Only the partner verification function can make the read-only client account lookup in application code.

## Account verification

A visitor can enter their trading account number even on another browser. The submitted number is used transiently to match both client_account and partner_code against the configured partner link. An exact match issues a 30-day cookie for the starter download. Matching the number is not authentication of the owner. Never use this access to show private balances, personal data or trading controls. Six attempts are allowed per network address per 15-minute window. Rate-limit keys are keyed digests and are purged daily. The server does not store full account numbers.

Use the [Exness client account report](https://www.exness-api.com/reference/partnership/list-report-client-accounts) with Partnership read-only. In the new site's production Functions environment, use EXNESS_REPORT_PKCS8 for the base64 PKCS#8 DER private key, EXNESS_REPORT_ID for the associated identifier and EXNESS_REPORT_ORIGIN for the HTTPS Partnership host listed in Exness API Management. Do not set these in browser code, repository files, or previews. Use only a key registered to the matching public SPKI. Never enable trading, transfers or rebate management for this lookup. An API error cannot grant access.

In the owner console, the optional backup list accepts up to 40 account numbers verified against the same referral code. Replacing it stores only keyed digests. Submitting an empty list removes all backup entries. Review it when referrals change. If the report has not updated or is unavailable, users returning from the registration link in the same browser can still request individual review. Existing approved sessions expire separately.

## Verify the report connection

After deploying, send an authenticated same-origin POST to `/api/review` with the owner bearer token and JSON `{"action":"probe"}`. The server requests at most one result for the configured partner code. A successful check returns HTTP status 200 in the status field and connected set to true, even for an empty report. The hasReferrals flag indicates whether a matching row was found. No client records are returned and no access is granted. Confirm a real download separately after the first referral. The owner console configuration indicator only checks settings.

The owner selected no expiration. Revoke the credential in Exness if it is exposed or the integration is retired. For planned rotation, verify the replacement before revoking the previous key.

## Owner sign-in

Configure `ARENA_REVIEW_GOOGLE_EMAILS` as a sensitive variable for **Production Functions only** on the website. Supply exactly two distinct comma-separated Google email addresses. Keep them out of source control, browser code, logs, and previews. Deploy the reviewed change after configuring the variable.

Each Google-authenticated request to `/api/review` requires a session validated at the website's Netlify Identity service. Access requires a confirmed profile with Google as its primary provider and an exact address match after trimming and lowercasing. No wildcard, domain, alias, or membership exceptions apply. An absent or invalid list disables this path. The existing owner key continues to work independently.

The page clears the callback URL, keeps the session token in memory, and locks after 30 minutes or when you leave. **Lock console** clears the view on this device. It does not sign you out of Google or revoke an Identity session. To disable Google owner access, remove the new allowlist and redeploy the website. Leave the previous review and session keys unchanged.

## Review an application

1. Open [Owner Review](https://ai-arena.live/review.html), choose **Continue with Google** and select one of the designated accounts. Complete sign-in in the same tab. If needed, choose **Use owner review key** and enter the existing key only on that page.
2. Check the configuration indicators and queue. Use **Probe Exness API Fields** for a read-only report check. Keep exports, credentials and account information private.
3. In your authenticated Exness partner dashboard, check the registration date, account suffix and referral link. Allow for time zones. Verify that the registration is unique and attributed to you. Treat the suffix as a matching hint, never proof of identity. If the report cannot match a demo number to a new registration, leave it pending. Do not ask for credentials or require a deposit.
4. Check the confirmation box on one application and approve or decline it. This is final for the request and removes the matching fields. Lock the owner screen when finished. Only the original browser can download after approval. The anonymous session lasts up to 30 days from handoff. Requests can be erased by the applicant. Expired records are purged daily.
5. Request owner approval before rotating either key. Rotating the session key also invalidates existing visitor cookies. Keep applicant data out of the project and issue tracker.

## Conversion metrics

### Website campaigns

Use the [seven site-first links](promotion-links.md). Only a known source selects a campaign. An untagged new tab, an unknown source or repeated source fields default to Website. Within a tab the last explicit channel survives language switches, internal guide/replay links and reloads when session storage is available. Older yt-desc links map to YouTube Live. The email login flow carries a validated source to the portal even in a new tab.

The registration handler validates the existing EXNESS_PARTNER_URL, reads its partner code and builds the campaign URL on the fixed Exness host one.exnessonelink.com. It adds the selected campaign and a fresh clickid. Never use campaign metadata as eligibility evidence. Check the Exness campaign report for real conversions separately. No new database column or environment setting is required.

### Historical metrics for the previous release

The partner function records privacy-safe daily aggregate counters in a dedicated Netlify Blobs store named `arena-metrics-v1` (strong consistency). Each UTC day uses a single blob keyed as `daily/YYYY-MM-DD`, updated with a bounded 3-attempt conditional write (`onlyIfNew` / `onlyIfMatch`) loop. Metrics writes and reads fail open so storage errors or contention never block visitor registration, verification, or kit downloads.

- **Zero PII**: `arena-metrics-v1` stores only aggregate integer counts. It never stores IP addresses, trading account numbers, session IDs, emails, request identifiers, or raw query parameter strings.
- **Retention and purge boundary**: `netlify/functions/expire.mjs` purges only expired `requests/` and `limits/` records in `arena-access-v1`. It never touches or purges `arena-metrics-v1`. The owner metrics endpoint aggregates up to the latest 90 `daily/YYYY-MM-DD` blobs.
- **Funnel counters**: Each `daily/YYYY-MM-DD` blob tracks 7 integer fields: `register`, `verify_match`, `verify_unmatched`, `verify_limited`, `verify_offline`, `request`, and `kit`.
- **Bounded `utm_source` attribution**: Both the browser (`public/js/core.mjs` `normalizeSource`) and server (`netlify/functions/partner.mjs`) normalize `utm_source` against a fixed 7-bucket allowlist: `yt-live`, `yt-desc`, `google`, `guide`, `replay`, `direct`, and `other`. Empty or missing values map to `direct`; exact lowercase allowlist matches are kept; any other non-empty string collapses to `other`. Daily `sources` bucket counts are stored inside the same `daily/YYYY-MM-DD` blob and incremented only when `POST /api/register` succeeds (never double-counted on subsequent verify, request, or download calls). Legacy daily blobs without `sources` default to `0` across all buckets.

To inspect metrics, send an authenticated same-origin `POST /api/review` with the owner bearer token (`ARENA_REVIEW_KEY`) and JSON `{"action":"metrics"}`. The endpoint returns:

- `available`: boolean indicating whether `arena-metrics-v1` is readable.
- `days`: array of up to 90 recent daily objects sorted newest first, each containing `{ date, register, verify_match, verify_unmatched, verify_limited, verify_offline, request, kit }`.
- `sources`: 90-day aggregate totals across the 7 bounded attribution buckets (`yt-live`, `yt-desc`, `google`, `guide`, `replay`, `direct`, `other`).

In `public/review.html` (`public/js/review.mjs`), unlocking the owner console fetches both `{"action":"list"}` and `{"action":"metrics"}` and reveals `#metricsPanel` (hidden and cleared on `lock()` or `pagehide`). The panel displays 90-day funnel totals, derived conversion rates (`verify_match / register` match rate, `kit / verify_match` download completion, and `kit / register` end-to-end rate, showing `—` when the denominator is `0`), the 7-bucket source attribution breakdown, and a newest-first daily table in both English and Thai.

## Deployment

Use the Netlify team which operates this channel. Set production-only EXNESS_PARTNER_URL, ARENA_SESSION_KEY and ARENA_REVIEW_KEY in the new site settings. Use independent random values with at least 32 bytes of entropy for both keys. After the age confirmation, the server redirects visitors to the configured Exness partner URL. Exness checks account eligibility. The site never uses the visitor's location to decide access. Confirmed matches unlock immediately. Manual decisions remain available for exceptions. Check the [Exness Channel Policy](https://get.exness.help/hc/en-us/p/article?return_to=17456377861020) separately when planning promotions.

Run the checks in README.md. The public build leaves the download disabled. Local owner packaging uses an isolated, private demo-agent directory. Netlify production uses the protected release described below. Confirm that the generated archive is populated before deploying a release that offers downloads. Keep the archive and its sources out of Git and build logs. Use the Netlify CLI with an explicit website project ID. Check a preview first. Do not deploy the repository root. After release check the public page, scores, anonymous lock, review queue authorization, clock and scheduled purge. Verify the first real referral manually. A click is never confirmation of registration, commission, account ownership or an API connection.

## Continuous delivery

The AI Arena Trades site follows the main branch of topnuch1629-code/AI-LIVE-EXNESS. The live sender is a separate project. Do not link the sender to this repository. Limit automatic builds to main and leave branch deploys and pull request previews disabled. Review changes to the build, scripts and functions before merging. Only trusted maintainers should be able to write to main.

The production build runs npm test. Its packaging step reconstructs the server-only download from three protected, production-only Netlify Build settings named ARENA_PRIVATE_RELEASE_1 through ARENA_PRIVATE_RELEASE_3. Each contains JSON with the one-based part, the full SHA-256 in sha256, and a contiguous segment of the base64 ZIP in zip. Each complete value must fit the provider limit. Missing parts, a digest mismatch, an unexpected branch or a damaged ZIP stop the build. Keep the session, owner and Exness settings scoped to production Functions. Never rotate the session key or change the blob namespace during a normal release.

For a new starter version, test the complete archive privately, update the three parts together and change RELEASE_SHA in scripts/package.py for the same release. Keep the preceding protected release available for recovery. Do not commit the parts, the generated module, or the ZIP. After publication, the owner can send the action `kit-status` through the same authenticated endpoint as `probe` and compare the returned size and SHA-256. This check neither downloads the archive nor grants access. Confirm anonymous downloads still return 403. If a release fails after publication, lock publishing, restore the previous known-good deployment, correct main and check the new build before resuming automatic publication.

## Homepage competition chart

The four cards share the existing 30-second score refresh. Each CSS tape
visualizes observed UTC values and rankings. Its speed is independent of the
decision rate. Hidden tabs, offscreen cards and reduced motion skip the effect.

The website's scheduled `race-hourly` function samples the public scoreboard
at minute 07 UTC each hour, even with no visitors. Netlify Blobs store
`arena-race-v1`, key `hourly`, retains at most 25 observations. Each row is
`[UTC milliseconds, Gemini, Claude, Grok, OpenAI]` with net USD cents after API
costs. Keep the column order independent of rank. Never put source CSVs or
credentials in the public directory. No Drive access is needed at runtime.

The homepage and four-team tab plot account equity (balance plus floating
P&L). The same sampler adds one row to the separate `equity-hourly-v1` key
in the same store. Keep all competition hours, up to 100,000 rows. Before
the first release, seed that key once from the verified hourly archive.
Check four unique providers per UTC hour, a shared timestamp and consistency
of equity with the $10,000 start plus trading P&L. Store only UTC milliseconds
and four integer USD cent values in the order above. Preserve missing hours.
A missing or invalid key is never reinitialized by the sampler. Restore a
verified copy if necessary. Conditional writes protect concurrent updates.

Check `/api/race-equity` for the full time span and `/api/scores` for
the separate ranking tape. The browser refreshes the archive at minute 15
UTC, adds the latest fresh observation locally and leaves gaps unconnected.
Selecting a team rescales the visible curve. The chart supports touch, hover,
arrow keys and Home/End. The $10,000 line is a reference level.
No synthetic start or interpolated observations are added.
If all four balances fall back to starting equity with zero trade counts but
nonzero fees, the site holds the last observed results with their UTC time,
and the sampler skips that reading. Historical results cannot qualify as
fresh signals. Check the public source before investigating the renderer.
After 24 hours without usable data the board waits for a fresh feed.

## Arena Replay

Arena Replay at /follow uses Google via Netlify Identity on the website project. Keep registration open, Google enabled, and automatic confirmation disabled. The Google authorization page can display Netlify Identity. No Drive permission is requested from members. The pinned GoTrue client persists login locally. The home page forwards Identity fragments to /follow, where the fragment is removed. An external login must start on this origin in the same tab and return within 10 minutes. Existing password users retain sign-in, recovery and outstanding confirmation links. Never capture real callback URLs, credentials or records in logs or screenshots. Sign out on shared devices.

The server uses the provider in verified Identity app metadata, with a legacy fallback for accounts created before 2026-12-22 01:50 UTC. An Identity account can exist without a completed membership. The first visit, including a returning password account, must accept the version in public/terms.html before the trial or history becomes accessible. Update netlify/lib/contacts.mjs and the published terms together when changing that version. Both email choices are independent and default to off. Preferences remain editable after expiry. Conflicts require reviewing the server state. A change of verified email invalidates old preferences when next observed and requires fresh agreement. There is no bulk email delivery in this project.

The follow function validates the bearer token at the site's fixed Identity user endpoint and requires a confirmed email. Local static preview does not authenticate real members. Tests inject fixture identities and an in-memory store. The site uses a separate strong-consistency store named arena-members-v1. A conditional write reserves the email and a second inserts the original team, server timestamp and pause state for the Identity user ID. A retry by the same user can finish an interrupted insert. Other users cannot read the original record. Authentication alone never starts a trial. The deadline is 30 times 24 hours after first activation, including time paused. Expired receipts remain to prevent repeats. Neither the clock nor browser storage grants access.

Store keys are derived from the account identifier and a keyed email digest. Keep the session key stable and plan migration of email receipts before rotation. Consumer Gmail addresses with dots, plus tags or googlemail.com share a reservation. Other domains retain their local part, including plus signs, after case normalization. Different mailboxes can belong to one person. This system proves email access only. It grants no trading, partner verification, starter downloads or payments.

An earlier signed guest cookie on the first device offers an explicit transfer with its original dates and team. One claim is allowed per guest pass. No link can be inferred if that cookie was lost. Avoid reverting to guest-only code during a membership outage. Retain the member store, and if necessary temporarily disable new starts until a fix is deployed.

When the homepage requests fresh scores, the scores function uses the same public response to update one shared summary after responding. Viewer requests to /api/follow read only that summary. No collector runs on the broadcast machine. With no new score requests, gaps or storage errors, recaps may be historical or unavailable. The practice example is always fictional. No alert is sent outside the page.

The arena-replay-v1 store keeps cumulative team counts, a pending observation window and up to 60 recent completed windows per team. A completed window requires consistent totals and observations with no positions open at both ends. Only observed changes in the open count are displayed after completion, with a gap label when missed. These are observation times, not fills. Missing team identifiers are never inferred from symbols or P&L. No live signals, prices, position identifiers, trade instructions or API keys are included. The public leaderboard keeps its original filter.

### Closed trade charts

The member panel uses a separate, private Netlify Blobs store called arena-trade-archive-v1 on the website project. Its single closed object holds one projection of the latest 500 settled fills per team. Follow verifies the signed-in account and active trial before accessing it. It returns only the chosen team's symbol, direction, UTC timestamps, fill prices and net USD cents. Team selection always comes from server storage. The page uses Bangkok time and shows the MT5 export timestamp, marks older or lagging snapshots and uses the two observed execution prices for its arrows. Bar height is relative to the largest absolute result on that page. Trade P&L includes swap and commission but excludes AI costs. The separate competition summary and fictional practice panel are unchanged.

An independent, low-priority macOS user job com.aiarenatrades.history runs every ten minutes while the user is signed in. It reads the existing atomic, sanitized executions.json export, with no request to the live website or control of the broadcaster. The input refresh rate depends on the original MT5 export and synchronization. The job skips unchanged files and refuses to replace the archive with an older or incomplete set. The website retains its last snapshot when the machine is offline. A broken archive never blocks authentication, scores or streaming.

Keep the job's private working directory separate from both repositories and the sender. Its copy of scripts/sync_history.py takes the absolute input path, an authenticated Netlify CLI executable and the website site ID. Link this directory only to ai-arena-trades. No credentials or raw files belong in Git or a deploy. Update the installed script separately after review. The marker is replaced only on a successful write and readback. Check job exit status and archive time after a source refresh. For a failure check the local source timestamp, site link, CLI session and archive consistency. Investigate corrected or missing fills before accepting a new baseline. To stop publishing history, unload only com.aiarenatrades.history. Do not restart the sender.

### Member candlesticks

Only the active, selected closed trade drives the chart. Its two execution prices and UTC timestamps come from the membership response as before. The browser worker fetches the matching public Exness Standard (m) daily tick archives directly for the UTC dates of that trade. The request omits credentials and referrer. The website does not receive, proxy or publish archives or candles. The charts use historical Bid quotes for context. A simulated fill may be on the Ask side or differ from the reference price. The separate broadcast widget can use a different venue.

For each day the worker checks the archive name, size, checksum, symbol, UTC date and chronological order and groups Bid ticks into five-minute OHLC bars. M15 and H1 are derived from these bars. Labels are shown in Bangkok time. Positions are plotted in the matching time bucket at the execution price. The up arrow represents buying, the down arrow selling. A dotted vertical divider marks a missing interval. The viewer keeps at most twelve recent daily series in memory and clears them when trial access ends or is paused.

Archive availability depends on the provider. A missing file, an unsupported browser, an invalid archive, an order covering more than seven UTC dates or a missing entry or exit interval leaves the two MT5 fills visible with a retry option. Do not interpolate candles, copy TradingView images or query the broadcast system. When troubleshooting, check the source archive, cross-origin headers and the chart worker. Do not restart the sender. Keep raw historical data and account details out of the repository.


## Member data export

The private arena-contacts-v1 store holds append-only consent events per verified account using conditional updates. The server writes here even if the Mac is offline. A separate macOS job com.aiarenatrades.members runs Arena Members Sync at login and every 600 seconds. It reads the website store via the Netlify CLI and exports members.csv (latest per address) and consent-history.csv (changes) to the owner's private Google Drive for desktop folder. Both are UTF-8 CSVs. Protect the files and folder against sharing. They are snapshots, can be stale, and must never serve as a mailing queue. Check current consent and suppress unsubscribed addresses before any future campaign. Treat the files as read-only, since the next export can replace edits.

Keep the installed copy of scripts/sync_members.py, settings.local, members-cache.local and the site link under the private Application Support directory AI Arena Trades Members with mode 0700. The bundled macOS launcher is built from scripts/members-macos.swift. Its settings file is a private JSON array containing CLI executable path, website site ID, Drive folder ID and the local folder path in that order. No tokens are embedded. LaunchServices opens the background app and macOS manages its Drive access. Keep Drive for desktop and the authenticated Netlify CLI available. Check last-run.local for a recent UTC timestamp and ok, verify Drive sync and recheck the owner-only sharing state. A launcher exit code by itself does not verify a sync. A login, CLI path or permission change can require reconfiguration.

The exporter rechecks changes and stops on missing records or an inconsistent event history. For deliberate removals, unload only the members job, reconcile the private records and local cache, and refresh the exports and any retained Drive copies according to the deletion decision. Do not touch competition history, the broadcaster, or partner records. A broken export never blocks the site or the live stream.

## Master Live and Exness on the homepage

The hero reads only the existing public telemetry endpoint. A fresh Cent snapshot in LIVE mode with reported equity and daily percentage is required. Expire live status and daily figures at 120 seconds. While waiting for a fresh history report, keep the most recently confirmed amount, return and chart together with their original verification date and time. Never present an archived report as live. The reported percentage stands alone when the USD field is missing, defaults to zero or has an inconsistent sign. Earnings and losses use the same display rules. The Master sparkline and large chart use the [signed cumulative report](master-performance-preview.md). The realized line covers the whole account from the first verified Master fill, with a separate current mark that includes open P&L. Pending history must never display recent equity as cumulative profit. Legacy clients can still read the existing equity window.

The public registration button uses the same partner dialog and POST /api/register as the portal, with the MT5 EA path, an unchecked age confirmation and the referral and risk notice. A guest click can have no associated member. The broker opens separately and the original page moves to the member portal. A return or click is never proof of registration, attribution, deposit or permission to trade. Members with linked accounts see their portal first. The optional virtual comparison stays under the four demo standings. Saved comparisons remain local.

For acceptance, check the signed-out homepage, an unavailable partner link, the already-linked member path, the loss and offline cases and the two chart tabs. Use simulated data for visual evidence. Never submit an actual registration during QA. If needed, revert the website change via a follow-up PR. The additional history field is additive and older clients ignore it.

### Website signal dispatch and recovery

The Master Live heartbeat reports the master account. The website relay reads the Top-2 SignalHub event stream. These are independent. A hub event is a strategy instruction, not a receipt from the broker. A member must opt in on an eligible, connected account. The website does not switch MT5 trading on.

- Check the production database migration for copier_delivery_claims before sending any new events. The broadcaster and the existing trader run independently. Start the website relay from the verified current hub sequence only on a new, empty installation. On restart keep its existing cursor. Never replay the queue or erase claims to test a connection.
- An identical ingest retry gets the original success response. A conflicting sequence or event ID returns HTTP 409 so the pusher cannot mark different data as delivered. Reconcile with the source journal before resuming. Never change IDs to bypass this check.
- Each eligible account can claim one OPEN for a source position and one REDUCE per sequence. New entries expire after 15 seconds, matching the client default. A previous OPEN, recorded reduction or close for the same position prevents a late new entry. The EA maps by source position ID. Use one EA instance per account. Independent terminals do not share their local position mappings.
- Claims are committed before the HTTP response. A lost response can miss an entry or reduction. A claim is not proof of delivery or execution. Pause new entries and reconcile the affected positions in MT5 on uncertainty. Never automatically recreate a missed order. MODIFY and CLOSE remain retrievable when new entries are paused. Keep the client's local mapping intact.
- For rollback pause new entries and reconcile existing positions first. Retain the database and cursor. Do not revert to a handler without delivery protection while clients are polling. Keep maintenance events available for existing positions. Test with isolated data only.

#### Confirming an entry on Master Live

The feed continues to ingest strategy events for reconciliation. Both the member query and the database claim require an independent receipt in `copier_master_fills` for every OPEN. The VPS observer checks the live copier journal, account, position, entry deals and completed order. It runs separately from the website relay. An online heartbeat, team ranking, raw OPEN, or extra field on ingest never serves as proof. Only the private observer posts to `/api/copier/master-fill` using a domain-separated HMAC over the exact JSON bytes and the existing ingest secret. No broker ticket, account identifier or broker credential goes to that endpoint. The server trusts the authorized observer for the execution result and checks the immutable signal identity, timing and trading parameters. The opaque position reference is unique across sequences.

Apply the additive migration and publish the guarded endpoints together. Before enabling the private observer, verify the pinned live terminal and read-only journal, check the existing cursor, and run the observer's offline checks. Its first scan starts after the latest sequence. Never backfill. During rollout, failure or a receipt delay exceeding the 15-second entry window, the website skips new entries. A receipt arriving before the original signal may retry within the original window. A 409 requires reconciliation. Clock skew or a client advancing beyond a pending signal can also cause a missed entry. Keep the current relay and existing claims in place. Maintenance for previously claimed and pre-feed positions stays available. The EA format is unchanged.

For recovery stop only the separate receipt observer. Retain the gated release, existing cursor, receipts and claims. Do not revert to an ungated version. Verify a new filled order against the native record and exactly one receipt. Verify a skipped order has no receipt or OPEN claim. Count by account and distinguish a dispatch from a broker execution. Do not trade to trigger a test.
