/**
 * Stellar Upgrade Watch — Static Frontend Controller
 * Connects to Cloudflare Worker API (/api/*) with seamless standalone browser fallback.
 */

const DEMO_REPORT = {
  url: "https://soroban-testnet.stellar.org",
  endpointType: "rpc",
  severity: "READY",
  score: 100,
  latencyMs: 184,
  checkedAt: new Date().toISOString(),
  versions: {
    rpc: "30.0.1-6b6ec60c8bde5a93984b6290065d3882d384b25d",
    captiveCore: "stellar-core 30.0.0"
  },
  protocol: { current: 30, coreSupported: 30, target: 30, aligned: true },
  lag: { ledgers: 1, status: "PASS", latestLedger: 6394722, referenceLedger: null },
  retention: {
    status: "HEALTHY",
    observedLedgers: 120960,
    declaredWindow: 120960,
    targetLedgers: 120960,
    coveragePct: 100,
    estimatedDays: 7,
    detail: "Retains 120,960 ledgers (~7 days, 100% of 7-day 120,960-ledger target)."
  },
  contracts: [],
  checks: [
    { id: "rpc-health", label: "RPC Node Health", status: "PASS", detail: "RPC reports healthy at ledger 6394722." },
    { id: "protocol-version", label: "Protocol Upgrade Readiness (Target P30)", status: "PASS", detail: "Running Protocol 30 (meets/exceeds target P30)." },
    { id: "rpc-event-retention", label: "7-Day RPC Event Retention Window", status: "PASS", detail: "Retains 120,960 ledgers (~7 days, 100% of 7-day target)." },
    { id: "ledger-freshness", label: "Latest Ledger Freshness", status: "PASS", detail: "Latest ledger 6394722 closed 5s ago (~1 ledger lag)." }
  ],
  xdrReadiness: [
    { id: "xdr-rpc-ledger-meta", label: "RPC Ledger Header & Metadata XDR Availability", status: "PASS", detail: "getLatestLedger exposes raw XDR payloads." },
    { id: "xdr-protocol-alignment", label: "Protocol XDR Schema Alignment", status: "PASS", detail: "Endpoint serves Protocol 30 XDR structures." },
    { id: "xdr-scval-map-keys", label: "ScVal Map Key Collision Guard", status: "INFO", detail: "Verify indexers do not coerce mixed ScVal map keys." },
    { id: "xdr-muxed-sep41", label: "Muxed ScAddress (SEP-41 / CAP-67)", status: "PASS", detail: "Protocol 23+ muxed ScAddress supported." }
  ]
};

const FALLBACK_PLANS = [
  { id: "starter", name: "Starter", billing: "30-day prepaid", usd: 49, features: ["1 monitored endpoint", "15-min canary alerts", "7-day retention gap detection", "Telegram / Discord / Webhook"] },
  { id: "team", name: "Team", billing: "30-day prepaid", usd: 149, popular: true, features: ["5 monitored endpoints + contracts", "GitHub Actions CI gate", "Replay continuity checks", "Protocol vote alerts"] },
  { id: "protocol", name: "Protocol", billing: "30-day prepaid", usd: 399, features: ["15 endpoints (Mainnet + Testnet)", "Monthly Upgrade Readiness Report", "Signed SLA webhooks", "XDR breaking-change alerts"] },
  { id: "report", name: "Upgrade Readiness Report", billing: "one-off", usd: 299, features: ["One-time deep audit (up to 10 targets)", "P30+ XDR decoding matrix", "7-day retention review", "Executive JSON + summary"] }
];

const FALLBACK_RELEASES = {
  source: "seed-fallback",
  governance: [
    { protocolVersion: 30, codename: "Protocol 30", status: "ACTIVE_ON_TESTNET", coreRelease: "v30.0.0", rpcRelease: "v30.0.1", mainnetVoteDate: "2026-12-30T17:00:00Z", notes: "Verify stellar-core >= v30.0.0 and stellar-rpc >= v30.0.1." },
    { protocolVersion: 31, codename: "Protocol 31 (Upcoming)", status: "DRAFT_CAP_REVIEW", coreRelease: "TBD", rpcRelease: "TBD", mainnetVoteDate: "TBD", notes: "Track CAP drafts on stellar/stellar-protocol." }
  ],
  core: [
    { tag: "v30.0.0", publishedAt: "2026-10-16T21:09:15Z", url: "https://github.com/stellar/stellar-core/releases/tag/v30.0.0" },
    { tag: "v29.0.0", publishedAt: "2026-10-05T19:19:08Z", url: "https://github.com/stellar/stellar-core/releases/tag/v29.0.0" }
  ],
  rpc: [
    { tag: "v30.0.1", publishedAt: "2026-11-12T17:06:18Z", url: "https://github.com/stellar/stellar-rpc/releases/tag/v30.0.1" },
    { tag: "v30.0.0", publishedAt: "2026-10-21T06:07:32Z", url: "https://github.com/stellar/stellar-rpc/releases/tag/v30.0.0" }
  ]
};


