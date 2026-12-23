> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# GitHub Outreach Templates — Stellar Upgrade Watch

## Etiquette / anti-spam rules (read before using any template)
1. **Only open an issue/PR when you've personally verified a real, current problem in that repo** (e.g. the pinned SDK version is pre-P30, the config points at Horizon only, the endpoint is behind). Link the exact file and line.
2. **One issue per repo, never bulk or scripted.** Max ~3–5 per week, each hand-checked. Never re-ping, never cross-post.
3. Lead with the finding and the fix; the tool is a footnote. If they fix it without ever clicking the link, that's a success.
4. Check CONTRIBUTING.md / issue templates / "no solicitation" notes first; follow them. Prefer repos whose maintainers are active.
5. **Disclose** that you're the author of the tool you mention. No fake urgency — P30 is already live on Mainnet (since Nov 23, 2026); frame as "compatibility/health", not panic.
6. Ykoviaac must approve each actual posting (account: @Jumpman3000J / his GitHub). Nothing here has been sent.

Facts safe to cite (SDF Bell Protocol 30 Upgrade Guide): older SDKs "may fail to decode Protocol 30 ledgers" (CAP-88); Horizon/RPC/Galexie should be on **v30.0.1**, not v30.0.0; consumers of raw ledger data (Galexie, indexers, custom XDR decoders) must update XDR definitions. Horizon: Stellar docs say "nearing end-of-life… will eventually be deprecated in favor of Stellar RPC and Portfolio APIs" (no date). RPC retention: default 120,960 ledgers ≈ 7 days (`history-retention-window`).

---
## Template 1 — Issue: pinned SDK / RPC config lags Protocol 30

**Title:** Pinned Stellar SDK / node version in [FILE_PATH] predates Protocol 30 (CAP-88 ledger header change)

**Body:**
Hi [MAINTAINER] — thanks for maintaining [REPO]. While reading the repo I noticed something that may bite on ledger decoding:

- [FILE_PATH]#L[LINE] pins `[PACKAGE]@[PINNED_VERSION]` (the Protocol 30–compatible release is `[P30_VERSION]` — [CONFIRM from SDK release notes before posting]).
- [CONFIG_FILE_PATH]#L[LINE] points at `[ENDPOINT_OR_IMAGE_TAG]` — [OBSERVED: e.g. "image tag stellar-rpc:v30.0.0 rather than the v30.0.1 patch" / "endpoint reports protocol N, network is on 30"].

**Why it matters:** Mainnet has been on Protocol 30 since Nov 23, 2026. CAP-88 changed the ledger header format (new `StellarValue` types, millisecond close times), and SDF's Bell upgrade guide says an older SDK "may fail to decode Protocol 30 ledgers" and that raw-ledger consumers must update their XDR definitions. Horizon, RPC and Galexie also got v30.0.1 patch releases on Nov 12, which SDF says to install instead of v30.0.0. Symptoms are usually decode/unknown-union-arm errors in ingestion or stale results, not a clean failure.

**Suggested fix:** bump [PACKAGE] to [P30_VERSION] and the node/image to v30.0.1; re-run [TEST_COMMAND].

**Optional:** I built a free checker that reports an endpoint's protocol version, ledger lag and event-retention window: [APP_URL]/check (no signup; there's a paid hosted-alerts tier with a 14-day trial — I'm the author, so take it or leave it). Happy to close this if I've misread your setup.

---
## Template 2 — Issue: Horizon dependency / RPC 7-day retention risk

**Title:** Indexer depends on Horizon and has no alert for the RPC event-retention window

**Body:**
Hi [MAINTAINER] — thanks for [REPO]. Two things I noticed that may be worth a roadmap note (not urgent):

1. **Horizon dependency.** [FILE_PATH]#L[LINE] reads from `[HORIZON_URL_OR_CLIENT]`. Stellar's docs say Horizon is "nearing end-of-life and will eventually be deprecated in favor of Stellar RPC and Portfolio APIs" (it still gets protocol-compat updates, no new features, and no end date is published). There's an official "Migrate from Horizon to RPC" guide if useful.
2. **Event retention.** [FILE_PATH]#L[LINE] uses `getEvents` [OBSERVED: e.g. "with a cursor persisted in X but no staleness check"]. Stellar RPC only retains events for its `history-retention-window` — default 120,960 ledgers (~7 days), operator-configurable. If ingestion is down longer than the window, the gap can't be refilled from RPC. Stellar's own "ingest events" guide recommends running far more often than the window.

**Suggestion:** a small health check that compares the stored cursor ledger to the RPC's oldest retained ledger and alerts (or fails CI/cron) when the gap is under, say, 48 hours. I'd be glad to send a PR for that if you'd like.

**FYI:** I run a free endpoint checker that shows protocol version, ledger lag and retention window for any RPC/Horizon endpoint: [APP_URL]/check (author disclosure: I also sell hosted alerts; a 14-day trial is free, no obligation).

---
## Template 3 — Pull Request: lightweight CI readiness check / health script

**Title:** ci: add optional Stellar endpoint health check (protocol version, ledger lag, retention)

**Description:**
### What
Adds `scripts/stellar-health-check.[sh|js]` and an optional CI job that fails (or warns) when the configured Stellar RPC/Horizon endpoint:
- reports a protocol version lower than the network's,
- is lagging the latest ledger by more than [N] ledgers,
- has a retention window smaller than [N] days for the cursor this project stores.

It uses only standard RPC methods (`getHealth`, `getLatestLedger`, `getVersionInfo`, `getNetwork` — [CONFIRM method availability on target endpoint]) and has no third-party service dependency.

### Why
Mainnet moved through six protocol versions in 2026 (P25–P30), and P30's CAP-88 header change broke older decoders. A fast CI/cron guard turns silent drift into a visible failure.

### How to test
```bash
[ENDPOINT]=[CONFIG_VALUE] ./scripts/stellar-health-check.[sh|js]
```
Expected output: [PASTE REAL OUTPUT FROM YOUR OWN RUN]

### Disclosure
I'm the author of **Stellar Upgrade Watch**, a hosted version of this check with alerts (free endpoint check at [APP_URL]/check; MIT source: [GITHUB_REPO_URL]). This PR is self-contained and does **not** call my service; the optional README badge/link below can be dropped with no effect on the script. Happy to adjust style, naming, or scope — or close it if it isn't a fit.

- [ ] Optional: README section "Endpoint health" linking [APP_URL]/check
- [ ] Docs updated  - [ ] Tests added  - [ ] Does not log endpoint URLs containing API keys
