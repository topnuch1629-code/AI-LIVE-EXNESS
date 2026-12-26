# YouTube connection

Channel [AI Trading Arena](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ) · [current broadcast](https://www.youtube.com/channel/UC7IaMxOwBeU3-cH1epua3oQ/live)

## Starting a broadcast

Start a public stream on the same channel with **Allow embedding** enabled in YouTube Studio. Check this setting for each broadcast. No website edit or deploy is required for a new video ID. Test both the card beside the Master Live graph and the larger dialog on the public site. Compare the player’s title and watch link with the live broadcast and confirm that playback advances. If several broadcasts are live at once, YouTube controls which one appears.

## How playback works

The card uses the homepage cover and highlights its play button once for five seconds when half the card comes into view. Reduced motion disables the effect. The page makes no YouTube requests until the viewer clicks. The header, standings and expand controls open a larger player. Both layouts keep a direct link to the channel’s live page. The standard YouTube player may use the viewer’s YouTube session, subject to browser cookie settings.

The player resolves the channel ID in `public/js/core.mjs` via `/embed/live_stream?channel=…` each time it opens. The website makes zero YouTube Data API requests. No quota allocation, API key, OAuth token or scheduled server lookup is needed. Keep stream keys and broadcast files outside the website.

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

The homepage section at `#highlights` follows the standings. It shows previous competition rounds with virtual funds. The five episodes are selected manually so a Thai voice track with English subtitles cannot enter the list through a channel feed. The page loads a single standard YouTube embed on request and provides the corresponding public Shorts URL. Starting a Short stops the local inline live player. It leaves the channel broadcast running.

To rotate the selection, check the spoken language, channel, public availability and embedded playback first. Update the ordered entries in `public/js/highlights.mjs`, the approved episode IDs in `tests/highlights.test.mjs`, and the short headlines in all seven translation packs. Add the matching 480 × 854 WebP still from the original English edit to `public/assets/highlights/`. Use a new filename for a new episode and bump the affected asset versions because production caches modules as immutable. Test the five cards, previous and next controls, direct links, keyboard dismissal and return to live playback on mobile and desktop.
