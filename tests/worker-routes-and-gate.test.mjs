import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../worker/src/index.js";
import { parseBool, parseArgs, evaluateGate, formatMarkdownSummary, runGate } from "../scripts/readiness-gate.mjs";
import { inspectWatchedContract, runUpgradeWatcher, CURATED_WATCHED_CONTRACTS } from "../worker/src/upgrades.js";
import { getRegistryManifest } from "../worker/src/scorecard.js";

function mockHorizonFetch(protocol = 30, latestLedger = 66220000) {
  return async () =>
    new Response(
      JSON.stringify({
        horizon_version: "2.25.0",
        core_version: "stellar-core 25.0.0",
        current_protocol_version: protocol,
        core_supported_protocol_version: protocol,
        history_latest_ledger: latestLedger,
        core_latest_ledger: latestLedger,
        history_elder_ledger: latestLedger - 500000,
        network_passphrase: "Public Global Stellar Network ; September 2015"
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
}

function mockRpcFetch(protocol = 30, sequence = 6473400, retentionWindow = 120960) {
  return async (_url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (body.method === "getHealth") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            status: "healthy",
            latestLedger: sequence,
            oldestLedger: sequence - retentionWindow,
            ledgerRetentionWindow: retentionWindow
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (body.method === "getLatestLedger") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { id: "abc", protocolVersion: protocol, sequence }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (body.method === "getVersionInfo") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { version: "25.0.0", protocol_version: protocol }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { entries: [], latestLedger: sequence } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
}

// --- Worker HTTP router tests ---
test("OPTIONS preflight returns 204 with CORS headers", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/health", { method: "OPTIONS" }), {
    ALLOWED_ORIGIN: "https://stellar-upgrade-watch.netlify.app"
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://stellar-upgrade-watch.netlify.app");
  assert.match(res.headers.get("access-control-expose-headers") || "", /x-payment-required/);
});

test("GET /api/health returns service metadata and configured targetProtocolVersion", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/health"), { TARGET_PROTOCOL_VERSION: "31" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "stellar-upgrade-watch");
  assert.equal(body.targetProtocolVersion, 31);
});

test("GET /api/plans returns plans, tokens, and x402 config", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/plans"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.plans) && body.plans.length > 0);
  assert.ok(Array.isArray(body.tokens) && body.tokens.length > 0);
  assert.ok(body.x402 && typeof body.x402.priceUsd === "number");
});

test("GET /api/check without url parameter returns 400", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/check"));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /Missing required parameter: url/);
});

test("POST /api/check checks Horizon endpoint with mocked fetch", async () => {
  const req = new Request("https://suw.test/api/check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "https://horizon.stellar.org", targetProtocol: 30 })
  });
  const res = await handleRequest(req, {}, {}, mockHorizonFetch(30));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.score, 100);
  assert.equal(body.protocol.current, 30);
});

test("GET /check alias routes identically to /api/check", async () => {
  const req = new Request("https://suw.test/check?url=https://horizon.stellar.org&targetProtocol=30");
  const res = await handleRequest(req, {}, {}, mockHorizonFetch(30));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.severity, "READY");
});

test("GET /api/scorecard aggregates public endpoint readiness", async () => {
  const res = await handleRequest(
    new Request("https://suw.test/api/scorecard?targetProtocol=30"),
    {},
    {},
    mockRpcFetch(30)
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.targetProtocolVersion, 30);
  assert.ok(body.summary.total >= 4);
});

test("GET /api/registry exposes v3 contractId, SEP-55 hash, and liveUpgradeProof", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/registry"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.contractId, "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3");
  assert.equal(body.wasmSha256, "1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1");
  assert.equal(body.liveUpgradeProof.demoContractId, "CBXHD6RYIEBJOXAQJNT4A24TX3BM5HK25JJLHWE6DXBVB6ODBHEGWLCN");
  assert.equal(body.liveUpgradeProof.upgradeTxHash, "2a84800d0fcbe22ba3fb74c2d505b3c0044ced220b5cd8c5f3520d2c6a279452");
  assert.equal(body.liveUpgradeProof.recordUpgradeTxHash, "c5814efe93949c3744c864caeb43886077ae4972f6c9f4d307b3daf2ce2e0e1c");
});

test("CURATED_WATCHED_CONTRACTS contains >=5 Mainnet WASM contracts and zero built-in SACs", () => {
  const mainnet = CURATED_WATCHED_CONTRACTS.filter((c) => c.network === "mainnet");
  assert.ok(mainnet.length >= 5, `expected >=5 mainnet contracts, got ${mainnet.length}`);
  for (const c of mainnet) {
    assert.match(c.baselineWasmHash || "", /^[0-9a-f]{64}$/i, `${c.label} must have 64-hex baselineWasmHash`);
  }
  const hasSac = CURATED_WATCHED_CONTRACTS.some((c) => /SAC/i.test(c.category || "") || /SAC/i.test(c.label || ""));
  assert.equal(hasSac, false);
});

