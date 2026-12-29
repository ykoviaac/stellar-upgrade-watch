# Stellar Upgrade Watch (v3)

**Protocol-upgrade readiness checker, 7-day Soroban RPC event-retention gap detector, live Mainnet & Testnet Soroban WASM-hash upgrade watcher, SEP-55 verified Soroban ReadinessRegistry v2.0.0, reusable GitHub Action CI gate, and Stellar-first crypto-paid SaaS for Stellar RPC, Horizon, and Soroban indexers.**

- **Live Web App & API:** [https://stellar-upgrade-watch.netlify.app](https://stellar-upgrade-watch.netlify.app)
- **Soroban Testnet `ReadinessRegistry` v2.0.0:** [`CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3`](https://stellar.expert/explorer/testnet/contract/CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3)
- **Live on Stellar Mainnet:** [`CDPQPQJ7X5TUNTSLE5FJF3PJNDLBYJ3T2YRD3WIB4BTF3J2YHGJC2HLJ`](https://stellar.expert/explorer/public/contract/CDPQPQJ7X5TUNTSLE5FJF3PJNDLBYJ3T2YRD3WIB4BTF3J2YHGJC2HLJ) · [Protocol 30 attestation tx](https://stellar.expert/explorer/public/tx/b043857446469cc98d478a99e9c7116a2d4f3ff7a2fdfbcbe2c510914bfe4528)
- **SEP-55 Reproducible WASM SHA-256 (100% byte-for-byte chain match):** `1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1` (`20,251` bytes)
- **Live Detected v1 → v2 Upgrade Canary:** [`CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN`](https://stellar.expert/explorer/testnet/contract/CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN) · [Upgrade Tx](https://stellar.expert/explorer/testnet/tx/2a84800d0fcbe22ba3fb74c2d505b3c0044ced220b5cd8c5f3520d2c6a279452) · [On-Chain `record_contract_upgrade` Tx](https://stellar.expert/explorer/testnet/tx/c5814efe93949c3744c864caeb43886077ae4972f6c9f4d307b3daf2ce2e0e1c)
- **One-Command Judge Verifier:** `npm run verify:onchain` (verifies **32/32** live checks: all on-chain Testnet txs, SEP-55 byte-for-byte WASM match, live v1→v2 upgrade proof, 5 live Mainnet Soroban WASM contracts, 6 Mainnet & Testnet Protocol 30 endpoints, and the live Mainnet registry upload/deploy/init/attestation plus SEP-55 WASM match)

---

## Judging Rubric Verification Matrix (Rubric → Proof Links)

| Criterion | Verified Proof | Direct Link / Command |
| --- | --- | --- |
| **Working Product (30%)** | Live web app with **One-Click Judge Walkthrough (No Wallet Needed)**, live Protocol 30 scorecard across 6 Mainnet & Testnet endpoints, live WASM watcher monitoring **5 Mainnet DeFi/Oracle contracts** (Soroswap Factory, Soroswap Router, Blend Backstop v2, Aquarius AMM Router, Reflector Oracle) + **real detected v1→v2 Testnet upgrade**, daily scheduled live-proof CI workflow, and 1-command **32/32** verifier. | [Live App](https://stellar-upgrade-watch.netlify.app) · [`evidence/v3-onchain-proof.json`](evidence/v3-onchain-proof.json) · [`run.json`](run.json) · [Daily Live CI](.github/workflows/daily-live-proof.yml) · `npm run verify:onchain` |
| **Innovation (25%)** | Soroban `ReadinessRegistry` v2.0.0 with bounded per-endpoint attestation history, strict on-chain validation (score/protocol bounds, monotonic ledger/timestamp, restricted admin/submitter auth), on-chain **Watched-Contract Upgrade Ledger**, live `getLedgerEntries` XDR WASM-hash drift detector, **100% byte-for-byte SEP-55 deterministic WASM match**, and HTTP 402 (x402) Stellar USDC pay-per-check. | [Registry Contract](contracts/readiness-registry/src/lib.rs) · [UpgradeDemo Contract](contracts/upgrade-demo/src/lib.rs) · [Live WASM Watcher](worker/src/upgrades.js) · [SEP-55 Manifest](contracts/readiness-registry/build-manifest.json) · `bash scripts/build-reproducible.sh` |
| **Market Fit (25%)** | Eliminates silent Stellar Protocol 30+ upgrade breaks, 7-day Soroban RPC event-retention gaps (120,960 ledgers), and unannounced Soroban contract WASM upgrades via a reusable GitHub Action CI gate (`action.yml`) and Stellar-first crypto-paid SaaS plans. | [GitHub Action](action.yml) · `npm run gate` · `GET /api/plans` · `GET /api/x402/check` |
| **Code Quality (20%)** | **161/161 passing automated tests** (**107 JS** unit/integration tests at **92.87% line coverage** + **54 Rust** Soroban contract tests across `readiness-registry` and `upgrade-demo`), **9/9** Worker smoke checks, zero-secret CI audit, and deterministic SEP-55 build verification. | `npm run test:coverage` · `npm run smoke` · `cd contracts/readiness-registry && cargo test` · `cd contracts/upgrade-demo && cargo test` |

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
npm run lint:syntax      # 27 JS/MJS files syntax check
npm test                 # 107/107 JS/API/XDR unit & integration tests
npm run test:coverage    # Full JS test suite with line/branch coverage
npm run build            # Production frontend verification
npm run build:wasm       # SEP-55 deterministic Soroban WASM build & SHA-256 manifest
npm run smoke            # 9/9 API route smoke tests
npm run verify:onchain   # 32/32 live Soroban Testnet tx + Mainnet/Testnet verifier
npm run gate             # Live CI Readiness Gate against Mainnet Horizon & Soroban RPC
```

Run the Soroban Rust contract unit tests:

```bash
cd contracts/readiness-registry
cargo test               # 51/51 Rust Soroban unit tests (history, validation, auth, upgrade ledger)
cd ../upgrade-demo && cargo test   # 3/3 Rust canary upgrade tests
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

## Verified Soroban Testnet Readiness Registry v2.0.0 & Live v1 → v2 Upgrade Proof (Dec 27, 2026)

- **Registry Contract ID:** [`CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3`](https://stellar.expert/explorer/testnet/contract/CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3)
- **SEP-55 Deterministic WASM SHA-256:** `1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1` (`20,251` bytes — 100% live on-chain match verified by `npm run verify:onchain`)
- **Registry Upload Tx (ledger 6473361):** [`0ee6ecfffc2fdbfdd6f18899748dc83fa4b0804bd32544ef073ddd2adb3cbafd`](https://stellar.expert/explorer/testnet/tx/0ee6ecfffc2fdbfdd6f18899748dc83fa4b0804bd32544ef073ddd2adb3cbafd)
- **Registry Deploy Tx (ledger 6473362):** [`c78794dfc47e24d195293fd6fbf34e5f6b0f259cb65363927be84fcf2f7b68c6`](https://stellar.expert/explorer/testnet/tx/c78794dfc47e24d195293fd6fbf34e5f6b0f259cb65363927be84fcf2f7b68c6)
- **Registry Init Tx (restricted mode, ledger 6473363):** [`3a3036e8f24596b86c2c35db9c76435290e5be61ec3eaf0b39ef59d1035ef8f9`](https://stellar.expert/explorer/testnet/tx/3a3036e8f24596b86c2c35db9c76435290e5be61ec3eaf0b39ef59d1035ef8f9)
- **UpgradeDemo Canary Contract:** [`CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN`](https://stellar.expert/explorer/testnet/contract/CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN)
  - `v1` WASM SHA-256: `2a4601ca97afc9ebab78673e14f2e38b80504037f411f3022b154282b20f327d` (`version() == 1`)
  - `register_watched_contract` Tx (ledger 6473373): [`04ab6747fef04d21c7cca2b8a609a5a08c46d45a811ab2b2233b68e6aec733d5`](https://stellar.expert/explorer/testnet/tx/04ab6747fef04d21c7cca2b8a609a5a08c46d45a811ab2b2233b68e6aec733d5)
  - `v2` WASM SHA-256: `fbb7432f31f14a980b9bf7f5801dca8182bed19d1fd8d25d234cf0508ac95909` (`version() == 2`)
  - Live In-Place Upgrade Tx (ledger 6473375): [`2a84800d0fcbe22ba3fb74c2d505b3c0044ced220b5cd8c5f3520d2c6a279452`](https://stellar.expert/explorer/testnet/tx/2a84800d0fcbe22ba3fb74c2d505b3c0044ced220b5cd8c5f3520d2c6a279452)
  - On-Chain `record_contract_upgrade` Tx (ledger 6473376): [`c5814efe93949c3744c864caeb43886077ae4972f6c9f4d307b3daf2ce2e0e1c`](https://stellar.expert/explorer/testnet/tx/c5814efe93949c3744c864caeb43886077ae4972f6c9f4d307b3daf2ce2e0e1c)
- **v1 `manageData` Proof Tx (ledger 6394803):** [`08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4`](https://stellar.expert/explorer/testnet/tx/08eba2372e7d9bf85bb25f56b1c0d4050ce18a6d532ac39ce8f341a68deb20f4)

### Anchored Protocol 30 Readiness Attestations (Dec 27, 2026)

| # | Endpoint ID | Network | Endpoint URL | Protocol | Score | Retention | Verified Testnet Tx |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `hz_main` | Mainnet | `https://horizon.stellar.org` | P30 | 100/100 | HEALTHY | [`9d712acb…`](https://stellar.expert/explorer/testnet/tx/9d712acbc367bd7825bcafc75c5123890866a05886c959c00e41697562e0ac77) |
| 2 | `hz_test` | Testnet | `https://horizon-testnet.stellar.org` | P30 | 100/100 | HEALTHY | [`1d67f534…`](https://stellar.expert/explorer/testnet/tx/1d67f534e8d306b60653f968daf9b9d746ff81f5936bfad4f467bb39a6520830) |
| 3 | `rpc_test` | Testnet | `https://soroban-testnet.stellar.org` | P30 | 100/100 | HEALTHY | [`f9906433…`](https://stellar.expert/explorer/testnet/tx/f9906433074ef7ade2aae8827a439d8a53d8b847334c0824cc6f3f166abd858a) |
| 4 | `rpc_main` | Mainnet | `https://mainnet.sorobanrpc.com` | P30 | 100/100 | HEALTHY | [`e58d3125…`](https://stellar.expert/explorer/testnet/tx/e58d3125ed0e335cac12214aeebda2f024ff8954ac1430f13296079ff996817c) |
| 5 | `rpc_lght` | Mainnet | `https://rpc.lightsail.network` | P30 | 100/100 | HEALTHY | [`191b0bc0…`](https://stellar.expert/explorer/testnet/tx/191b0bc00f963cf59503a6a15edfa6d0fb04de7ac860ccff2970a918bc6cd7b4) |
| 6 | `rpc_ankr` | Mainnet | `https://rpc.ankr.com/stellar_soroban` | P30 | 100/100 | HEALTHY | [`3aa28e02…`](https://stellar.expert/explorer/testnet/tx/3aa28e02957f9de052b16eeba1a2e3ce736d15350d7350bf76dde21c49b9bb30) |

### Live Watched Mainnet Soroban WASM Contracts (`/api/upgrades`)

| Protocol | Contract ID (Mainnet) | Verified Live WASM SHA-256 | Explorer |
| --- | --- | --- | --- |
| **Soroswap Factory** | `CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2` | `5db738b05d914812…` | [Stellar Expert](https://stellar.expert/explorer/public/contract/CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2) |
| **Soroswap Router** | `CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH` | `4c3db3ebd2d6a2ab…` | [Stellar Expert](https://stellar.expert/explorer/public/contract/CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH) |
| **Blend Backstop v2** | `CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7` | `c1f4502a757e25c6…` | [Stellar Expert](https://stellar.expert/explorer/public/contract/CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7) |
| **Aquarius AMM Router** | `CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK` | `b369fb31aea78d4b…` | [Stellar Expert](https://stellar.expert/explorer/public/contract/CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK) |
| **Reflector Price Oracle** | `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` | `25fc306065cbb9b0…` | [Stellar Expert](https://stellar.expert/explorer/public/contract/CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M) |

---

## API Routes

| Route | Description |
| --- | --- |
| `GET /api/health` | Service health & version |
| `GET /api/scorecard` | Live parallel readiness scorecard across 6 public Mainnet & Testnet endpoints + Soroban Registry metadata |
| `GET /api/registry` | Full public manifest of the deployed Soroban Testnet Readiness Registry & anchored tx hashes |
| `GET / POST /api/upgrades` | Live Soroban contract executable WASM-hash upgrade watcher via `getLedgerEntries` XDR decoding & `getEvents` |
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
