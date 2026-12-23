/**
 * Stellar Upgrade Watch — Scheduled Ingestion Canary & Alert Dispatcher
 * Supports Telegram, Discord, and Generic Signed Webhooks with dryRun test mode.
 */

import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "./checker.js";

export function buildTelegramPayload(report, chatId = "<TELEGRAM_CHAT_ID>") {
  const icon = report.severity === "READY" ? "✅" : report.severity === "WARN" ? "⚠️" : "🚨";
  const failedLines = (report.checks || [])
    .filter((c) => c.status !== "PASS")
    .map((c) => `• [${c.status}] ${c.label}: ${c.detail}`);

  const text = [
    `${icon} *Stellar Upgrade Watch — ${report.severity}* (Score: ${report.score}/100)`,
    `Endpoint: \`${report.url}\` (${report.endpointType})`,
    `Protocol: P${report.protocol?.current ?? "?"} / Target P${report.protocol?.target ?? DEFAULT_TARGET_PROTOCOL}`,
    report.retention ? `7d Retention: ${report.retention.status} (${report.retention.coveragePct}%)` : null,
    failedLines.length > 0 ? `\n*Findings:*\n${failedLines.join("\n")}` : "\nAll upgrade & retention checks passed."
  ]
    .filter(Boolean)
    .join("\n");

  return {
    chat_id: chatId,
    parse_mode: "Markdown",
    disable_web_page_preview: true,
    text
  };
}

export function buildDiscordPayload(report) {
  const color =
    report.severity === "READY" ? 0x10b981 : report.severity === "WARN" ? 0xf59e0b : 0xef4444;

  const fields = [
    { name: "Endpoint", value: report.url, inline: false },
    { name: "Type", value: String(report.endpointType).toUpperCase(), inline: true },
    { name: "Score", value: `${report.score}/100`, inline: true },
    {
      name: "Protocol",
      value: `P${report.protocol?.current ?? "?"} (Target P${report.protocol?.target ?? DEFAULT_TARGET_PROTOCOL})`,
      inline: true
    }
  ];

  if (report.retention) {
    fields.push({
      name: "7-Day Retention",
      value: `${report.retention.status} (${report.retention.coveragePct}% / ${report.retention.observedLedgers?.toLocaleString?.() ?? 0} ledgers)`,
      inline: false
    });
  }

  const issues = (report.checks || []).filter((c) => c.status !== "PASS");
  if (issues.length > 0) {
    fields.push({
      name: "Action Required",
      value: issues.map((c) => `[${c.status}] ${c.label}: ${c.detail}`).join("\n").slice(0, 1000),
      inline: false
    });
  }

  return {
    username: "Stellar Upgrade Watch",
    embeds: [
      {
        title: `Stellar Upgrade Watch — ${report.severity}`,
        color,
        fields,
        timestamp: report.checkedAt || new Date().toISOString()
      }
    ]
  };
}

export function buildWebhookPayload(report) {
  return {
    event: "stellar.upgrade_watch.canary",
    version: "1.0",
    severity: report.severity,
    score: report.score,
    endpoint: report.url,
    endpointType: report.endpointType,
    protocol: report.protocol,
    lag: report.lag,
    retention: report.retention,
    checks: report.checks,
    checkedAt: report.checkedAt || new Date().toISOString()
  };
}

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function dispatchAlert({
  channel,
  targetUrl,
  chatId,
  report,
  webhookSecret = "",
  dryRun = true,
  fetchFn = globalThis.fetch
}) {
  let payload;
  let endpoint = targetUrl || "";
  const headers = { "content-type": "application/json" };

  if (channel === "telegram") {
    payload = buildTelegramPayload(report, chatId);
  } else if (channel === "discord") {
    payload = buildDiscordPayload(report);
  } else if (channel === "webhook") {
    payload = buildWebhookPayload(report);
    if (webhookSecret) {
      headers["x-suw-signature"] = `sha256=${await hmacHex(webhookSecret, JSON.stringify(payload))}`;
    }
  } else {
    throw new Error(`Unsupported alert channel: ${channel}`);
  }

  if (dryRun || !endpoint) {
    return {
      ok: true,
      dryRun: true,
      channel,
      endpoint: endpoint || "(dry-run — no external URL called)",
      headers,
      payload
    };
  }

  const res = await fetchFn(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });

  return {
    ok: res.ok,
    dryRun: false,
    channel,
    status: res.status,
    endpoint,
    payload
  };
}

export async function runCanarySuite({
  targets = [],
  targetProtocolVersion = DEFAULT_TARGET_PROTOCOL,
  alertChannel = "webhook",
  alertTargetUrl = "",
  chatId = "",
  webhookSecret = "",
  dryRun = true,
  fetchFn = globalThis.fetch
}) {
  const reports = [];
  const alerts = [];

  for (const target of targets) {
    const url = typeof target === "string" ? target : target.url;
    const contracts = typeof target === "string" ? [] : target.contracts || [];
    const report = await checkEndpoint({
      url,
      contracts,
      targetProtocolVersion,
      fetchFn
    });
    reports.push(report);

    if (report.severity !== "READY") {
      const dispatched = await dispatchAlert({
        channel: alertChannel,
        targetUrl: alertTargetUrl,
        chatId,
        report,
        webhookSecret,
        dryRun,
        fetchFn
      });
      alerts.push(dispatched);
    }
  }

  return {
    ranAt: new Date().toISOString(),
    totalTargets: targets.length,
    degradedCount: reports.filter((r) => r.severity !== "READY").length,
    alertsTriggered: alerts.length,
    dryRun,
    reports,
    alerts
  };
}
