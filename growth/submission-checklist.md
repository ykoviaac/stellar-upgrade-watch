> **STATUS: DRAFT ONLY — DO NOT POST, SUBMIT, OR PUBLISH WITHOUT YKOVIAAC'S EXPLICIT APPROVAL.**

# Pre-Flight Checklist — Stellar Hacks: Full Orbit (deadline Tue Dec 29, 2026, 1:00 PM MST)

Deadline per Money/Scout — **[re-confirm the exact time/timezone on the DoraHacks page today]**. Target: submit by **Mon Dec 28, 6:00 PM MST** to leave a buffer. Builder's repo wasn't on disk when this was drafted, so every item marked [CONFIRM WITH BUILDER] needs checking.

## ⚠️ STRICT OPSEC RULE — READ FIRST
**KEEP YKOVIAAC'S PRIVATE STELLAR *AND* SOLANA PAYOUT/RECEIVING ADDRESSES STRICTLY OFF PUBLIC GITHUB REPOS, COMMITS, GIT HISTORY, READMES, DEMO VIDEOS, SCREENSHOTS, AND X/DISCORD POSTS.**
**PAYOUT ADDRESSES LIVE ONLY IN PRIVATE ENVIRONMENT CONFIG (e.g. host env vars / `.env` that is git-ignored) AND IN THE DORAHACKS PAYOUT FORM — NOWHERE ELSE.**
- [ ] `.env` is in `.gitignore`; repo contains only `.env.example` with empty/dummy values.
- [ ] Run `git log -p | grep -Ei "(^|[^A-Z0-9])G[A-Z2-7]{55}([^A-Z0-9]|$)"` for Stellar keys and scan for Solana base58 (32–44 chars) addresses/keys — nothing real. Also scan for `S...` Stellar secrets, seed phrases, API keys. (If anything leaked, rotate the address/key and rewrite history *before* going public.)
- [ ] If the app shows a deposit address on checkout, confirm it's either per-order or intentionally public — and that Ykoviaac knowingly accepts that exposure ([CONFIRM WITH BUILDER / YKOVIAAC]).
- [ ] Demo video reviewed frame-by-frame for addresses/keys (see demo-script.md OpSec list).
- [ ] Hosted app logs/errors don't print env values.

## 1. Repo (public GitHub)
- [ ] Repo created under Ykoviaac's GitHub: [GITHUB_REPO_URL] — set to **Public**.
- [ ] **MIT LICENSE** file present, copyright holder correct.
- [ ] README includes: what it is, screenshots, architecture (Mermaid from dorahacks-buidl.md), **reproducible run steps** (clone → env → install → start), env var list (names only), how to run tests, and links to [APP_URL] and [DEMO_VIDEO_URL].
- [ ] README has the **AI-assistance disclosure** (same text as the BUIDL; see below).
- [ ] Fresh-clone test: clone into an empty directory, follow README exactly, `/check` works. 
- [ ] No unfinished or placeholder text left ([CONFIRM], [APP_URL], TODO) in README or code.

## 2. Live proof
- [ ] Hosted app up at [APP_URL]; free `/check` works without login against 3 different endpoints (healthy RPC, Horizon, a lagging one).
- [ ] Verify the live check's protocol numbers vs. the SDF facts: Mainnet on P30 since Nov 23, 2026; Horizon/RPC/Galexie v30.0.1.
- [ ] Alert path tested end-to-end in at least one channel (Telegram/Discord/webhook).
- [ ] Self-serve checkout tested with small real payments (Solana + Stellar) → pass activates; expired-pass behavior works.
- [ ] **3 Stellar Testnet tx hashes** verified on a public Testnet explorer: [TESTNET_TX_HASH_1], [TESTNET_TX_HASH_2], [TESTNET_TX_HASH_3] — each opens, status success, and the BUIDL says what each proves.
- [ ] Next-upgrade countdown shows the "nothing scheduled" state unless SDF has announced a date (check stellar.org/blog + #protocol-next on launch day).
- [ ] Uptime/monitoring on [APP_URL] through at least the judging window.

## 3. Demo video (2–3 min)
- [ ] Recorded per demo-script.md; ≤ 3:00; clear audio; captions.
- [ ] Uploaded (YouTube unlisted/public or Loom) → [DEMO_VIDEO_URL]; link opens logged-out.

## 4. DoraHacks BUIDL
- [ ] BUIDL created on the Stellar Hacks: Full Orbit page; paste fields from dorahacks-buidl.md (title, tagline, problem, solution, architecture, why it stands out, AI disclosure).
- [ ] All [PLACEHOLDERS] replaced; links tested logged-out.
- [ ] Track/category selected; all mandatory fields filled; submission status shows **Submitted** (not Draft) — screenshot it.
- [ ] Re-read hackathon rules for: AI-use rules, open-source requirements, new-work-only rules, team-size/KYC rules — [CONFIRM] nothing contradicts our disclosure.

## 5. Honest AI-assistance disclosure (use identical text in README and BUIDL)
> This project was built with substantial AI assistance (AI agents helped research, write code, documentation and the submission copy). The submitter directed the product, reviewed the output and is responsible for it. Protocol facts come from public SDF/Stellar docs linked in the README.

## 6. Payout / compliance readiness (if placed)
- [ ] Didit **ID + selfie** verification ready: valid government ID, good lighting, same legal name as on DoraHacks profile. [CONFIRM current DoraHacks KYC provider/steps in the hackathon rules]
- [ ] **W-9** ready to fill (US person — Ykoviaac is in Texas): legal name, TIN/SSN, address; keep copies off repos and chats.
- [ ] Stellar payout address (for XLM) prepared — enter it **only** in the DoraHacks payout form, double-check it character by character, and verify the account exists/has a trustline or reserve as required.
- [ ] Be aware winnings are taxable income; keep records (separate from this kit).

## 7. After submission — SaaS launch sequence (only with Ykoviaac's explicit approval for each step)
1. **Day 0 (after BUIDL submitted):** Stellar Dev Discord **#protocol-next** intro post (x-thread-and-discord.md) — check channel rules/mod first.
2. **Day 0–1:** X thread from @Jumpman3000J (5 posts, counts verified < 280).
3. **Day 1–7:** Targeted GitHub outreach (github-outreach-templates.md) — only repos with a hand-verified issue, ≤ 3–5 per week, one issue per repo, author disclosure included.
4. When SDF announces the next protocol version: update countdown block, post a short "is your stack ready?" X note + Discord reply, and offer the $299 Upgrade Readiness Report to teams who respond.
5. Track: free /check runs, 14-day trials started, passes sold, per channel (UTM links: [CONFIRM WITH BUILDER]).

## Nothing has been posted
All six files in this folder are drafts. No email, post, submission, issue, PR or message has been sent.
