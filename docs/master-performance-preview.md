# Master Live cumulative results

Master Live displays signed net P&L since the first verified execution. The smaller figure retains the existing daily P&L. The two figures can have opposite signs. Open P&L changes with market prices. The equity graph remains a recent interval. The Capital Simulator multiplies the displayed USD cents for both amounts by 10, 100 and 1,000. Daily percentages stay constant. There is no inferred lifetime percentage.

## Source and boundary

A private reader on the owner's Windows host reads the existing Master MT5 terminal over local MCP stdio. It pins the running instance, expected real account and USC unit. It verifies the set of position identifiers against the copier's opening journal, checks sides and remaining volumes, and requires the balance to reconcile against funding and booked results. The total includes realized deal profit, commissions, fees and swaps once plus open profit and open swaps. Balance operations are excluded as funding. Credits, unsupported events, unknown trades, incomplete mappings, stale data or an unreconciled account withhold the total. Reconcile against the broker statement if balance operations ever include non-funding adjustments or archived history. A simultaneous gap in both source records cannot be detected from their agreement alone.

The Windows reader, sender, account details, real data, executable packages and credentials stay outside this repository. Never let the browser choose an account or supply a total. The server trusts the signed assertion of the private sender, which must be reviewed separately. The existing ingest secret is shared within the private relay trust boundary. Endpoint signatures separate purposes but cannot protect against a compromised sender.

## Display transport

1. The private adapter signs exactly six integer fields after a fresh verified read. They are first_fill_ms, checked_ms, balance_cents, equity_cents, net_pnl_cents and open_count. Times are UTC Unix milliseconds. One USC equals one USD cent. The reader aggregates in USC at source precision and rounds each final monetary amount once.
2. POST /api/copier/master-performance accepts up to 1 KiB. The x-master-performance-signature header is the hex HMAC-SHA256 of the UTF-8 prefix `arena-master-performance-v1\n` followed by the raw JSON body using the existing ingest secret. No bearer credentials are sent. Future, stale and malformed reports are rejected. Repeated or older timestamps cannot advance freshness.
3. Storage uses the existing telemetry_snapshots table with source master_performance. Every heartbeat, risk, chart and last-hub query remains scoped to master_live. No migration or trade action is involved.
4. GET /api/copier/master-telemetry returns an independent performance object only for fresh, compatible LIVE USC telemetry with matching balance and position count. Open equity can tick between reports. Flat accounts must match equity as well. The result has source mt5_history, history_complete, cash_flows_reconciled, first_fill_utc, checked_utc and cumulative_pnl_usd. Timestamps use canonical ISO UTC. The main card shows the check time for its total. The daily number is never included a second time.
5. Both clocks expire independently after 120 seconds. Pending history must preserve fresh daily figures. A performance-only report can never make an offline Master appear live.

## Release and rollback

Review this branch and the separate private adapter. After release approval, deploy the site first and confirm pending history while the sender is stopped. Test one fresh authenticated summary and compare it with the local check, daily result and all three simulated amounts. Verify the public receipt and a second distinct timestamp before calling the feed live. Keep the sender separate from trading tasks. If a check fails, stop only the performance sender and let the display expire. The website change can be reverted independently.
