> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# DoraHacks BUIDL — Stellar Hacks: Full Orbit

Deadline per Money/Scout: Tue Dec 29, 2026, 1:00 PM MST — **[CONFIRM on the DoraHacks hackathon page]**. Builder files on disk: none found at drafting time, so all stack/route details below are placeholders marked [CONFIRM WITH BUILDER].

## Verified facts used in this kit (checked live Dec 22, 2026)

| Claim | Value | Source |
|---|---|---|
| Mainnet protocol upgrades in 2026 (P25→P30) | **Six** mainnet upgrades: P25 "X-Ray" Jan 22 · P26 "Yardstick" May 6 · P27 "Zipper" Jul 8 · P28 "Adapter" Sep 16 · P29 Oct 1 (security/stability) · P30 "Bell" Nov 23 (all 2026) | WhaleHub timeline (from SDF release records); SDF Bell guide; QuickNode/Discord notice for P29 (Testnet Sep 29, Mainnet Oct 1, 17:00 UTC) |
| P30 "Bell" | Testnet vote Nov 3, 2026 17:00 UTC; Mainnet vote Nov 23, 2026 17:00 UTC — **complete, Mainnet is on P30**. Core v30.0.0 (Oct 16); Horizon/RPC/Galexie patch **v30.0.1** (Nov 12) | stellar.org Bell Protocol 30 Upgrade Guide (last updated Nov 23, 2026) |
| What broke / mattered in P30 | CAP-88 changes ledger header format (new `StellarValue` types, ms close times); SDF: "an older SDK may fail to decode Protocol 30 ledgers"; raw-ledger consumers (Galexie, indexers, custom XDR decoders) must update XDR. CAP-84 adds muxed contract (W) addresses; CAP-87 ML-DSA verification | same guide |
| Next protocol (P31) | **Not announced** as of Dec 22, 2026 — no public date found | searches of SDF guide, stellar-dev group, Discord mentions |
| Horizon | Stellar docs: "Horizon is nearing end-of-life and will eventually be deprecated in favor of Stellar RPC and Portfolio APIs"; still receives protocol-compat updates, no new features. **No EOL date published.** (One docs page wrongly says "deprecated" — stellar-docs issue #2770.) | developers.stellar.org/docs/data/apis |
| RPC event retention | `getEvents` only covers a limited window; operator-set via `history-retention-window`, default **120,960 ledgers ≈ 7 days** | developers.stellar.org "Ingest events published from a contract" |

**Correction to the brief:** "5 upgrades P25–P30" is not accurate — P25, 26, 27, 28, 29, 30 is **six** mainnet upgrades (five *intervals* between them). All copy in this kit says "six". Also, because P30 is already live, "P30 readiness" is framed as *"is your SDK / Core / RPC / Horizon / indexer on a P30-compatible release (v30.0.1 for Horizon/RPC/Galexie)?"* — not a countdown to P30. No countdown date exists for P31 yet.

---
## Paste-ready fields

### Project Title
Stellar Upgrade Watch

### Tagline (one line)
Paste a Stellar RPC, Horizon or indexer endpoint and instantly see protocol version, ledger lag and event-retention risk — then get alerted before the next upgrade or stall breaks you.

### Problem
Stellar upgrades fast. In 2026 alone mainnet moved through six protocol versions — P25 (Jan 22), P26 (May 6), P27 (Jul 8), P28 (Sep 16), P29 (Oct 1) and P30 "Bell" (Nov 23). Every one is a coordination event for anyone running infrastructure: Core, RPC, Horizon, Galexie, an indexer, or an app with a pinned SDK.

The failure modes are quiet and expensive:
- **Version drift.** P30's CAP-88 changed the ledger header format; SDF's own guide warns an older SDK "may fail to decode Protocol 30 ledgers" and that raw-ledger consumers must update XDR before the vote. Horizon/RPC/Galexie needed a v30.0.1 patch release on top of v30.0.0.
- **Ledger lag.** A node or provider that falls behind the network keeps answering — with stale data.
- **7-day event-retention cliff.** Stellar RPC keeps events for a limited window (default 120,960 ledgers, ~7 days, set per operator). An indexer that stalls longer than the window can't backfill the gap from RPC.
- **Horizon sunset risk.** SDF docs describe Horizon as "nearing end-of-life" in favor of RPC — no date, so teams have no deadline to plan against.

There's no self-serve tool that checks *your* endpoints against these things and pings you.

### Solution
**Stellar Upgrade Watch** is a hosted, self-serve protocol-upgrade and indexer-health monitor.
1. **Instant free `/check`** — paste any RPC / Horizon / indexer endpoint; get protocol version vs. network, P30-compatible release status, ledger lag, and event-retention window / cursor gap. No signup.
2. **Canary alerts** — Telegram, Discord or webhook when lag crosses a threshold, protocol version drifts from the network, or an indexer approaches the retention cliff. 14-day free alert trial.
3. **Self-serve 30-day crypto pass** — $49 Starter / $149 Team / $399 Protocol, plus a $299 one-off Upgrade Readiness Report, paid in Solana USDT/USDC or Stellar USDC/XLM. No cards, no auto-rebill.
4. **Next-upgrade countdown** — [NEXT_PROTOCOL_VERSION] / [NEXT_UPGRADE_DATE_UTC] once SDF announces it (none announced as of Dec 22, 2026).

### Architecture
[CONFIRM WITH BUILDER — replace with actual stack. Draft below assumes a typical layout.]

```mermaid
flowchart LR
  U[Developer] -->|paste endpoint| W[Web UI / GET /check]
  W --> C[Checker service]
  C -->|getHealth, getLatestLedger, getVersionInfo, getNetwork| RPC[(Stellar RPC)]
  C -->|GET / root, ledgers| HZ[(Horizon)]
  C -->|reference network state| REF[(Reference RPC: Mainnet/Testnet)]
  C --> DB[(Database: results + subscriptions) CONFIRM]
  S[Scheduler / canary] --> C
  S -->|lag, drift, retention alerts| N[Telegram / Discord / Webhook]
  P[Pass checkout] -->|verify payment| SOL[(Solana USDT/USDC)]
  P -->|verify payment| XLM[(Stellar USDC/XLM)]
  P --> DB
```

- Frontend: [CONFIRM WITH BUILDER]
- API / checker: [CONFIRM WITH BUILDER] (endpoints: `/check`, alert config, checkout — [CONFIRM ROUTES])
- Storage + scheduler: [CONFIRM WITH BUILDER]
- Payment verification: on-chain watcher for Solana USDT/USDC and Stellar USDC/XLM to a private receiving address held in environment config only (never in the repo).
- Stellar-native proof: Testnet transactions [TESTNET_TX_HASH_1], [TESTNET_TX_HASH_2], [TESTNET_TX_HASH_3] — [CONFIRM WITH BUILDER what each tx demonstrates, e.g. Stellar-side pass payments verified by the app].

### Live Proof & Run Steps
- Live app: [APP_URL]
- Free check: [APP_URL]/check  [CONFIRM ROUTE]
- Source (MIT): [GITHUB_REPO_URL]
- Demo video (2–3 min): [DEMO_VIDEO_URL]
- Testnet proof: [TESTNET_TX_HASH_1] · [TESTNET_TX_HASH_2] · [TESTNET_TX_HASH_3] (view on a Testnet explorer: [EXPLORER_LINKS])
- Run locally: [CONFIRM WITH BUILDER]
  ```bash
  git clone [GITHUB_REPO_URL] && cd stellar-upgrade-watch
  cp .env.example .env   # fill in your own keys/addresses; never commit .env
  [INSTALL_COMMAND]
  [START_COMMAND]
  ```

### Why It Stands Out
Most entries in a payments hackathon are another escrow, tipping or payment-link demo. This isn't a toy flow — it solves a recurring operational problem visible in 2026 data:
- **Real cadence:** six mainnet protocol upgrades in 2026 (P25–P30), roughly one every 6–9 weeks after January, with P28→P29→P30 landing within ~10 weeks (Sep 16 / Oct 1 / Nov 23).
- **Real breakage:** P30 (CAP-88) changed ledger headers and SDF said SDK upgrades were not optional.
- **Real cliff:** the 7-day default RPC event-retention window turns an indexer outage into permanent data loss from RPC.
- **Real runway:** Horizon is "nearing end-of-life" with no date — monitoring is how teams avoid being surprised.
- **Stellar-native commerce:** it's a working business — a live self-serve checkout (Stellar USDC/XLM + Solana stablecoins) with a free tier that's useful on its own, rather than a demo of paying someone.
- **Day-one usable:** works against any public endpoint with no signup.

### AI-Assistance Disclosure
This project was built with substantial AI assistance. AI coding/writing agents were used to research Stellar protocol facts, draft and generate code, write documentation, and draft this submission and the demo script. The human submitter (Ykoviaac) directed the product, reviewed the output, and is responsible for the submission. Protocol dates/facts cited come from public SDF/Stellar documentation (links in the README). [CONFIRM WITH BUILDER: list any third-party libraries/APIs used and which parts were hand-written vs. AI-generated, to keep this fully accurate.] The same disclosure appears in the repository README.

### Team / Payout
Solo submitter: Ykoviaac Leblancis (@Jumpman3000J). Payout address goes **only** in the DoraHacks payout form — never in this BUIDL text, README, video or posts.