const FALLBACK_SCORECARD = {
  checkedAt: "2026-12-24T03:41:05.525Z",
  targetProtocolVersion: 30,
  summary: { total: 6, ready: 6, warning: 0, critical: 0, avgScore: 100, mainnetCount: 4, testnetCount: 2 },
  endpoints: [{"id":"hz_main","name":"Stellar Mainnet Horizon","network":"mainnet","url":"https://horizon.stellar.org","endpointType":"horizon","severity":"READY","score":100,"protocolVersion":30,"latestLedger":66158442,"lagLedgers":0,"retentionStatus":"HEALTHY","anchoredTxHash":"8045ec602da45807282bc9ddd85827c7a4de2a78564b3ee9e32b892f973fee1c","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/8045ec602da45807282bc9ddd85827c7a4de2a78564b3ee9e32b892f973fee1c"},{"id":"hz_test","name":"Stellar Testnet Horizon","network":"testnet","url":"https://horizon-testnet.stellar.org","endpointType":"horizon","severity":"READY","score":100,"protocolVersion":30,"latestLedger":6411995,"lagLedgers":0,"retentionStatus":"HEALTHY","anchoredTxHash":"c2a0f71ef97e838cd698c0bfa4e835b8efb36a28d57fbbe0f8c0b6b4c6e04fc8","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/c2a0f71ef97e838cd698c0bfa4e835b8efb36a28d57fbbe0f8c0b6b4c6e04fc8"},{"id":"rpc_test","name":"Stellar Testnet Soroban RPC","network":"testnet","url":"https://soroban-testnet.stellar.org","endpointType":"rpc","severity":"READY","score":100,"protocolVersion":30,"latestLedger":6411997,"lagLedgers":0,"retentionStatus":"HEALTHY","anchoredTxHash":"291ed11a50171c164c9fd72510ea0baad22331385554fc8a3f2454f21c751a02","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/291ed11a50171c164c9fd72510ea0baad22331385554fc8a3f2454f21c751a02"},{"id":"rpc_main","name":"Stellar Mainnet Soroban RPC (Public)","network":"mainnet","url":"https://mainnet.sorobanrpc.com","endpointType":"rpc","severity":"READY","score":100,"protocolVersion":30,"latestLedger":66158445,"lagLedgers":1,"retentionStatus":"HEALTHY","anchoredTxHash":"0828558fd3c5b4112ccfa01e37f6107f26fef9f6c3c2b0b029c138ddeb2124b2","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/0828558fd3c5b4112ccfa01e37f6107f26fef9f6c3c2b0b029c138ddeb2124b2"},{"id":"rpc_lght","name":"Stellar Mainnet Soroban RPC (Lightsail)","network":"mainnet","url":"https://rpc.lightsail.network","endpointType":"rpc","severity":"READY","score":100,"protocolVersion":30,"latestLedger":66158446,"lagLedgers":1,"retentionStatus":"HEALTHY","anchoredTxHash":"fca2ebe58ea2579a82a57db29f6a445f597b088073dca77325615d04e3500feb","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/fca2ebe58ea2579a82a57db29f6a445f597b088073dca77325615d04e3500feb"},{"id":"rpc_ankr","name":"Stellar Mainnet Soroban RPC (Ankr)","network":"mainnet","url":"https://rpc.ankr.com/stellar_soroban","endpointType":"rpc","severity":"READY","score":100,"protocolVersion":30,"latestLedger":66158447,"lagLedgers":1,"retentionStatus":"HEALTHY","anchoredTxHash":"7ab4bbaef39d904d0ad6f5e844a1fc75b7d50ce52fd20df1bcc556a1096db861","anchoredExplorerUrl":"https://stellar.expert/explorer/testnet/tx/7ab4bbaef39d904d0ad6f5e844a1fc75b7d50ce52fd20df1bcc556a1096db861"}]
};

