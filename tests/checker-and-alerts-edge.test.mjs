import test from "node:test";
import assert from "node:assert/strict";
import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "../worker/src/checker.js";
import { parseArgs, evaluateGate } from "../scripts/readiness-gate.mjs";
import { dispatchAlert } from "../worker/src/alerts.js";

test("DEFAULT_TARGET_PROTOCOL is 30", () => {
  assert.equal(DEFAULT_TARGET_PROTOCOL, 30);
});

test("checkEndpoint handles unreachable endpoint gracefully with CRITICAL severity", async () => {
  const report = await checkEndpoint({
    url: "https://unreachable.invalid",
    timeoutMs: 500,
    fetchFn: async () => {
      throw new Error("ECONNREFUSED");
    }
  });
  assert.equal(report.severity, "CRITICAL");
  assert.ok(report.score < 100);
});

test("parseArgs applies defaults when no flags provided", () => {
  const parsed = parseArgs([]);
  assert.ok(Array.isArray(parsed.urls));
  assert.equal(parsed.targetProtocol, 30);
  assert.equal(parsed.minScore, 80);
});

test("evaluateGate rejects report when score is below minScore", () => {
  const res = evaluateGate(
    [
      {
        url: "https://rpc.example",
        severity: "WARNING",
        score: 72,
        protocol: { current: 30, aligned: true },
        lag: { ledgers: 1 },
        retention: { status: "HEALTHY" }
      }
    ],
    { targetProtocol: 30, minScore: 90, maxLag: 15, requireRetentionHealthy: true }
  );
  assert.equal(res.passed, false);
});

test("evaluateGate rejects report when lag exceeds maxLag", () => {
  const res = evaluateGate(
    [
      {
        url: "https://rpc.example",
        severity: "WARNING",
        score: 95,
        protocol: { current: 30, aligned: true },
        lag: { ledgers: 42 },
        retention: { status: "HEALTHY" }
      }
    ],
    { targetProtocol: 30, minScore: 90, maxLag: 15, requireRetentionHealthy: true }
  );
  assert.equal(res.passed, false);
});

test("dispatchAlert builds dry-run Telegram, Discord, and Webhook alert previews cleanly", async () => {
  const report = {
    url: "https://soroban-testnet.stellar.org",
    severity: "READY",
    score: 100,
    endpointType: "rpc",
    protocol: { current: 30, target: 30, aligned: true },
    retention: { status: "HEALTHY", estimatedDays: 7 },
    lag: { ledgers: 0, latestLedger: 6459500 },
    checks: []
  };

  const tg = await dispatchAlert({ report, channel: "telegram", chatId: "12345", dryRun: true });
  assert.equal(tg.dryRun, true);
  assert.equal(tg.channel, "telegram");

  const dc = await dispatchAlert({ report, channel: "discord", dryRun: true });
  assert.equal(dc.dryRun, true);
  assert.equal(dc.channel, "discord");

  const wh = await dispatchAlert({ report, channel: "webhook", dryRun: true });
  assert.equal(wh.dryRun, true);
  assert.equal(wh.channel, "webhook");
});

test("dispatchAlert flags delivery failure gracefully when webhook returns HTTP 500", async () => {
  const report = {
    url: "https://soroban-testnet.stellar.org",
    severity: "CRITICAL",
    score: 40,
    endpointType: "rpc",
    protocol: { current: 29, target: 30, aligned: false },
    retention: { status: "GAP_DETECTED", estimatedDays: 2 },
    lag: { ledgers: 20, latestLedger: 6459500 },
    checks: []
  };
  const res = await dispatchAlert({
    report,
    channel: "webhook",
    targetUrl: "https://hooks.example.test/alert",
    dryRun: false,
    fetchFn: async () => new Response("Server Error", { status: 500 })
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 500);
});
