# Judge Verification Guide — Stellar Upgrade Watch v3

Verify every claim in **under 30 seconds** — no wallet, no API keys, no mock data.

## 1. One-Command Independent Verification (Live Chain + SEP-55)

```bash
npm ci
npm run verify:onchain
```

This independently queries **Stellar Mainnet** and **Stellar Testnet** (Horizon + Soroban RPC), verifies all **32 live on-chain & infrastructure checks**, confirms the **SEP-55 byte-for-byte WASM SHA-256 match**, checks all **5 live Mainnet upgradeable Soroban WASM contracts**, and writes a fresh machine-readable receipt to `run.json`.

## 2. Full Test Suite (161 Tests: 107 JS + 54 Rust)

```bash
npm test
(cd contracts/readiness-registry && cargo test)
(cd contracts/upgrade-demo && cargo test)
```

- **JavaScript / Worker / Verifier / Watcher / x402:** 107 passing tests (`>92%` line coverage), including `429` transient retry and Mainnet Soroban RPC failover.
- **Soroban Rust (`readiness-registry` v2.0.0 + `upgrade-demo`):** 54 passing tests covering auth enforcement, monotonic ledger/timestamp invariants, bounded history slicing, and upgrade chains.

## 3. Live On-Chain Proof Anchors (Stellar Testnet)

| Artifact | Value / Link |
|---|---|
| **`ReadinessRegistry` v2.0.0 Contract** | [`CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3`](https://stellar.expert/explorer/testnet/contract/CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3) |
| **SEP-55 Reproducible WASM SHA-256** | `1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1` (`20,251` bytes, exact match against `contracts/readiness-registry/build-manifest.json`) |
| **Live Detected v1 → v2 Upgrade Canary** | [`CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN`](https://stellar.expert/explorer/testnet/contract/CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN) |
| **In-Place WASM Upgrade Tx (v1 → v2)** | [`2a84800d0fcbe22b…`](https://stellar.expert/explorer/testnet/tx/2a84800d0fcbe22ba3fb74c2d505b3c0044ced220b5cd8c5f3520d2c6a279452) (`2a4601ca…` → `fbb7432f…`, Ledger `6473375`) |
| **On-Chain Upgrade Attestation Tx** | [`c5814efe93949c37…`](https://stellar.expert/explorer/testnet/tx/c5814efe93949c3744c864caeb43886077ae4972f6c9f4d307b3daf2ce2e0e1c) (permanently recorded in `ReadinessRegistry`, Ledger `6473376`) |
| **Full Proof Bundle** | `evidence/v3-onchain-proof.json` & `run.json` |

## Live on Stellar Mainnet

`ReadinessRegistry` is live on Stellar Mainnet with the same SEP-55 WASM (`1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1`, `20,251` bytes), restricted mode, and 1 real Protocol 30 attestation.

| Artifact | Value / Link |
|---|---|
| **Mainnet `ReadinessRegistry` Contract** | [`CDPQPQJ7X5TUNTSLE5FJF3PJNDLBYJ3T2YRD3WIB4BTF3J2YHGJC2HLJ`](https://stellar.expert/explorer/public/contract/CDPQPQJ7X5TUNTSLE5FJF3PJNDLBYJ3T2YRD3WIB4BTF3J2YHGJC2HLJ) |
| **Mainnet Protocol 30 Attestation Tx** | [`b043857446469cc9…`](https://stellar.expert/explorer/public/tx/b043857446469cc98d478a99e9c7116a2d4f3ff7a2fdfbcbe2c510914bfe4528) (Ledger `66252066`) |
| **Mainnet Proof Bundle** | `evidence/mainnet-proof.json` |

## 4. Monitored Live Mainnet Upgradeable Soroban WASM Contracts (Zero SACs)

| Protocol | Contract ID | Category |
|---|---|---|
| **Soroswap Factory** | [`CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2`](https://stellar.expert/explorer/public/contract/CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2) | Mainnet DeFi DEX |
| **Soroswap Router** | [`CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH`](https://stellar.expert/explorer/public/contract/CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH) | Mainnet DeFi DEX |
| **Blend Backstop v2** | [`CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7`](https://stellar.expert/explorer/public/contract/CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7) | Mainnet DeFi Lending |
| **Aquarius AMM Router** | [`CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK`](https://stellar.expert/explorer/public/contract/CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK) | Mainnet DeFi AMM |
| **Reflector Price Oracle** | [`CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M`](https://stellar.expert/explorer/public/contract/CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M) | Mainnet Oracle |

## 5. One-Click Browser Walkthrough (No Wallet Required)

Open the live web app and click **Run One-Click Judge Walkthrough** to verify live Protocol 30 readiness across 6 Mainnet/Testnet endpoints, live Mainnet WASM hashes, the detected Testnet v1 → v2 upgrade diff, and the SEP-55 on-chain registry receipt in one pass.
