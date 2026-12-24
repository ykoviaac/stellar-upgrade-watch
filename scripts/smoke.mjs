/**
 * Worker end-to-end smoke test (offline, zero external calls).
 */
import assert from "node:assert/strict";
import { handleRequest } from "../worker/src/index.js";

const mockEnv = {
  SOLANA_PUBLIC_ADDRESS: "<SOLANA_PUBLIC_ADDRESS>",
  STELLAR_PUBLIC_ADDRESS: "<STELLAR_PUBLIC_ADDRESS>",
  TARGET_PROTOCOL_VERSION: "30",
  SIGNING_SECRET: "smoke-test-signing-secret-32-chars-ok"
};

const mockFetch = async (url, opts) => {
  if (opts?.method === "POST") {
    const body = JSON.parse(opts.body);
    if (body.method === "getHealth") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          status: "healthy",
          latestLedger: 6400000,
          latestLedgerCloseTime: String(Math.floor(Date.now() / 1000) - 4),
          oldestLedger: 6279041,
          ledgerRetentionWindow: 120960
        }
      }), { status: 200 });
    }
    if (body.method === "getLatestLedger") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { sequence: 6400000, protocolVersion: 30, headerXdr: "AAAA" }
      }), { status: 200 });
    }
    if (body.method === "getVersionInfo") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { version: "30.0.1", captiveCoreVersion: "stellar-core 30.0.0", protocolVersion: 30 }
      }), { status: 200 });
    }
  }
  return new Response(JSON.stringify({}), { status: 404 });
};

async function run() {
  const health = await handleRequest(new Request("https://watch.local/api/health"), mockEnv, {}, mockFetch);
  assert.equal(health.status, 200);

  const plans = await handleRequest(new Request("https://watch.local/api/plans"), mockEnv, {}, mockFetch);
  assert.equal(plans.status, 200);
  const plansData = await plans.json();
  assert.equal(plansData.plans.length, 4);
  assert.equal(plansData.tokens[0].id, "stellar-usdc");

  const check = await handleRequest(
    new Request("https://watch.local/api/check?url=https://soroban-testnet.stellar.org"),
    mockEnv,
    {},
    mockFetch
  );
  assert.equal(check.status, 200);
  const report = await check.json();
  assert.equal(report.severity, "READY");
  assert.equal(report.score, 100);
  assert.equal(report.retention.status, "HEALTHY");

  const x402 = await handleRequest(
    new Request("https://watch.local/api/x402/check?url=https://soroban-testnet.stellar.org"),
    mockEnv,
    {},
    mockFetch
  );
  assert.equal(x402.status, 402);
  assert.ok(x402.headers.get("x-payment-required"));

  const alert = await handleRequest(
    new Request("https://watch.local/api/alerts/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: "discord", dryRun: true })
    }),
    mockEnv,
    {},
    mockFetch
  );
  assert.equal(alert.status, 200);
  const alertJson = await alert.json();
  assert.equal(alertJson.dryRun, true);

  const order = await handleRequest(
    new Request("https://watch.local/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId: "starter", tokenId: "solana-usdt" })
    }),
    mockEnv,
    {},
    mockFetch
  );
  assert.equal(order.status, 201);
  const orderJson = await order.json();
  assert.equal(orderJson.recipient, "<SOLANA_PUBLIC_ADDRESS>");

  const scorecard = await handleRequest(new Request("https://watch.local/api/scorecard"), mockEnv, {}, mockFetch);
  assert.equal(scorecard.status, 200);
  const scorecardJson = await scorecard.json();
  assert.equal(scorecardJson.endpoints.length, 6);
  assert.ok(scorecardJson.registry.contractId.startsWith("C"));

  const registry = await handleRequest(new Request("https://watch.local/api/registry"), mockEnv, {}, mockFetch);
  assert.equal(registry.status, 200);
  const registryJson = await registry.json();
  assert.equal(registryJson.attestations.length, 6);

  const stellarOrder = await handleRequest(
    new Request("https://watch.local/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId: "starter" })
    }),
    mockEnv,
    {},
    mockFetch
  );
  assert.equal(stellarOrder.status, 201);
  const stellarOrderJson = await stellarOrder.json();
  assert.equal(stellarOrderJson.tokenId, "stellar-usdc");
  assert.equal(stellarOrderJson.recipient, "<STELLAR_PUBLIC_ADDRESS>");

  console.log("Worker smoke tests PASSED (9/9 routes verified).");
}

run();
