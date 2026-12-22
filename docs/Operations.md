# Operator guide

The station and the website are different Netlify projects. Publish only public/ and netlify/functions under the dedicated ai-arena-trades project. Do not change the sender, its keys or ai-trading-arena-live. Only the partner verification function can make the read-only client account lookup in application code.

## Account verification

A visitor can enter their trading account number even on another browser. The submitted number is used transiently to match both client_account and partner_code against the configured partner link. An exact match issues a 30-day cookie for the starter download. Matching the number is not authentication of the owner. Never use this access to show private balances, personal data or trading controls. Six attempts are allowed per network address per 15-minute window. Rate-limit keys are keyed digests and are purged daily. The server does not store full account numbers.

Use the [Exness client account report](https://www.exness-api.com/reference/partnership/list-report-client-accounts) with Partnership read-only. In the new site's production Functions environment, use EXNESS_REPORT_PKCS8 for the base64 PKCS#8 DER private key, EXNESS_REPORT_ID for the associated identifier and EXNESS_REPORT_ORIGIN for the HTTPS Partnership host listed in Exness API Management. Do not set these in browser code, repository files, or previews. Use only a key registered to the matching public SPKI. Never enable trading, transfers or rebate management for this lookup. An API error cannot grant access.

In the owner console, the optional backup list accepts up to 40 account numbers verified against the same referral code. Replacing it stores only keyed digests. Submitting an empty list removes all backup entries. Review it when referrals change. If the report has not updated or is unavailable, users returning from the registration link in the same browser can still request individual review. Existing approved sessions expire separately.

## Verify the report connection

After deploying, send an authenticated same-origin POST to `/api/review` with the owner bearer token and JSON `{"action":"probe"}`. The server requests at most one result for the configured partner code. A successful check returns HTTP status 200 in the status field and connected set to true, even for an empty report. The hasReferrals flag indicates whether a matching row was found. No client records are returned and no access is granted. Confirm a real download separately after the first referral. The owner console configuration indicator only checks settings.

The owner selected no expiration. Revoke the credential in Exness if it is exposed or the integration is retired. For planned rotation, verify the replacement before revoking the previous key.

## Review an application

1. Sign in to the website project's Netlify dashboard. Under project configuration, open environment variables. Reveal the production value of ARENA_REVIEW_KEY only. Keep it private and out of chat, screenshots and source control. ARENA_SESSION_KEY is a separate signing secret and is never needed for review.
2. Open https://ai-arena-trades.netlify.app/review.html on your own device. Enter the owner key. Check the configured registration destination shown above your queue. The public path /#register-exness opens the partner disclosure and age confirmation. The queue is fetched on demand. The page does not write the key to web storage.
3. In your authenticated Exness partner dashboard, check the registration date, account suffix and referral link. Allow for time zones. Verify that the registration is unique and attributed to you. Treat the suffix as a matching hint, never proof of identity. If the report cannot match a demo number to a new registration, leave it pending. Do not ask for credentials or require a deposit.
4. Check the confirmation box on one application and approve or decline it. This is final for the request and removes the matching fields. Lock the owner screen when finished. Only the original browser can download after approval. The anonymous session lasts up to 30 days from handoff. Requests can be erased by the applicant. Expired records are purged daily.
5. Rotate the review key and redeploy if exposed. Rotating the session key also invalidates existing visitor cookies. Do not export applicant data into the project or issue tracker.

## Deployment

Use the Netlify team which operates this channel. Set production-only EXNESS_PARTNER_URL, ARENA_SESSION_KEY and ARENA_REVIEW_KEY in the new site settings. Use independent random values with at least 32 bytes of entropy for both keys. After the age confirmation, the server redirects visitors to the configured Exness partner URL. Exness checks account eligibility. The site never uses the visitor's location to decide access. Confirmed matches unlock immediately. Manual decisions remain available for exceptions. Check the [Exness Channel Policy](https://get.exness.help/hc/en-us/p/article?return_to=17456377861020) separately when planning promotions.

Run the checks in README.md. The public build leaves the download disabled. Local owner packaging uses an isolated, private demo-agent directory. Netlify production uses the protected release described below. Confirm that the generated archive is populated before deploying a release that offers downloads. Keep the archive and its sources out of Git and build logs. Use the Netlify CLI with an explicit website project ID. Check a preview first. Do not deploy the repository root. After release check the public page, scores, anonymous lock, review queue authorization, clock and scheduled purge. Verify the first real referral manually. A click is never confirmation of registration, commission, account ownership or an API connection.

## Continuous delivery

The AI Arena Trades site follows the main branch of topnuch1629-code/AI-LIVE-EXNESS. The live sender is a separate project. Do not link the sender to this repository. Limit automatic builds to main and leave branch deploys and pull request previews disabled. Review changes to the build, scripts and functions before merging. Only trusted maintainers should be able to write to main.

The production build runs npm test. Its packaging step reconstructs the server-only download from three protected, production-only Netlify Build settings named ARENA_PRIVATE_RELEASE_1 through ARENA_PRIVATE_RELEASE_3. Each contains JSON with the one-based part, the full SHA-256 in sha256, and a contiguous segment of the base64 ZIP in zip. Each complete value must fit the provider limit. Missing parts, a digest mismatch, an unexpected branch or a damaged ZIP stop the build. Keep the session, owner and Exness settings scoped to production Functions. Never rotate the session key or change the blob namespace during a normal release.

For a new starter version, test the complete archive privately, update the three parts together and change RELEASE_SHA in scripts/package.py for the same release. Keep the preceding protected release available for recovery. Do not commit the parts, the generated module, or the ZIP. After publication, the owner can send the action `kit-status` through the same authenticated endpoint as `probe` and compare the returned size and SHA-256. This check neither downloads the archive nor grants access. Confirm anonymous downloads still return 403. If a release fails after publication, lock publishing, restore the previous known-good deployment, correct main and check the new build before resuming automatic publication.

## Arena Replay

The trial at /follow.html is separate from Exness and the starter download. A same-origin request starts one team on this browser. The signed, HTTP-only guest pass uses the existing session secret with a separate name and signing context. Access ends after 30 days, even if paused. An expired marker remains for 30 further days. This is a free browser trial. Clearing cookies or using another browser can start a new pass. It provides no identity, payment, download or trading authority.

When the homepage requests fresh scores, the scores function uses the same public response to update one shared summary after responding. Viewer requests to /api/follow read only that summary. No collector runs on the broadcast machine. With no new score requests, gaps or storage errors, recaps may be historical or unavailable. The practice example is always fictional. No alert is sent outside the page.

The arena-replay-v1 store keeps cumulative team counts, a pending observation window and up to 60 recent completed windows per team. A completed window requires consistent totals and observations with no positions open at both ends. Only observed changes in the open count are displayed after completion, with a gap label when missed. These are observation times, not fills. Missing team identifiers are never inferred from symbols or P&L. No live signals, prices, position identifiers, trade instructions or API keys are included. The public leaderboard keeps its original filter.

If needed, revert this PR through the normal release process. No existing referral state, session keys, download package, live station or infrastructure settings need to be changed.
