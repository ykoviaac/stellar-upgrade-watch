> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# Landing Page + Pricing Copy — Stellar Upgrade Watch

For Builder to drop in. Items in [BRACKETS] need Builder/Ykoviaac confirmation. Tier limits below are *proposed* — [CONFIRM WITH BUILDER] what the product actually enforces before publishing; never advertise a feature that isn't built.

## Hero
**Headline:** Know your Stellar stack is upgrade-ready — before your users find out it isn't.
**Subheadline:** Paste an RPC, Horizon or indexer endpoint. See its protocol version, ledger lag and event-retention window in seconds. Get Telegram, Discord or webhook alerts when something drifts.
**Primary CTA:** Run Free /check
**Secondary CTA:** See pricing
**Trust line:** Free check, no signup · 14-day alert trial · Pay in crypto, no cards · Open source (MIT) · Built with AI assistance (disclosed)

## Instant /check input block
- Label: **Endpoint to check**
- Placeholder: `https://your-rpc.example.com` or `https://horizon.example.com`
- Helper text: Works with Stellar RPC, Horizon and indexer endpoints. Don't paste URLs that contain API keys.
- Button: **Run Free /check**
- Result labels: Protocol version · P30-compatible release · Ledger lag · Event-retention window · Verdict (OK / Warning / Critical)
- Empty/error: "We couldn't reach that endpoint. Check the URL and that it allows public requests."

## Next-Upgrade Countdown Block
*Status as of Dec 22, 2026: Protocol 30 "Bell" went live on Mainnet on Nov 23, 2026 (vote at 17:00 UTC). No later protocol has been announced publicly — keep the "none scheduled" state until SDF publishes a date.*

**State A — nothing scheduled (use today):**
> **Mainnet is on Protocol 30 "Bell"** (since Nov 23, 2026). No next upgrade announced yet. Stellar shipped six upgrades in 2026 — we'll alert you the day the next date is published. [Run Free /check] [Get upgrade alerts]

**State B — once announced (swap in):**
> **Next: Protocol [NEXT_PROTOCOL_VERSION] — Testnet vote [NEXT_TESTNET_DATE_UTC] · Mainnet vote [NEXT_UPGRADE_DATE_UTC]**
> [COUNTDOWN d : h : m] · Is your stack ready? [Run Free /check]

Builder note: render State B only when both [NEXT_PROTOCOL_VERSION] and [NEXT_UPGRADE_DATE_UTC] are set in config; source of truth = SDF upgrade guide / stellar-dev announcements. Don't hardcode fake dates.

## Three value pillars
### 1. Upgrade readiness (P30 and beyond)
Is your SDK, Core, RPC, Horizon and indexer on a release the network actually speaks? P30 changed the ledger header format (CAP-88) and older SDKs can fail to decode ledgers. We check the version your endpoint reports against the network and flag drift — today for P30 (v30.0.1 patches), automatically for whatever ships next.

### 2. Ledger-lag and 7-day retention alerts
Lagging nodes answer with stale data. RPC only retains events for a limited window (default 120,960 ledgers, about 7 days). We watch both and alert you via Telegram, Discord or webhook before an indexer gap becomes unrecoverable.

### 3. Zero-friction crypto billing
30-day prepaid passes paid in Solana USDT/USDC or Stellar USDC/XLM. No credit card, no account dance, no auto-rebill surprises. Pay, get confirmed on-chain, you're live.

## Pricing table

| | **Free /check** | **Starter** | **Team** | **Protocol** | **Upgrade Readiness Report** |
|---|---|---|---|---|---|
| Price | **$0** | **$49 / 30 days** | **$149 / 30 days** | **$399 / 30 days** | **$299 one-off** |
| Best for | Trying it on one endpoint | Solo devs, small apps | Teams with staging + prod | Protocols, wallets, indexers, providers | Pre-upgrade audit of your stack |
| Includes | Instant one-off endpoint health + P30 check · **14-day alert trial** | Scheduled checks + Telegram/Discord/webhook alerts · [N_ENDPOINTS] endpoints | Everything in Starter · [N_ENDPOINTS] endpoints · multiple alert channels/team members [CONFIRM] | Everything in Team · [N_ENDPOINTS]+ endpoints · tighter check interval · priority support [CONFIRM] | One written report: version/lag/retention findings, migration steps (incl. Horizon → RPC where relevant), pass/fail checklist for the next upgrade [CONFIRM delivery format + turnaround] |
| CTA | Run Free /check | Get Starter | Get Team | Get Protocol | Order Report |

**Payment note (under table):** Prepaid 30-day passes, paid in **Solana USDT/USDC** or **Stellar USDC/XLM**. No credit cards. No auto-rebill — your pass simply ends after 30 days, and we remind you before it does. [CONFIRM: refund/expiry policy wording; XLM amounts priced at checkout time.]

## FAQ
**Does /check really need no signup?**
Yes. Paste an endpoint, get the result. Alerts and passes need an alert channel; the first 14 days of alerts are free.

**Is Protocol 30 still upcoming?**
No — Mainnet has been on Protocol 30 since Nov 23, 2026. The P30 check verifies your endpoint and SDK-era software is on a compatible release (Horizon/RPC/Galexie v30.0.1). We'll add the next version's checks and countdown as soon as SDF announces it.

**What's the 7-day retention warning?**
Stellar RPC keeps events only for its history-retention window — default 120,960 ledgers (~7 days), set by each operator. If your indexer falls behind for longer, you can't refill the gap from RPC. We alert you well before that.

**Is Horizon going away?**
SDF's docs say Horizon is "nearing end-of-life" and will eventually be deprecated in favor of Stellar RPC and Portfolio APIs. No date is published, so we flag Horizon-only dependencies as a risk, not an emergency.

**How do I pay, and what if I forget to renew?**
Pick a pass, pay in Solana USDT/USDC or Stellar USDC/XLM, and it activates when the payment confirms. Passes last 30 days and never auto-renew; when one lapses your alerts pause and your data stays.

**Do you ever see my keys?**
No. We only call public read methods on endpoints you give us. Don't paste URLs with embedded API keys. [CONFIRM WITH BUILDER: how endpoint URLs are stored/redacted.]

## Footer / disclosure
Open source (MIT): [GITHUB_REPO_URL] · Built with substantial AI assistance — see README · Not affiliated with the Stellar Development Foundation.
