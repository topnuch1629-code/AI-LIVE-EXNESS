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

Run the checks in README.md. The public build leaves the download disabled. For the owner release, provide the private demo-agent directory in an isolated workspace before packaging. Confirm that the generated archive is populated before deploying a release that offers downloads. Keep the archive and its sources out of Git and build logs. Use the Netlify CLI with an explicit website project ID. Check a preview first. Do not deploy the repository root. After release check the public page, scores, anonymous lock, review queue authorization, clock and scheduled purge. Verify the first real referral manually. A click is never confirmation of registration, commission, account ownership or an API connection.
