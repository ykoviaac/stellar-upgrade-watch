import test from "node:test";
import assert from "node:assert/strict";
import {
  checkEndpoint,
  evaluateRetentionWindow,
  validateContractId,
  SEVEN_DAY_LEDGERS
} from "../worker/src/checker.js";

test("evaluateRetentionWindow flags HEALTHY, PARTIAL_RETENTION, and GAP_DETECTED", () => {
  const healthy = evaluateRetentionWindow({
    latestLedger: 6400000,
    oldestLedger: 6400000 - SEVEN_DAY_LEDGERS + 1,
    ledgerRetentionWindow: SEVEN_DAY_LEDGERS
  });
  assert.equal(healthy.status, "HEALTHY");
  assert.equal(healthy.coveragePct, 100);

  const partial = evaluateRetentionWindow({
    latestLedger: 6400000,
    oldestLedger: 6400000 - 90000,
    ledgerRetentionWindow: 90000
  });
  assert.equal(partial.status, "PARTIAL_RETENTION");
  assert.ok(partial.coveragePct > 50 && partial.coveragePct < 95);

  const gap = evaluateRetentionWindow({
    latestLedger: 6400000,
    oldestLedger: 6400000 - 17280, // ~1 day
    ledgerRetentionWindow: 17280
  });
  assert.equal(gap.status, "GAP_DETECTED");
  assert.ok(gap.coveragePct < 20);
});

test("validateContractId accepts 56-char C... StrKeys and rejects invalid values", () => {
  assert.equal(validateContractId("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4"), true);
  assert.equal(validateContractId("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"), false);
  assert.equal(validateContractId("not-a-contract"), false);
});

test("checkEndpoint scores healthy P30 RPC with full 7-day retention as READY (100)", async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getHealth") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          status: "healthy",
          latestLedger: 6400000,
          latestLedgerCloseTime: String(nowSec - 5),
          oldestLedger: 6400000 - 120959,
          ledgerRetentionWindow: 120960
        }
      }));
    }
    if (body.method === "getLatestLedger") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { sequence: 6400000, protocolVersion: 30, headerXdr: "AAAA", metadataXdr: "BBBB" }
      }));
    }
    if (body.method === "getVersionInfo") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { version: "30.0.1", captiveCoreVersion: "stellar-core 30.0.0", protocolVersion: 30 }
      }));
    }
    if (body.method === "getEvents") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { events: [] } }));
    }
    return new Response("{}", { status: 404 });
  };

  const report = await checkEndpoint({
    url: "https://soroban-testnet.stellar.org",
    contracts: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
    targetProtocolVersion: 30,
    fetchFn: mockFetch
  });

  assert.equal(report.endpointType, "rpc");
  assert.equal(report.severity, "READY");
  assert.equal(report.score, 100);
  assert.equal(report.protocol.aligned, true);
  assert.equal(report.retention.status, "HEALTHY");
  assert.equal(report.contracts.length, 1);
  assert.equal(report.contracts[0].status, "PASS");
});

test("checkEndpoint flags CRITICAL on behind-protocol RPC with 7-day retention gap", async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getHealth") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          status: "healthy",
          latestLedger: 6400000,
          latestLedgerCloseTime: String(nowSec - 5),
          oldestLedger: 6390000, // only 10k ledgers
          ledgerRetentionWindow: 10000
        }
      }));
    }
    if (body.method === "getLatestLedger") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { sequence: 6400000, protocolVersion: 28 }
      }));
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: 28 } }));
  };

  const report = await checkEndpoint({
    url: "https://rpc.example.org",
    targetProtocolVersion: 30,
    fetchFn: mockFetch
  });

  assert.equal(report.severity, "CRITICAL");
  assert.equal(report.retention.status, "GAP_DETECTED");
  assert.ok(report.score < 60);
});

test("checkEndpoint detects Horizon ingestion lag and protocol readiness", async () => {
  const mockFetch = async (_url, opts) => {
    if (opts?.method === "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    return new Response(JSON.stringify({
      horizon_version: "30.0.1",
      core_version: "stellar-core 30.1.0",
      current_protocol_version: 30,
      core_supported_protocol_version: 30,
      history_latest_ledger: 6394700,
      core_latest_ledger: 6394750, // 50 ledger lag -> CRITICAL
      history_elder_ledger: 128,
      network_passphrase: "Test SDF Network ; September 2015"
    }));
  };

  const report = await checkEndpoint({
    url: "https://horizon-testnet.stellar.org",
    targetProtocolVersion: 30,
    fetchFn: mockFetch
  });

  assert.equal(report.endpointType, "horizon");
  assert.equal(report.lag.ledgers, 50);
  assert.equal(report.lag.status, "CRITICAL");
  assert.equal(report.severity, "CRITICAL");
});