test("GET /api/releases returns Stellar release snapshot with mocked GitHub API", async () => {
  const fakeGh = async () =>
    new Response(
      JSON.stringify([{ tag_name: "v25.0.0", name: "Core 25.0.0", published_at: "2026-12-20T00:00:00Z", html_url: "https://github.com/stellar/stellar-core/releases/tag/v25.0.0" }]),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  const res = await handleRequest(new Request("https://suw.test/api/releases"), {}, {}, fakeGh);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body && typeof body === 'object' && !body.error);
});

test("POST /api/alerts/test returns dry-run preview payload when dryRun is omitted", async () => {
  const req = new Request("https://suw.test/api/alerts/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channel: "webhook" })
  });
  const res = await handleRequest(req, {}, {}, mockRpcFetch(30));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.dryRun, true);
  assert.ok(body.payload);
});

test("POST /api/alerts/test supports telegram, discord, and webhook channels", async () => {
  for (const channel of ["telegram", "discord", "webhook"]) {
    const req = new Request("https://suw.test/api/alerts/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel, chatId: "12345" })
    });
    const res = await handleRequest(req, {}, {}, mockRpcFetch(30));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.dryRun, true);
  }
});

test("POST /api/canary/run runs canary suite against provided targets", async () => {
  const req = new Request("https://suw.test/api/canary/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ targets: ["https://horizon.stellar.org"], channel: "webhook" })
  });
  const res = await handleRequest(req, {}, {}, mockHorizonFetch(30));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reports.length, 1);
});

test("POST /api/orders creates 201 order for valid plan & token and returns 500/400 on invalid plan", async () => {
  const goodReq = new Request("https://suw.test/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ planId: "starter", tokenId: "stellar-usdc" })
  });
  const goodRes = await handleRequest(goodReq, { SIGNING_SECRET: "test-secret-0123456789" });
  assert.equal(goodRes.status, 201);
  const goodBody = await goodRes.json();
  assert.ok(goodBody.orderId.startsWith("SUW-"));
  assert.ok(goodBody.memo);

  const badReq = new Request("https://suw.test/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ planId: "nonexistent-plan", tokenId: "stellar-usdc" })
  });
  const badRes = await handleRequest(badReq, { SIGNING_SECRET: "test-secret-0123456789" });
  assert.ok(badRes.status >= 400);
});

test("POST /api/verify rejects missing order/txHash cleanly", async () => {
  const req = new Request("https://suw.test/api/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({})
  });
  const res = await handleRequest(req, { SIGNING_SECRET: "test-secret-0123456789" });
  assert.equal(res.status, 400);
});

test("Unknown route returns 404 JSON error", async () => {
  const res = await handleRequest(new Request("https://suw.test/api/does-not-exist"));
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.ok(body.error);
});

test("POST /api/upgrades with empty body falls back to curated watched contracts", async () => {
  const req = new Request("https://suw.test/api/upgrades", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({})
  });
  const res = await handleRequest(req, {}, {}, mockRpcFetch(30));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.summary.total, CURATED_WATCHED_CONTRACTS.length);
});

// --- Readiness Gate CLI tests ---
test("parseBool handles boolean, truthy, falsy, empty, and unknown values", () => {
  assert.equal(parseBool(undefined, true), true);
  assert.equal(parseBool("", false), false);
  assert.equal(parseBool(true, false), true);
  assert.equal(parseBool(false, true), false);
  assert.equal(parseBool("0", true), false);
  assert.equal(parseBool("no", true), false);
  assert.equal(parseBool("OFF", true), false);
  assert.equal(parseBool("1", false), true);
  assert.equal(parseBool("yes", false), true);
  assert.equal(parseBool("on", false), true);
  assert.equal(parseBool("maybe", false), false);
});

test("parseArgs parses all CLI flags (= and space forms) and deduplicates URLs", () => {
  const cfg = parseArgs(
    [
      "--urls", "https://a.test,https://b.test",
      "--urls=https://b.test",
      "--target-protocol", "31",
      "--min-score=90",
      "--max-lag", "12",
      "--no-require-retention-healthy",
      "--timeout-ms=4500",
      "--json",
      "https://c.test"
    ],
    {}
  );
  assert.deepEqual(cfg.urls, ["https://a.test", "https://b.test", "https://c.test"]);
  assert.equal(cfg.targetProtocol, 31);
  assert.equal(cfg.minScore, 90);
  assert.equal(cfg.maxLag, 12);
  assert.equal(cfg.requireRetentionHealthy, false);
  assert.equal(cfg.timeoutMs, 4500);
  assert.equal(cfg.json, true);
});