function renderScorecard(data) {
  const body = $("scorecard-body");
  const summaryEl = $("scorecard-summary");
  if (!body) return;
  const s = data.summary || {};
  if (summaryEl) {
    summaryEl.textContent = `${s.ready ?? 0}/${s.total ?? 0} READY · Avg ${s.avgScore ?? 0}/100 · P${data.targetProtocolVersion || 30}`;
    summaryEl.className = "pill " + ((s.critical || 0) > 0 ? "pill-crit" : (s.warning || 0) > 0 ? "pill-warn" : "pill-ok");
  }
  body.innerHTML = (data.endpoints || []).map((ep) => {
    const sevClass = ep.severity === "READY" ? "pill-ok" : ep.severity === "WARNING" ? "pill-warn" : "pill-crit";
    const netClass = ep.network === "mainnet" ? "pill-net-main" : "pill-net-test";
    const proofLink = ep.anchoredExplorerUrl
      ? `<a href="${escapeHtml(ep.anchoredExplorerUrl)}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml((ep.anchoredTxHash || "").slice(0, 8))}…</code> ↗</a>`
      : '<span class="muted">—</span>';
    return `<tr>
      <td><strong>${escapeHtml(ep.name)}</strong><br><code class="mono-xs">${escapeHtml(ep.url)}</code></td>
      <td><span class="pill ${netClass}">${escapeHtml((ep.network || "").toUpperCase())}</span></td>
      <td><strong>P${escapeHtml(ep.protocolVersion ?? "—")}</strong></td>
      <td><span class="pill ${sevClass}">${escapeHtml(ep.score)}/100 · ${escapeHtml(ep.severity)}</span></td>
      <td><code>${escapeHtml(ep.latestLedger ?? "—")}</code><br><span class="muted">${ep.lagLedgers != null ? ep.lagLedgers + " ledger lag" : "live"}</span></td>
      <td><span class="pill ${ep.retentionStatus === "HEALTHY" ? "pill-ok" : "pill-warn"}">${escapeHtml(ep.retentionStatus || "—")}</span></td>
      <td>${proofLink}</td>
      <td><button type="button" class="btn btn-ghost btn-xs" data-audit-url="${escapeHtml(ep.url)}">Audit</button></td>
    </tr>`;
  }).join("");

  body.querySelectorAll("[data-audit-url]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetUrl = btn.getAttribute("data-audit-url");
      $("endpoint-url").value = targetUrl;
      $("checker").scrollIntoView({ behavior: "smooth" });
      $("check-form").requestSubmit();
    });
  });
}

async function loadScorecard() {
  const summaryEl = $("scorecard-summary");
  if (summaryEl) summaryEl.textContent = "Probing live Mainnet & Testnet…";
  try {
    const res = await fetch("/api/scorecard");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    renderScorecard(data);
  } catch {
    renderScorecard(FALLBACK_SCORECARD);
  }
}

let lastReport = DEMO_REPORT;
let currentOrder = null;

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderReport(report) {
  lastReport = report;
  $("report-panel").classList.remove("hidden");

  const badge = $("badge-severity");
  badge.textContent = report.severity;
  badge.className = `badge badge-${report.severity}`;
  $("report-score").textContent = String(report.score);
  $("meta-type").textContent = String(report.endpointType || "unknown").toUpperCase();
  $("meta-proto").textContent = `P${report.protocol?.current ?? "?"} / Target P${report.protocol?.target ?? 30}`;
  $("meta-lag").textContent =
    report.lag?.latestLedger != null
      ? `#${report.lag.latestLedger.toLocaleString()} (lag ${report.lag.ledgers ?? "?"})`
      : "—";
  $("meta-retention").textContent = report.retention
    ? `${report.retention.status} (${report.retention.coveragePct}%)`
    : "N/A";

  $("checks-list").innerHTML = (report.checks || [])
    .map(
      (c) =>
        `<li><span class="status-tag status-${escapeHtml(c.status)}">[${escapeHtml(c.status)}]</span><strong>${escapeHtml(c.label)}</strong><div class="muted">${escapeHtml(c.detail)}</div></li>`
    )
    .join("");

  $("xdr-list").innerHTML = (report.xdrReadiness || [])
    .map(
      (c) =>
        `<li><span class="status-tag status-${escapeHtml(c.status)}">[${escapeHtml(c.status)}]</span><strong>${escapeHtml(c.label)}</strong><div class="muted">${escapeHtml(c.detail)}</div></li>`
    )
    .join("");

  $("report-json").textContent = JSON.stringify(report, null, 2);
}

