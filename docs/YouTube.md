# YouTube connection

Channel [AI Trading Arena](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ) · [current broadcast](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ/live)

## Starting a broadcast

Start a public stream on the same channel with **Allow embedding** enabled in YouTube Studio. Check this setting for each broadcast. No website edit or deploy is required for a new video ID. Test both the card beside the Master Live graph and the larger dialog on the public site. Compare the player’s title and watch link with the live broadcast and confirm that playback advances. If several broadcasts are live at once, YouTube controls which one appears.

## How playback works

The card uses the homepage cover and highlights its play button once for five seconds when half the card comes into view. Reduced motion disables the effect. The page makes no YouTube requests until the viewer clicks. The header, standings and expand controls open a larger player. Both layouts keep a direct link to the channel’s live page. The standard YouTube player may use the viewer’s YouTube session, subject to browser cookie settings.

The player resolves the channel ID in `public/js/core.mjs` via `/embed/live_stream?channel=…` each time it opens. Resolving the live player uses no YouTube Data API quota or credentials. The separate Shorts job below uses a server-side key. Keep stream keys and broadcast files outside the website.

When the active player reports that the broadcast has ended or is unavailable (errors 100, 101 or 150), `public/js/live-player.mjs` displays a waiting notice. It reloads the channel after 30 seconds, then 60 seconds, then every 120 seconds while the player continues to report unavailability. A due retry waits until the tab is visible. Viewers can also choose **Check now**. Playing, pausing or buffering cancels a scheduled reload. Closing the player or leaving the Master Live chart during inline playback removes the frame and its listeners.

## Troubleshooting

YouTube controls availability and discovery time. The channel embed route and the underlying frame message format are subject to change. A player that never sends an end or error event cannot trigger a timed retry. Reopen the player to resolve the channel again, or use **Open on YouTube** if sign-in, autoplay or embedding restrictions prevent playback. See the [YouTube player events](https://developers.google.com/youtube/iframe_api_reference#Events) and [YouTube Data API quota limits](https://developers.google.com/youtube/data/determine_quota_cost).

Run `node --test tests/live-card.test.mjs` to check handoff, pause and cleanup without interrupting a live broadcast. For the next natural broadcast change, verify that the new watch link appears on the same open page and in a freshly opened player.

## Links for new material

Use [the channel guide](promotion-links.md) when preparing each caption, QR code or ad. The live and Shorts campaigns are separate. Keep the exact source on each link.

- Channel profile and live description [AI Arena Live](https://ai-arena.live/?utm_source=yt-live)
- Shorts [AI Arena Live](https://ai-arena.live/?utm_source=yt-shorts)

Use a clickable placement permitted by the channel. Include a clear referral disclosure and risk warning with the call to action.

Watch four AI teams in the demo arena and compare their results with the separate live account. Trading involves risk of loss. Past results do not predict future performance. We may receive a commission for referrals to Exness. This channel is independent of Exness.

## English competition highlights

Publish a public **Short** on AI Trading Arena with a numbered title such as **EP15 Week two**, set the default audio language to **English** in YouTube Studio and enable embedding. Use an English title and description. The automated check reads the uploader’s audio language setting, so accurate metadata matters. English captions alone do not qualify. Some historical Thai releases have English metadata. Only the eight reviewed video IDs qualify through EP14. From EP15 onward, entries with Thai text in the title or description, a standalone TH or Thai label in the title, or a conflicting default language are withheld. A new clip requires no website release.

The Netlify scheduled function `sync-shorts` reads the channel feed every six hours at 00:00, 06:00, 12:00 and 18:00 UTC (01:00, 07:00, 13:00 and 19:00 in Thailand). Only the pinned channel’s explicit Shorts links are considered. Each scheduled run rechecks existing videos and batches up to 25 recent IDs and 20 previous highlights into one [videos.list](https://developers.google.com/youtube/v3/docs/videos/list) request. It checks the [default audio language, publishing status, duration, and embedding permission](https://developers.google.com/youtube/v3/docs/videos) for each video. It rejects unnumbered titles, unprocessed uploads, live broadcasts, missing language and age-restricted videos. The latest eligible upload per episode wins. No transcription or model calls are used.

Store `ARENA_YOUTUBE_PUBLIC_KEY` as a secret for Production Functions only. Restrict it to YouTube Data API v3. Keep it separate from recovery credentials. The four scheduled runs use at most four batched metadata requests per day. A duplicate run within one hour skips the lookup if the feed is unchanged. Viewer traffic only reads the cached list and covers. YouTube feed publication and CDN caching can add latency.

The scheduled job writes validated metadata to the site’s `arena-english-shorts-v1` Blobs store. Check the function log and `/api/highlights` for the latest successful metadata check (`verifiedAt`, Unix milliseconds). The endpoint returns 204 until the first successful run. Upstream errors leave the saved list intact. The browser uses the curated EP14–EP7 set while waiting for the first valid response. A visible tab reads the list on arrival and once per six-hour UTC window, starting two minutes after the scheduled run to allow for refresh and caching. Hidden tabs catch up on the next visible check. Updates wait while the player is open or the rail has focus. Keep the user-facing episodes in `public/js/highlights.mjs` and their localized editorial headlines for the offline fallback. Future episodes use the published title and a same-origin cover fetched on demand.

The public preview uses the editorial set. Verify ordering, timestamps, keyboard controls, the direct YouTube links and in-page playback in Thai and English on desktop and mobile. Starting a Short stops the viewer’s inline live player only. To roll back, revert this change through a PR and check that the scheduled function is no longer deployed. No database migration is required.
