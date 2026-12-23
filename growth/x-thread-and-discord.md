> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# X Thread + Stellar Dev Discord Post — Stellar Upgrade Watch

Account: @Jumpman3000J · Placeholders to replace before posting: [APP_URL], [GITHUB_REPO_URL] (confirm with Builder).
Character counts below are raw string lengths verified with Python (all < 280). Note: X counts every URL as 23 chars, so real counts will differ slightly once placeholders become links — re-check after substitution.

## X thread (5 posts)

**1/5** — 225 characters

Stellar shipped six mainnet protocol upgrades in 2026: P25 (Jan 22), P26 (May 6), P27 (Jul 8), P28 (Sep 16), P29 (Oct 1), P30 Bell (Nov 23). Great for the network. Rough on anyone running pinned SDKs, RPC nodes or indexers. 🧵

**2/5** — 247 characters

P30 is the clean example. CAP-88 changed the ledger header format. SDF's guide says an older SDK "may fail to decode Protocol 30 ledgers", and Galexie/indexer users had to update XDR before the vote. Infra also needed the v30.0.1 patches (Nov 12).

**3/5** — 254 characters

Quieter risk: Stellar RPC only keeps events for a window. Default history-retention-window = 120,960 ledgers (~7 days). If your indexer stalls past that, the gap can't be refilled from RPC. And SDF docs say Horizon is "nearing end-of-life" (no date yet).

**4/5** — 231 characters

So I built Stellar Upgrade Watch (with heavy AI assistance, disclosed in the repo). Paste an RPC / Horizon / indexer endpoint, get protocol version, ledger lag and event-retention status in seconds. Free, no signup: [APP_URL]/check

**5/5** — 260 characters

Want alerts? Telegram / Discord / webhook when lag, protocol drift or retention gaps show up. 14-day trial, then 30-day prepaid passes in Solana USDT/USDC or Stellar USDC/XLM. No cards, no auto-rebill. Also my Stellar Hacks: Full Orbit entry. [GITHUB_REPO_URL]

Posting notes: post 1 is the hook; optionally attach a 10-sec screen recording of the /check result to post 4 (no addresses/keys on screen — see demo-script.md OpSec list). Facts source: SDF Bell upgrade guide (stellar.org/blog/developers/bell-protocol-30-upgrade-guide), Stellar docs "Ingest events" guide (120,960-ledger default ≈ 7 days), Stellar docs APIs page (Horizon "nearing end-of-life").

## Stellar Dev Discord — #protocol-next intro post (paste as-is after approval)

Check channel rules/pinned messages first; if self-promo is restricted, ask a mod before posting.

---
Hey all — sharing a small tool for #protocol-next in case it's useful.

**Stellar Upgrade Watch** has a free endpoint check: paste a Stellar RPC, Horizon or indexer URL at [APP_URL]/check and it reports:
• protocol version the node is on (P30 / v30.0.1 expectations per SDF's Bell guide)
• ledger lag vs. the network
• event-retention window, and how far back your indexer cursor is vs. it (default RPC retention is 120,960 ledgers, ~7 days)

No signup needed for the one-off check. Mainnet has been on P30 since Nov 23, so it's mostly a "did my infra and SDK actually land on the right versions" sanity check for now.

Transparency: there's also a hosted layer — Telegram/Discord/webhook alerts for lag, protocol drift and retention gaps. 14-day free trial, then 30-day prepaid passes ($49 / $149 / $399) paid in Solana USDT/USDC or Stellar USDC/XLM. Source: [GITHUB_REPO_URL] (MIT). Built with substantial AI assistance; details in the README.

Feedback welcome, especially on false positives from your RPC provider setup. Happy to take down the post if it's off-topic for the channel.
---
