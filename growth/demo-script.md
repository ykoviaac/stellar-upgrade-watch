> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# Demo Video Script — Stellar Upgrade Watch (target 2:30, hard cap 3:00)

Placeholders: [APP_URL], [ENDPOINT_FOR_DEMO], [TESTNET_TX_HASH_1..3] — [CONFIRM WITH BUILDER] that the exact screens below exist. Record at 1080p, browser zoom 125%, one take per scene.

## Pre-record OpSec checklist (do this first)
- [ ] **Never show** private Stellar/Solana receiving addresses, seed phrases, secret keys, API keys, `.env` files, or wallet extension popups with full addresses.
- [ ] Use a throwaway *paying* wallet with a tiny balance; hide/blur the sender address; pause video on checkout scenes only on the **payment-pending/confirmed** states.
- [ ] Show the payment address only as the app's per-order deposit address if Builder generates one per order (confirm it's not the main payout address). Otherwise crop/blur it.
- [ ] Close password managers, Slack/Telegram DMs, notification banners; use a clean browser profile; Do Not Disturb on.
- [ ] Terminal: `clear`, no shell history with keys, prompt shortened (`PS1='$ '`), no env var dumps.
- [ ] Use a *public* demo endpoint (public Testnet RPC or a provider's free endpoint with no key in the URL). If the URL includes an API key, don't show it.
- [ ] Review the finished video frame-by-frame at 0.5x scrubbing for addresses/keys before uploading.

## Timeline

| Time | Scene | On screen | Voiceover |
|---|---|---|---|
| 0:00–0:25 | **1. The 2026 upgrade pain** | Simple slide or browser tab on SDF's Bell guide; overlay list: P25 Jan 22 · P26 May 6 · P27 Jul 8 · P28 Sep 16 · P29 Oct 1 · P30 Nov 23. Highlight guide line "an older SDK may fail to decode Protocol 30 ledgers". Then Stellar docs snippet: RPC retention default 120,960 ledgers ≈ 7 days; Horizon "nearing end-of-life". | "Stellar shipped six mainnet protocol upgrades in 2026. The last one, Protocol 30, changed the ledger header format — older SDKs and indexers could fail to decode ledgers. Meanwhile RPC only keeps about seven days of events by default, and Horizon is on its way out. If your infra drifts or stalls, you find out from your users." |
| 0:25–1:05 | **2. Instant /check** | Open [APP_URL]. Type/paste [ENDPOINT_FOR_DEMO] in the /check box → click **Run Free /check**. Show result card: protocol version vs. network, "P30-compatible: ✅/⚠️", ledger lag (e.g. N ledgers / s), retention window + oldest ledger, Horizon-vs-RPC note. Then paste a *deliberately stale* endpoint (e.g. an old Testnet node / lagging provider — [CONFIRM WITH BUILDER] which) to show a red warning. | "This is Stellar Upgrade Watch. Paste any RPC, Horizon or indexer endpoint — no signup. In a second you get the protocol version against the network, whether the release is P30-compatible, how many ledgers it's lagging, and how much event history it still retains. Here's a healthy node… and here's one that's behind." |
| 1:05–1:40 | **3. Canary alert fires** | Show alert setup: pick Telegram *or* Discord *or* webhook, set threshold (lag > X ledgers, protocol drift, retention < Y days). Trigger the canary (Builder's demo switch / simulated lagging endpoint — [CONFIRM WITH BUILDER]). Cut to the Telegram/Discord message arriving (blur chat list/other contacts) or webhook.site payload. | "Now the part that saves you at 2 a.m. I set a lag threshold and point it at a stale endpoint. The canary fires — here's the Telegram alert: which endpoint, what drifted, and the expected release. Same payload goes to Discord or any webhook. Every new account gets a 14-day alert trial." |
| 1:40–2:10 | **4. Self-serve crypto pass** | Pricing table: Starter $49 / Team $149 / Protocol $399 / Readiness Report $299. Click **Starter** → choose Solana USDC *or* Stellar USDC/XLM → show pending payment state → send from throwaway wallet (sender blurred) → "Payment confirmed — pass active until [DATE]". Show dashboard "30 days remaining". | "Upgrading is self-serve. Pick a 30-day pass, pay in Solana USDT or USDC, or Stellar USDC or XLM. No card, no auto-rebill. The app watches the chain, confirms the payment, and the pass is live in under a minute." |
| 2:10–2:35 | **5. Close** | Split: terminal showing `curl [APP_URL]/check?... ` JSON ([CONFIRM ROUTE]) + explorer tab with [TESTNET_TX_HASH_1..3]; then end card: "Free /check → [APP_URL]/check · Source (MIT) → [GITHUB_REPO_URL]". | "For Full Orbit, the Stellar-side proof is three Testnet transactions — here they are on the explorer. Behind it is a real recurring product. Try the free check on your own endpoint — source is MIT, AI assistance disclosed in the README. Thanks." |

## Shot list for the terminal (keep to ~10 seconds)
```bash
clear
curl -s "[APP_URL]/check?endpoint=[ENDPOINT_FOR_DEMO]" | jq .   # [CONFIRM WITH BUILDER: route + params]
```
Open each tx hash in a Testnet explorer tab: [TESTNET_TX_HASH_1], [TESTNET_TX_HASH_2], [TESTNET_TX_HASH_3].

## Delivery notes
- Total word count of the voiceover ≈ 340 words ≈ 2:20 at a calm pace. Trim scene 1 first if over 3:00.
- Upload as unlisted/public to YouTube or Loom → [DEMO_VIDEO_URL]. Add captions.
- Do not claim "P30 upcoming"; P30 has been live on Mainnet since Nov 23, 2026. If SDF announces P31 before recording, add one line + the [NEXT_UPGRADE_DATE_UTC] countdown.
