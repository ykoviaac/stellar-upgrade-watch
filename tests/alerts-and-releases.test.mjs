import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTelegramPayload,
  buildDiscordPayload,
  buildWebhookPayload,
  dispatchAlert,
  runCanarySuite
} from "../worker/src/alerts.js";
import { extractProtocolVersion, getReleaseWatcherSnapshot } from "../worker/src/releases.js";

const sampleDegradedReport = {
  url: "https://rpc.example.org",
  endpointType: "rpc",
  severity: "CRITICAL",
  score: 40,
  protocol: { current: 28, target: 30, aligned: false },
  retention: { status: "GAP_DETECTED", observedLedgers: 10000, coveragePct: 8.27 },
  checks: [
    { id: "protocol-version", label: "Protocol Upgrade Readiness", status: "CRITICAL", detail: "Behind by 2 versions." }
  ],
  checkedAt: "2026-12-22T20:00:00.000Z"
};

test("alert payload builders format Telegram, Discord, and signed Webhook payloads", async () => {
  const tg = buildTelegramPayload(sampleDegradedReport, "12345");
  assert.equal(tg.chat_id, "12345");
  assert.match(tg.text, /CRITICAL/);

  const dc = buildDiscordPayload(sampleDegradedReport);
  assert.equal(dc.embeds[0].color, 0xef4444);
  assert.match(dc.embeds[0].title, /CRITICAL/);

  const wh = buildWebhookPayload(sampleDegradedReport);
  assert.equal(wh.event, "stellar.upgrade_watch.canary");

  const dryRes = await dispatchAlert({
    channel: "webhook",
    report: sampleDegradedReport,
    webhookSecret: "test-webhook-secret",
    dryRun: true
  });
  assert.equal(dryRes.ok, true);
  assert.equal(dryRes.dryRun, true);
  assert.match(dryRes.headers["x-suw-signature"], /^sha256=[a-f0-9]{64}$/);
});

test("runCanarySuite triggers alerts only for degraded targets", async () => {
  let calledAlertUrl = null;
  const mockFetch = async (url, opts) => {
    if (url === "https://alerts.example.org/hook") {
      calledAlertUrl = url;
      return new Response("ok", { status: 200 });
    }
    const body = JSON.parse(opts.body);
    if (body.method === "getHealth") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { status: "unhealthy", latestLedger: 100, oldestLedger: 90 }
      }));
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: 28 } }));
  };

  const summary = await runCanarySuite({
    targets: ["https://bad-rpc.example.org"],
    alertChannel: "webhook",
    alertTargetUrl: "https://alerts.example.org/hook",
    dryRun: false,
    fetchFn: mockFetch
  });

  assert.equal(summary.totalTargets, 1);
  assert.equal(summary.degradedCount, 1);
  assert.equal(summary.alertsTriggered, 1);
  assert.equal(calledAlertUrl, "https://alerts.example.org/hook");
});

test("release watcher parses protocol versions and gracefully falls back on API error", async () => {
  assert.equal(extractProtocolVersion("v30.0.1"), 30);
  assert.equal(extractProtocolVersion("Protocol 31 RC"), 31);

  const fallback = await getReleaseWatcherSnapshot({
    fetchFn: async () => new Response("rate limited", { status: 403 })
  });
  assert.equal(fallback.source, "seed-fallback");
  assert.ok(fallback.core.length >= 1);
  assert.ok(fallback.rpc.length >= 1);
  assert.equal(fallback.latestProtocol, 30);
});
