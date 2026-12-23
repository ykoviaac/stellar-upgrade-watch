# Stellar Upgrade Watch

**Live production:** [https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)

**Protocol-upgrade readiness checker, 7-day RPC event-retention gap detector, canary alert engine, and self-serve crypto-paid SaaS** for Stellar RPC, Horizon, and Soroban indexers.

Built for **Stellar Hacks: Full Orbit (Dec 2026)**. The permanent judged deployment is live at **[https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)**.

---

## Live Deployment

### Netlify Functions v2 (production)

The public app is deployed on **Netlify**:

- Static frontend from `public/`
- `/api/*` served by **Netlify Functions v2** (`netlify/functions/api.mjs`)
- The function adapter reuses the Cloudflare Worker handler in `worker/src/index.js`

Netlify's function runtime is **stateless**. Demo orders and payment-replay checks therefore use an **in-memory store** that lives only for the lifetime of a warm function instance and is not shared across instances. Order lookup and replay protection on the live Netlify demo are best-effort.

Try it now:

- App: [https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)
- Health: [https://stellar-upgrade-watch.netlify.app/api/health](https://stellar-upgrade-watch.netlify.app/api/health)
- Plans: [https://stellar-upgrade-watch.netlify.app/api/plans](https://stellar-upgrade-watch.netlify.app/api/plans)

### Cloudflare Workers + KV (optional, durable)

The same API can be deployed on **Cloudflare Workers** with **Cloudflare KV** (`WATCH_KV` in `worker/wrangler.toml`). That path provides **durable KV persistence** for orders, replay protection, and the last canary run, plus the **15-minute Cron** canary trigger.

Receiving addresses stay as placeholders in the repository (`<SOLANA_PUBLIC_ADDRESS>`, `<STELLAR_PUBLIC_ADDRESS>`). Configure real addresses privately through host environment variables before a paid production checkout.

---

## Why Stellar Upgrade Watch?

When Stellar upgrades protocol versions (e.g., **Protocol 30**) or an RPC node silently truncates its event retention window below 7 days (`120,960` ledgers at ~5s/ledger), downstream Soroban indexers, wallets, and DeFi backends lose events or fail XDR decoding.

Stellar Upgrade Watch solves this in one lightweight stack:
- **Instant `/check` Readiness Engine:** Auto-detects Stellar RPC, Horizon, or custom Soroban indexers; checks protocol version vs target (P30), ledger lag, **7-day RPC event-retention gap detection**, optional Soroban contract ID probes, and SDK/XDR readiness checks.
- **Release & Governance Watcher (`/api/releases`):** Tracks `stellar/stellar-core` and `stellar/stellar-rpc` releases and protocol upgrade vote dates with graceful fallback.
- **Scheduled Ingestion Canary & Alerts:** 15-minute Cloudflare Cron trigger + alert dispatcher for **Telegram**, **Discord**, and **HMAC-SHA256 signed Webhooks** (with `dryRun: true` test mode).
- **Self-Serve 30-Day Prepaid Crypto Checkout + x402:** Accepts **Solana USDT (default)**, **Solana USDC**, **Stellar USDC**, and **Stellar XLM**, verifies on-chain with KV replay protection, and issues Web Crypto HMAC-SHA256 signed 30-day license tokens. Includes an optional **HTTP 402 (`x402`)** pay-per-check endpoint (`$0.05`/audit).

---

## Architecture

```
stellar-upgrade-watch/
├── config/plans.json            # Plans ($49/$149/$399/mo + $299 report) & verified token mints/issuers
├── public/                      # Static frontend (zero build step)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── netlify.toml                 # Netlify publish dir, Functions v2, /api/* redirects
├── netlify/functions/api.mjs    # Netlify Functions v2 adapter + in-memory KV for the live demo
├── worker/                      # Cloudflare Worker API + 15-min Cron canary
│   ├── wrangler.toml            # KV + Cron + placeholder receiving addresses ONLY
│   └── src/
│       ├── index.js             # Router + CORS + scheduled() cron handler
│       ├── checker.js           # RPC / Horizon / Indexer readiness & 7-day retention engine
│       ├── releases.js          # stellar-core / stellar-rpc release & governance watcher
│       ├── alerts.js            # Telegram, Discord, and signed Webhook canary dispatcher
│       ├── payments.js          # Solana SPL + Stellar Horizon verifier, KV replay guard, HMAC tokens
│       └── x402.js              # HTTP 402 Payment Required pay-per-check handler
├── scripts/
│   ├── smoke.mjs                # Offline Worker route smoke suite
│   ├── check-testnet.mjs        # Live Stellar Testnet RPC + Horizon readiness check
│   └── testnet-proof.mjs        # Ephemeral Friendbot Testnet proof transaction
├── tests/                       # Node native test runner suite (12 tests)
└── .github/workflows/ci.yml     # GitHub Actions CI (syntax, tests, smoke, secret/placeholder audit)
```

---

## Quickstart (Local)

Requires **Node.js 22+**.

```bash
npm install
npm run lint:syntax
npm test
npm run smoke
npm run check:testnet
```

Optional live Testnet proof transaction (ephemeral Friendbot keypair; secret key is never persisted or logged):

```bash
npm run testnet:proof
```

---

## API Reference

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Service health & configured target protocol version |
| `GET /api/plans` | Pricing plans, supported tokens, and x402 metadata |
| `GET /api/check?url=...&contracts=...` | Instant protocol, lag, 7-day retention, and XDR readiness audit (also `POST /api/check`) |
| `GET /api/x402/check?url=...` | Pay-per-check endpoint returning `402 Payment Required` (`X-Payment-Required`) when unpaid, or `200 OK` with valid Bearer license / `X-PAYMENT` proof |
| `GET /api/releases` | Latest `stellar/stellar-core` & `stellar/stellar-rpc` releases + upgrade vote schedule |
| `POST /api/alerts/test` | Dry-run or live alert payload test for `telegram`, `discord`, or `webhook` |
| `POST /api/canary/run` | Run canary checks across target list and trigger alerts on degraded endpoints |
| `POST /api/orders` | Create a crypto checkout order (unique cent tag on Solana; `<ORDER_ID>` memo on Stellar) |
| `POST /api/verify` | Verify on-chain payment, record tx hash in KV to block replay, and return signed 30-day license token |

On the live Netlify deployment, these routes are available at `https://stellar-upgrade-watch.netlify.app/api/...`.

---

## Pricing & Payment Tokens

- **Starter — $49 / 30 days:** 1 monitored endpoint + 15-min canary alerts + 7-day retention gap detection.
- **Team — $149 / 30 days:** 5 targets, GitHub Actions CI gate, replay continuity checks, protocol vote alerts.
- **Protocol — $399 / 30 days:** 15 targets (Mainnet + Testnet) + monthly Upgrade Readiness Report + signed webhooks.
- **Upgrade Readiness Report — $299 one-off:** Deep audit for up to 10 endpoints & contracts.
- **x402 Pay-Per-Check — $0.05 / check:** Instant metered check via `GET /api/x402/check`.

Supported checkout tokens (in display order):
1. **Solana `USDT` (Default)** — Mint `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` (6 decimals, unique cent tag, `<SOLANA_PUBLIC_ADDRESS>`)
2. **Solana `USDC`** — Mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals, unique cent tag, `<SOLANA_PUBLIC_ADDRESS>`)
3. **Stellar `USDC`** — Issuer `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` (7 decimals, `<ORDER_ID>` memo, `<STELLAR_PUBLIC_ADDRESS>`)
4. **Stellar `XLM` (Native)** — 7 decimals, 15-min locked quote + `<ORDER_ID>` memo, `<STELLAR_PUBLIC_ADDRESS>`

> **Security Note:** All receiving addresses in this repository are placeholders only (`<SOLANA_PUBLIC_ADDRESS>`, `<STELLAR_PUBLIC_ADDRESS>`). Configure real addresses privately via Netlify or Cloudflare Worker environment variables before enabling paid production checkout.

---

## Live Stellar Testnet Verification (Dec 22, 2026)

### 1. Live `npm run check:testnet` Output

```text
========================================
Endpoint : https://soroban-testnet.stellar.org
Type     : RPC | Severity: READY | Score: 100/100 | Latency: 156ms
Protocol : P30 (Core Supported: P30, Target: P30)
Ledger   : #6394800 (Lag: 0)
Retention: HEALTHY (120,960 ledgers, 100% of 7-day 120,960 target)
Versions : {"rpc":"30.0.1-6b6ec60c8bde5a93984b6290065d3882d384b25d","captiveCore":"stellar-core 30.0.0 (0e49751aa9ddf892302cca02cea7f3f5d97df9f1)","commitHash":"6b6ec60c8bde5a93984b6290065d3882d384b25d"}
  [PASS] RPC Node Health: RPC reports healthy at ledger 6394800.
  [PASS] Protocol Upgrade Readiness (Target P30): Running Protocol 30 (meets/exceeds target P30).
  [PASS] 7-Day RPC Event Retention Window: Retains 120,960 ledgers (~7 days, 100% of 7-day 120,960-ledger target).
  [PASS] Latest Ledger Freshness: Latest ledger 6394800 closed 3s ago (~0 ledger lag).

========================================
Endpoint : https://horizon-testnet.stellar.org
Type     : HORIZON | Severity: READY | Score: 100/100 | Latency: 720ms
Protocol : P30 (Core Supported: P30, Target: P30)
Ledger   : #6394800 (Lag: 0)
Retention: HEALTHY (6,394,673 ledgers, 100% of 7-day 120,960 target)
Versions : {"horizon":"30.0.1-6f7cff3903be1df4fb980a12910a1313c5d7d8dd","core":"stellar-core 30.1.0 (2b586085c05cb4b8624c044ae3207d4a90245c1d)"}
  [PASS] Protocol Upgrade Readiness (Target P30): Horizon current_protocol_version=30, core_supported_protocol_version=30 (target P30).
  [PASS] Horizon Ingestion Lag (Core vs History): history_latest_ledger=6394800, core_latest_ledger=6394800 (lag: 0 ledger(s)).
  [PASS] Horizon Historical Ledger Coverage: history_elder_ledger=128 through 6394800 (6,394,673 ledgers retained).
```

### 2. Verified Ephemeral Stellar Testnet Proof Transaction

Generated via `npm run testnet:proof` using an ephemeral Friendbot-funded Testnet keypair ($0 real funds; secret key never persisted or logged) anchoring the SHA-256 readiness report digest via `manageData`:

- **Ephemeral Testnet Account:** `GAFKQEPPLRUDFMSJJNRYWYXKF7TVANIQVQHEILHOZGUZV3PGRI2GH2IT`
- **Verified Testnet Tx Hash:** [`08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4`](https://stellar.expert/explorer/testnet/tx/08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4)
- **Ledger:** `6394803` (`successful: true`, Memo: `SUW:P30-CHECK`)
- **Check Digest (SHA-256):** `fca92480c449327f25701b54390b0f71ebeaaa241a4183063d5732b35559560a`
- **Stellar Expert Testnet Link:** [https://stellar.expert/explorer/testnet/tx/08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4](https://stellar.expert/explorer/testnet/tx/08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4)

---

## Automated Test Results (`npm test` & `npm run smoke`)

```text
✔ alert payload builders format Telegram, Discord, and signed Webhook payloads
✔ runCanarySuite triggers alerts only for degraded targets
✔ release watcher parses protocol versions and gracefully falls back on API error
✔ evaluateRetentionWindow flags HEALTHY, PARTIAL_RETENTION, and GAP_DETECTED
✔ validateContractId accepts 56-char C... StrKeys and rejects invalid values
✔ checkEndpoint scores healthy P30 RPC with full 7-day retention as READY (100)
✔ checkEndpoint flags CRITICAL on behind-protocol RPC with 7-day retention gap
✔ checkEndpoint detects Horizon ingestion lag and protocol readiness
✔ token display order defaults to Solana USDT followed by Solana USDC, Stellar USDC, Stellar XLM
✔ Solana USDT payment verification issues 30-day HMAC license and blocks replay via KV
✔ Stellar USDC memo payment verification succeeds on matching memo, issuer, and amount
✔ x402 endpoint returns 402 Payment Required when unpaid and 200 OK with valid Bearer license
ℹ tests 12 | pass 12 | fail 0

Worker smoke tests PASSED (6/6 routes verified).
```

---

## AI Assistance Disclosure

AI coding tools were used to accelerate development, testing, and documentation. All architecture, verification, and live deployments were reviewed and tested end-to-end.

---

## License

MIT License — see [LICENSE](./LICENSE).
