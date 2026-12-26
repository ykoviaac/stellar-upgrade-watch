# Stellar Upgrade Watch (v2)

**Protocol-upgrade readiness checker, 7-day Soroban RPC event-retention gap detector, live Mainnet & Testnet infrastructure scorecard, Soroban Testnet Readiness Registry, reusable GitHub Action CI gate, and Stellar-first crypto-paid SaaS for Stellar RPC, Horizon, and Soroban indexers.**

- **Live Web App & API:** [https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)
- **Soroban Testnet Readiness Registry Contract:** [`CCEHCBP7AMDHTZ47UALULNEFU46SL2GUUXQYSJVCMURTVI7GQLNOUNLX`](https://stellar.expert/explorer/testnet/contract/CCEHCBP7AMDHTZ47UALULNEFU46SL2GUUXQYSJVCMURTVI7GQLNOUNLX)
- **One-Command Judge Verifier:** `npm run verify:onchain` (zero external npm dependencies; verifies all 15 on-chain Testnet txs + live Mainnet & Testnet endpoints)

---

## How to run

Judges can use the live app or run the full UI and API locally with one command. No secrets are required for local development.

- **Live app:** [https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)

### Prerequisites

- **Node.js 22+** and **npm**
- **git** (to clone the repository)
- Optional: **Rust + Cargo** with the `wasm32v1-none` target, only if you want to run the Soroban contract tests (`cd contracts/readiness-registry && cargo test`)

### Clone and install

```bash
git clone https://github.com/ykoviaac/stellar-upgrade-watch.git
cd stellar-upgrade-watch
npm ci
```

### Environment variables

All variables below are **optional locally**. The local server uses in-memory KV and built-in defaults, so judges can start the app with no `.env` file and no secrets. Never commit real secrets, private keys, or live receiving addresses.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8888` | Local HTTP port for `npm run dev` |
| `TARGET_PROTOCOL_VERSION` | `30` | Protocol version used by health, check, scorecard, and canary routes |
| `ALLOWED_ORIGIN` | `*` | CORS `Access-Control-Allow-Origin` value |
| `DEFAULT_CANARY_TARGETS` | `https://soroban-testnet.stellar.org,https://horizon-testnet.stellar.org` | Comma-separated canary probe URLs |
| `STELLAR_PUBLIC_ADDRESS` | `<STELLAR_PUBLIC_ADDRESS>` | Public Stellar receiving address shown at checkout |
| `SOLANA_PUBLIC_ADDRESS` | `<SOLANA_PUBLIC_ADDRESS>` | Public Solana receiving address shown at checkout |
| `SIGNING_SECRET` | `dev-local-signing-secret-change-in-prod` | HMAC secret for 30-day license tokens (min 16 characters) |
| `ALERT_WEBHOOK_SECRET` | unset | Optional HMAC secret for outbound webhook alerts |
| `ALERT_CHANNEL` | `webhook` | Canary alert channel (`webhook`, `telegram`, or `discord`) |
| `ALERT_TARGET_URL` | unset | Webhook or Discord URL; canary stays in dry-run when unset |
| `TELEGRAM_CHAT_ID` | unset | Telegram chat id for canary alerts |
| `ALLOW_TEST_X402_PROOF` | unset | Set to `true` only to accept test x402 payment proofs |

### One-command local start

```bash
npm run dev
```

This starts [http://localhost:8888](http://localhost:8888), serving the static UI from `public/` and routing `/api/*` to the Worker handler. Override the port with `PORT=3000 npm run dev`.

```bash
curl -s http://localhost:8888/api/health
curl -s http://localhost:8888/api/scorecard
curl -s "http://localhost:8888/api/check?url=https://soroban-testnet.stellar.org"
```

### One-command verification

Run `./scripts/verify.sh` or `npm run verify` to execute syntax checks, unit tests, and live on-chain verification.
The live run writes [`run.json`](run.json).

### Verify

```bash
npm run lint:syntax
npm test
npm run smoke
npm run verify:onchain
npm run gate
cd contracts/readiness-registry && cargo test
```

---

## What's New in v2

1. **Deployed Soroban Testnet Readiness Registry (`contracts/readiness-registry/`):**
   - Rust Soroban smart contract (`soroban-sdk 30.1.0`) with `record_attestation`, `get_latest`, and `get_count`, persistent TTL management, auth enforcement, and Soroban event emission.
   - Deployed live on Stellar Testnet with **6 anchored live Mainnet & Testnet readiness attestations** (`get_count() == 6`).
2. **Live Mainnet & Testnet Public Infrastructure Scorecard (`GET /api/scorecard` + homepage table):**
   - Probes 6 real public Stellar Mainnet & Testnet RPC/Horizon endpoints in parallel with timeout guards, returning Protocol 30 readiness, score, ledger lag, 7-day retention health, and links to anchored on-chain proofs.
3. **Reusable GitHub Action CI Readiness Gate (`action.yml` + `scripts/readiness-gate.mjs`):**
   - Drop `uses: ykoviaac/stellar-upgrade-watch@main` into any repo to fail CI if Stellar RPC or Horizon nodes drift behind Protocol 30, lag, or lose 7-day Soroban event retention.
4. **Zero-Dependency On-Chain Verifier (`npm run verify:onchain`):**
   - Independently verifies the Soroban contract upload/deploy txs, all 6 anchored attestation txs, the v1 `manageData` proof tx, and live Mainnet + Testnet RPC/Horizon health in one command.
5. **Stellar-First Checkout & HTTP 402 (x402):**
   - **Stellar USDC** (Order ID memo) and **Stellar XLM** (15-min live quote) are presented first across `/api/plans`, `/api/orders`, `/api/x402/check`, and the checkout UI, with Solana USDT/USDC as multi-chain fallbacks.

---

## Quickstart & Verification

```bash
npm ci
npm run lint:syntax      # 18 JS/MJS files syntax check
npm test                 # 17/17 unit & integration tests
npm run smoke            # 9/9 API route smoke tests
npm run verify:onchain   # 15/15 live Soroban Testnet tx + Mainnet/Testnet verifier
npm run gate             # Live CI Readiness Gate against Mainnet Horizon & Soroban RPC
```

Run the Soroban Rust contract unit tests:

```bash
cd contracts/readiness-registry
cargo test               # 4/4 Rust Soroban unit tests
```

---

## GitHub Action CI Readiness Gate

Add to `.github/workflows/stellar-readiness.yml` (see `.github/workflows/readiness-gate-example.yml`):

```yaml
- name: Stellar Protocol Upgrade Readiness Gate
  uses: ykoviaac/stellar-upgrade-watch@main
  with:
    urls: "https://horizon.stellar.org,https://mainnet.sorobanrpc.com,https://soroban-testnet.stellar.org"
    target-protocol: "30"
    min-score: "90"
    max-lag: "15"
    require-retention-healthy: "true"
```

Or run the CLI directly:

```bash
node scripts/readiness-gate.mjs \
  --urls "https://horizon.stellar.org,https://mainnet.sorobanrpc.com" \
  --target-protocol 30 \
  --min-score 90 \
  --max-lag 15 \
  --require-retention-healthy true
```

---

## Verified Soroban Testnet Readiness Registry (Dec 23, 2026)

- **Contract ID:** [`CCEHCBP7AMDHTZ47UALULNEFU46SL2GUUXQYSJVCMURTVI7GQLNOUNLX`](https://stellar.expert/explorer/testnet/contract/CCEHCBP7AMDHTZ47UALULNEFU46SL2GUUXQYSJVCMURTVI7GQLNOUNLX)
- **WASM Upload Tx (ledger 6411994):** [`31464b8441b48a59bff0657882c6531b9fd6fcb1b66dc2b400436702891cfd07`](https://stellar.expert/explorer/testnet/tx/31464b8441b48a59bff0657882c6531b9fd6fcb1b66dc2b400436702891cfd07)
- **Contract Deploy Tx (ledger 6411995):** [`2960fd2bc57e10dc6d1acb69b0e74c48780ea83319d50f8326d2d9aa8db1234f`](https://stellar.expert/explorer/testnet/tx/2960fd2bc57e10dc6d1acb69b0e74c48780ea83319d50f8326d2d9aa8db1234f)
- **v1 `manageData` Proof Tx (ledger 6394803):** [`08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4`](https://stellar.expert/explorer/testnet/tx/08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4)

| # | Endpoint ID | Network | Endpoint URL | Protocol | Score | Retention | Verified Testnet Tx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `hz_main` | Mainnet | `https://horizon.stellar.org` | P30 | 100/100 | HEALTHY | [`8045ec60…`](https://stellar.expert/explorer/testnet/tx/8045ec602da45807282bc9ddd85827c7a4de2a78564b3ee9e32b892f973fee1c) |
| 2 | `hz_test` | Testnet | `https://horizon-testnet.stellar.org` | P30 | 100/100 | HEALTHY | [`c2a0f71e…`](https://stellar.expert/explorer/testnet/tx/c2a0f71ef97e838cd698c0bfa4e835b8efb36a28d57fbbe0f8c0b6b4c6e04fc8) |
| 3 | `rpc_test` | Testnet | `https://soroban-testnet.stellar.org` | P30 | 100/100 | HEALTHY | [`291ed11a…`](https://stellar.expert/explorer/testnet/tx/291ed11a50171c164c9fd72510ea0baad22331385554fc8a3f2454f21c751a02) |
| 4 | `rpc_main` | Mainnet | `https://mainnet.sorobanrpc.com` | P30 | 100/100 | HEALTHY | [`0828558f…`](https://stellar.expert/explorer/testnet/tx/0828558fd3c5b4112ccfa01e37f6107f26fef9f6c3c2b0b029c138ddeb2124b2) |
| 5 | `rpc_lght` | Mainnet | `https://rpc.lightsail.network` | P30 | 100/100 | HEALTHY | [`fca2ebe5…`](https://stellar.expert/explorer/testnet/tx/fca2ebe58ea2579a82a57db29f6a445f597b088073dca77325615d04e3500feb) |
| 6 | `rpc_ankr` | Mainnet | `https://rpc.ankr.com/stellar_soroban` | P30 | 100/100 | HEALTHY | [`7ab4bbae…`](https://stellar.expert/explorer/testnet/tx/7ab4bbaef39d904d0ad6f5e844a1fc75b7d50ce52fd20df1bcc556a1096db861) |

---

## API Routes

| Route | Description |
| --- | --- |
| `GET /api/health` | Service health & version |
| `GET /api/scorecard` | Live parallel readiness scorecard across 6 public Mainnet & Testnet endpoints + Soroban Registry metadata |
| `GET /api/registry` | Full public manifest of the deployed Soroban Testnet Readiness Registry & anchored tx hashes |
| `GET / POST /api/check?url=...` | Instant protocol-upgrade, lag, 7-day retention, and XDR readiness audit for any Stellar RPC or Horizon URL |
| `GET /api/x402/check?url=...` | HTTP 402 pay-per-check endpoint (Stellar USDC primary, Solana USDT fallback) |
| `GET /api/releases` | Live `stellar/stellar-core` and `stellar/stellar-rpc` GitHub release & governance tracker |
| `POST /api/alerts/test` | Dry-run or live Telegram, Discord, and HMAC-signed Webhook alert builder |
| `POST /api/canary/run` | Multi-target canary suite runner |
| `GET /api/plans` | Self-serve 30-day prepaid plans & Stellar-first payment tokens |
| `POST /api/orders` | Create a checkout order (defaults to `stellar-usdc`) |
| `POST /api/verify` | Verify on-chain payment, block tx replay in KV, and issue HMAC-signed 30-day license token |

---

## Architecture & Hosting

- **Static UI + Serverless API:** Hosted on Netlify (`public/` + `netlify/functions/api.mjs` wrapping `worker/src/index.js`) and deployable identically to Cloudflare Workers (`worker/wrangler.toml`) for persistent KV & 15-minute cron triggers.
- **Security:** No private keys or live receiving addresses are stored in git. CI enforces a regex scan against Stellar `S...` secret keys and verifies `<STELLAR_PUBLIC_ADDRESS>` / `<SOLANA_PUBLIC_ADDRESS>` placeholders remain intact.

## AI-Assistance Disclosure

Built with AI coding assistance (Grok Bot) for scaffolding, test generation, Soroban Rust contract drafting, and documentation; all architecture, protocol checks, on-chain deployments, and live endpoint verifications were executed and verified end-to-end.