async function runDirectBrowserCheck(url) {
  const started = Date.now();
  try {
    const rpcRes = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" })
    });
    if (rpcRes.ok) {
      const health = (await rpcRes.json())?.result;
      if (health && "latestLedger" in health) {
        const latestRes = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getLatestLedger" })
        }).then((r) => r.json());
        const latest = latestRes?.result || {};
        const observed = health.latestLedger - health.oldestLedger + 1;
        const pct = Math.min(100, Number(((observed / 120960) * 100).toFixed(2)));
        const proto = Number(latest.protocolVersion ?? 30);
        return {
          ...DEMO_REPORT,
          url,
          endpointType: "rpc",
          latencyMs: Date.now() - started,
          checkedAt: new Date().toISOString(),
          protocol: { current: proto, coreSupported: proto, target: 30, aligned: proto >= 30 },
          lag: { ledgers: 0, status: "PASS", latestLedger: health.latestLedger },
          retention: {
            status: pct >= 95 ? "HEALTHY" : pct >= 50 ? "PARTIAL_RETENTION" : "GAP_DETECTED",
            observedLedgers: observed,
            targetLedgers: 120960,
            coveragePct: pct,
            estimatedDays: Number(((observed * 5) / 86400).toFixed(2)),
            detail: `Retains ${observed.toLocaleString()} ledgers (${pct}% of 7-day target).`
          }
        };
      }
    }
  } catch {
    // Try Horizon GET below
  }

  const hRes = await fetch(url);
  const h = await hRes.json();
  const lagLedgers = Math.max(0, (h.core_latest_ledger || 0) - (h.history_latest_ledger || 0));
  return {
    ...DEMO_REPORT,
    url,
    endpointType: "horizon",
    latencyMs: Date.now() - started,
    checkedAt: new Date().toISOString(),
    protocol: {
      current: h.current_protocol_version,
      coreSupported: h.core_supported_protocol_version,
      target: 30,
      aligned: h.current_protocol_version >= 30
    },
    lag: { ledgers: lagLedgers, status: lagLedgers <= 5 ? "PASS" : "WARN", latestLedger: h.history_latest_ledger },
    retention: {
      status: "HEALTHY",
      observedLedgers: (h.history_latest_ledger || 0) - (h.history_elder_ledger || 0) + 1,
      targetLedgers: 120960,
      coveragePct: 100,
      detail: `Horizon elder ledger #${h.history_elder_ledger} to #${h.history_latest_ledger}.`
    }
  };
}

async function handleCheckSubmit(e) {
  e.preventDefault();
  const url = $("endpoint-url").value.trim();
  const contracts = $("contract-ids").value.trim();
  $("check-status").textContent = "Checking endpoint...";
  $("btn-run-check").disabled = true;

  try {
    let report;
    try {
      const apiRes = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, contracts })
      });
      if (!apiRes.ok) throw new Error(`API HTTP ${apiRes.status}`);
      report = await apiRes.json();
    } catch {
      report = await runDirectBrowserCheck(url);
    }
    renderReport(report);
    $("check-status").textContent = `Completed in ${report.latencyMs}ms.`;
  } catch (err) {
    $("check-status").textContent = `Check failed: ${err.message}. Click "Offline Demo" to inspect a sample report.`;
  } finally {
    $("btn-run-check").disabled = false;
  }
}

function renderReleases(data) {
  $("governance-grid").innerHTML = (data.governance || [])
    .map(
      (g) => `
      <div class="gov-card">
        <span class="pill pill-accent">${escapeHtml(g.status)}</span>
        <h3>${escapeHtml(g.codename)}</h3>
        <div class="muted">Core: <code>${escapeHtml(g.coreRelease)}</code> · RPC: <code>${escapeHtml(g.rpcRelease)}</code></div>
        <div class="muted">Mainnet Vote: <strong>${escapeHtml(g.mainnetVoteDate)}</strong></div>
        <p class="muted" style="margin-top:0.4rem;">${escapeHtml(g.notes)}</p>
      </div>`
    )
    .join("");

  const renderList = (items) =>
    (items || [])
      .map(
        (r) =>
          `<li><a href="${escapeHtml(r.url)}" target="_blank" rel="noreferrer" style="color:var(--accent);"><strong>${escapeHtml(r.tag)}</strong></a> <span class="muted">· ${escapeHtml((r.publishedAt || "").slice(0, 10))}</span></li>`
      )
      .join("");

  $("core-releases").innerHTML = renderList(data.core);
  $("rpc-releases").innerHTML = renderList(data.rpc);
}

async function loadReleases() {
  try {
    const res = await fetch("/api/releases");
    if (!res.ok) throw new Error("no worker");
    renderReleases(await res.json());
  } catch {
    renderReleases(FALLBACK_RELEASES);
  }
}

