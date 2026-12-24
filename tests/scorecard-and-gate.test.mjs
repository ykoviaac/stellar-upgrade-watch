import test from "node:test";
import assert from "node:assert/strict";
import { runPublicScorecard, CURATED_ENDPOINTS, getRegistryManifest } from "../worker/src/scorecard.js";
import { parseArgs, evaluateGate, formatMarkdownSummary } from "../scripts/readiness-gate.mjs";
import { handleRequest } from "../worker/src/index.js";
import { TOKENS } from "../worker/src/payments.js";

function makeMockFetch({ protocolVersion = 30, retentionWindow = 120960 } = {}) {
  return async (url, init = {}) => {
    const u = String(url);
    if (init.method === "POST") {
      const body = JSON.parse(init.body || "{}");
      if (body.method === "getHealth") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              status: "healthy",
              latestLedger: 66158500,
              oldestLedger: 66158500 - retentionWindow,
              ledgerRetentionWindow: retentionWindow,
              latestLedgerCloseTime: Math.floor(Date.now() / 1000) - 4
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (body.method === "getVersionInfo") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              version: "30.0.1",
              protocolVersion,
              captiveCoreVersion: "stellar-core 30.0.0"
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
            result: {
              sequence: 66158500,
              protocolVersion,
              closeTime: Math.floor(Date.now() / 1000) - 4,
              headerXdr: "AAAA",
              metadataXdr: "AAAA"
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    }
    if (u.includes("horizon")) {
      return new Response(
        JSON.stringify({
          horizon_version: "30.0.1",
          core_version: "stellar-core 30.0.0",
          current_protocol_version: protocolVersion,
          core_supported_protocol_version: protocolVersion,
          history_latest_ledger: 66158500,
          history_elder_ledger: 59850721,
          history_latest_ledger_closed_at: new Date(Date.now() - 4000).toISOString()
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("Not found", { status: 404 });
  };
}

test("Stellar-first token ordering puts Stellar USDC first and Stellar XLM second", () => {
  assert.equal(TOKENS[0].id, "stellar-usdc");
  assert.equal(TOKENS[0].default, true);
  assert.equal(TOKENS[1].id, "stellar-xlm");
  assert.equal(TOKENS[2].id, "solana-usdt");
  assert.equal(TOKENS[3].id, "solana-usdc");
});

test("runPublicScorecard probes all 6 curated Mainnet & Testnet endpoints and attaches Soroban registry", async () => {
  const scorecard = await runPublicScorecard({
    fetchFn: makeMockFetch({ protocolVersion: 30, retentionWindow: 120960 })
  });
  assert.equal(scorecard.endpoints.length, CURATED_ENDPOINTS.length);
  assert.equal(scorecard.summary.total, 6);
  assert.equal(scorecard.summary.mainnetCount, 4);
  assert.equal(scorecard.summary.testnetCount, 2);
  assert.equal(scorecard.summary.ready, 6);
  assert.equal(scorecard.summary.avgScore, 100);
  assert.match(scorecard.registry.contractId, /^C[A-Z2-7]{55}$/);
  assert.equal(scorecard.registry.attestationCount, 6);
});

test("GET /api/scorecard and GET /api/registry return 200 JSON from Worker router", async () => {
  const mockFetch = makeMockFetch();
  const res = await handleRequest(new Request("https://watch.local/api/scorecard"), {}, {}, mockFetch);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.summary.ready, 6);

  const regRes = await handleRequest(new Request("https://watch.local/api/registry"), {}, {}, mockFetch);
  assert.equal(regRes.status, 200);
  const reg = await regRes.json();
  assert.equal(reg.contractId, getRegistryManifest().contractId);
});

test("CI gate parseArgs parses flags, comma-separated URLs, and env fallbacks", () => {
  const opts = parseArgs(
    [
      "--urls",
      "https://horizon.stellar.org,https://mainnet.sorobanrpc.com",
      "--target-protocol",
      "30",
      "--min-score=90",
      "--max-lag",
      "12",
      "--require-retention-healthy=false",
      "--json"
    ],
    {}
  );
  assert.deepEqual(opts.urls, ["https://horizon.stellar.org", "https://mainnet.sorobanrpc.com"]);
  assert.equal(opts.targetProtocol, 30);
  assert.equal(opts.minScore, 90);
  assert.equal(opts.maxLag, 12);
  assert.equal(opts.requireRetentionHealthy, false);
  assert.equal(opts.json, true);
});

test("CI gate evaluateGate passes healthy endpoints and fails on protocol drift, low score, lag, or retention gap", () => {
  const healthy = {
    url: "https://mainnet.sorobanrpc.com",
    endpointType: "rpc",
    score: 100,
    severity: "READY",
    protocol: { current: 30 },
    lag: { ledgers: 1, latestLedger: 66158500 },
    retention: { status: "HEALTHY" }
  };
  const degraded = {
    url: "https://stale-rpc.example.com",
    endpointType: "rpc",
    score: 55,
    severity: "CRITICAL",
    protocol: { current: 29 },
    lag: { ledgers: 45, latestLedger: 66158455 },
    retention: { status: "RETENTION_GAP" }
  };

  const passRes = evaluateGate([healthy], {
    targetProtocol: 30,
    minScore: 90,
    maxLag: 15,
    requireRetentionHealthy: true
  });
  assert.equal(passRes.passed, true);
  assert.equal(passRes.summary.passedCount, 1);

  const failRes = evaluateGate([healthy, degraded], {
    targetProtocol: 30,
    minScore: 90,
    maxLag: 15,
    requireRetentionHealthy: true
  });
  assert.equal(failRes.passed, false);
  assert.equal(failRes.summary.failedCount, 1);
  assert.equal(failRes.evaluations[1].failures.length, 4);

  const md = formatMarkdownSummary(failRes);
  assert.ok(md.includes("FAIL"));
  assert.ok(md.includes("stale-rpc.example.com"));
});