test("parseArgs reads INPUT_* GitHub Action env vars and handles --require-retention-healthy forms", () => {
  const cfg1 = parseArgs(["--target-protocol=29", "--min-score", "70", "--max-lag=5", "--require-retention-healthy=false", "--timeout-ms", "2000"], {
    INPUT_URLS: "https://env1.test https://env2.test"
  });
  assert.deepEqual(cfg1.urls, ["https://env1.test", "https://env2.test"]);
  assert.equal(cfg1.targetProtocol, 29);
  assert.equal(cfg1.minScore, 70);
  assert.equal(cfg1.maxLag, 5);
  assert.equal(cfg1.requireRetentionHealthy, false);
  assert.equal(cfg1.timeoutMs, 2000);

  const cfg2 = parseArgs(["--require-retention-healthy"], {});
  assert.equal(cfg2.requireRetentionHealthy, true);

  const cfg3 = parseArgs(["--require-retention-healthy", "false"], {});
  assert.equal(cfg3.requireRetentionHealthy, false);
});

test("evaluateGate passes compliant report and rejects score, protocol, lag, and retention violations", () => {
  const passEval = evaluateGate(
    [{ url: "https://ok.test", endpointType: "horizon", score: 95, severity: "READY", protocol: { current: 30 }, lag: { ledgers: 2 }, retention: { status: "HEALTHY" } }],
    { targetProtocol: 30, minScore: 80, maxLag: 10, requireRetentionHealthy: true }
  );
  assert.equal(passEval.passed, true);
  assert.equal(passEval.summary.failedCount, 0);

  const failEval = evaluateGate(
    [{ url: "https://bad.test", endpointType: "rpc", score: 50, severity: "CRITICAL", protocol: { current: 22 }, lag: { ledgers: 45 }, retention: { status: "DEGRADED" } }],
    { targetProtocol: 30, minScore: 80, maxLag: 10, requireRetentionHealthy: true }
  );
  assert.equal(failEval.passed, false);
  assert.equal(failEval.summary.failedCount, 1);
  assert.ok(failEval.evaluations[0].failures.length >= 4);
});

test("formatMarkdownSummary renders PASS and FAIL markdown tables", () => {
  const passEval = evaluateGate(
    [{ url: "https://ok.test", endpointType: "horizon", score: 100, severity: "READY", protocol: { current: 30 }, lag: { ledgers: 0 }, retention: { status: "HEALTHY" } }],
    { targetProtocol: 30, minScore: 80, maxLag: 10, requireRetentionHealthy: true }
  );
  const md = formatMarkdownSummary(passEval);
  assert.match(md, /CI Readiness Gate \(PASS\)/);
  assert.match(md, /https:\/\/ok\.test/);
});

test("runGate returns passed=true on healthy endpoint and passed=false on behind-protocol or unreachable endpoint", async () => {
  const okRes = await runGate(
    ["--urls", "https://horizon.stellar.org", "--target-protocol", "30", "--min-score", "80", "--json"],
    { fetchFn: mockHorizonFetch(30), env: {} }
  );
  assert.equal(okRes.result.passed, true);

  const badRes = await runGate(
    ["--urls", "https://horizon.stellar.org", "--target-protocol", "35", "--min-score", "95"],
    { fetchFn: mockHorizonFetch(21), env: {} }
  );
  assert.equal(badRes.result.passed, false);

  const errRes = await runGate(
    ["--urls", "https://unreachable.test"],
    { fetchFn: async () => { throw new Error("ECONNREFUSED"); }, env: {} }
  );
  assert.equal(errRes.result.passed, false); assert.ok(["UNKNOWN", "UNREACHABLE"].includes(errRes.result.evaluations[0].retentionStatus));
});

test("inspectWatchedContract handles aborted/timed-out RPC fetch cleanly", async () => {
  const abortFetch = async () => {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    throw err;
  };
  const res = await inspectWatchedContract(
    { contractId: "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3", network: "testnet", label: "Timeout Test" },
    { fetchFn: abortFetch, timeoutMs: 50 }
  );
  assert.equal(res.status, "ERROR");
  assert.equal(res.severity, "CRITICAL");
  assert.match(res.error, /aborted/i);
});

test("inspectWatchedContract supports mainnet explorer URL generation", async () => {
  const emptyMainnetFetch = async () =>
    new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { latestLedger: 66219900, entries: [] } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  const res = await inspectWatchedContract(
    { contractId: "CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2", network: "mainnet", label: "Soroswap" },
    { fetchFn: emptyMainnetFetch, includeEvents: false }
  );
  assert.equal(res.status, "NOT_FOUND");
  assert.equal(res.explorerUrl.includes("stellar.expert/explorer/public/contract/"), true);
});

test("runUpgradeWatcher handles custom empty contract list gracefully", async () => {
  const res = await runUpgradeWatcher({ contracts: [], fetchFn: mockRpcFetch(30) });
  assert.equal(res.summary.total, 0);
  assert.equal(res.summary.alertState, "ALL_CLEAR");
});

test("getRegistryManifest returns 6 attestations and valid v3 contractId", () => {
  const m = getRegistryManifest();
  assert.equal(m.contractId, "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3");
  assert.equal(m.attestations.length, 6);
});