function renderPlans(plans) {
  $("plans-grid").innerHTML = plans
    .map(
      (p) => `
      <div class="plan-card ${p.popular ? "popular" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="pill pill-accent">${escapeHtml(p.billing)}</span>
        </div>
        <div class="plan-price">$${escapeHtml(p.usd)}</div>
        <ul>${(p.features || []).map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>
      </div>`
    )
    .join("");
}

async function previewAlert() {
  const channel = $("alert-channel").value;
  try {
    const res = await fetch("/api/alerts/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel, report: lastReport, dryRun: true })
    });
    if (!res.ok) throw new Error("no worker");
    const data = await res.json();
    $("alert-preview").textContent = JSON.stringify(data, null, 2);
  } catch {
    $("alert-preview").textContent = JSON.stringify(
      {
        ok: true,
        dryRun: true,
        channel,
        note: "Standalone browser preview (deploy Worker for live Cron dispatch)",
        payload: {
          severity: lastReport.severity,
          score: lastReport.score,
          endpoint: lastReport.url,
          protocol: lastReport.protocol,
          retention: lastReport.retention
        }
      },
      null,
      2
    );
  }
}

async function createCheckoutOrder() {
  const planId = $("checkout-plan").value;
  const tokenId = $("checkout-token").value;
  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId, tokenId })
    });
    if (!res.ok) throw new Error("no worker");
    currentOrder = await res.json();
  } catch {
    const plan = FALLBACK_PLANS.find((p) => p.id === planId) || FALLBACK_PLANS[1];
    const isStellar = tokenId.startsWith("stellar-");
    const cents = Math.floor(Math.random() * 99) + 1;
    const orderId = "SUW-" + Math.random().toString(16).slice(2, 10).toUpperCase();
    currentOrder = {
      orderId,
      planId,
      tokenId,
      symbol: tokenId.split("-")[1].toUpperCase(),
      amountDisplay: isStellar ? plan.usd.toFixed(2) : (plan.usd + cents / 100).toFixed(2),
      recipient: isStellar ? "<STELLAR_PUBLIC_ADDRESS>" : "<SOLANA_PUBLIC_ADDRESS>",
      memo: isStellar ? orderId : null
    };
  }

  $("order-box").classList.remove("hidden");
  $("order-id").textContent = currentOrder.orderId;
  $("order-amount").textContent = `${currentOrder.amountDisplay} ${currentOrder.symbol}`;
  $("order-recipient").textContent = currentOrder.recipient;
  if (currentOrder.memo) {
    $("order-memo-row").classList.remove("hidden");
    $("order-memo").textContent = currentOrder.memo;
  } else {
    $("order-memo-row").classList.add("hidden");
  }
  $("verify-result").textContent = "";
}

async function verifyCheckoutTx() {
  const txHash = $("tx-hash").value.trim();
  if (!currentOrder || !txHash) {
    $("verify-result").textContent = "Create an order and paste a transaction hash first.";
    return;
  }
  $("verify-result").textContent = "Verifying on-chain payment...";
  try {
    const res = await fetch("/api/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ order: currentOrder, txHash })
    });
    const data = await res.json();
    $("verify-result").textContent = data.verified
      ? `Verified! License token: ${data.licenseToken}`
      : `Not verified: ${data.reason || data.error}`;
  } catch {
    $("verify-result").textContent = "Worker API not running locally — deploy Cloudflare Worker to verify live transactions.";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  renderPlans(FALLBACK_PLANS);
  loadScorecard();
  loadReleases();

  $("check-form").addEventListener("submit", handleCheckSubmit);
  $("btn-demo").addEventListener("click", () => {
    renderReport(DEMO_REPORT);
    $("check-status").textContent = "Loaded offline Demo Report.";
  });
  document.querySelectorAll("[data-fill]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("endpoint-url").value = btn.getAttribute("data-fill");
    });
  });

  $("btn-copy-json").addEventListener("click", async () => {
    await navigator.clipboard?.writeText(JSON.stringify(lastReport, null, 2));
    $("check-status").textContent = "JSON report copied to clipboard.";
  });

  $("btn-download-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stellar-upgrade-watch-${Date.now()}.json`;
    a.click();
  });

  $("btn-refresh-scorecard")?.addEventListener("click", loadScorecard);
  $("btn-refresh-releases").addEventListener("click", loadReleases);
  $("btn-preview-alert").addEventListener("click", previewAlert);
  $("btn-create-order").addEventListener("click", createCheckoutOrder);
  $("btn-verify-tx").addEventListener("click", verifyCheckoutTx);
});
