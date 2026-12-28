/**
 * Stellar Upgrade Watch — Cloudflare Worker Entry Point
 * Handles HTTP API routes (/api/check, /api/x402/check, /api/releases, /api/canary/run, /api/alerts/test, /api/orders, /api/verify)
 * and Cron trigger scheduled ingestion health canary checks.
 */

import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "./checker.js";
import { getReleaseWatcherSnapshot } from "./releases.js";
import { runPublicScorecard, getRegistryManifest } from "./scorecard.js";
import { runUpgradeWatcher, CURATED_WATCHED_CONTRACTS } from "./upgrades.js";
import { dispatchAlert, runCanarySuite } from "./alerts.js";
import { PLANS, TOKENS, X402_CONFIG, createOrder, verifyPaymentAndIssueLicense, getRecipientAddress } from "./payments.js";
import { handleX402Check } from "./x402.js";

function corsHeaders(env) {
  return {
    "access-control-allow-origin": env?.ALLOWED_ORIGIN || "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization, x-payment",
    "access-control-expose-headers": "x-payment-required, payment-required, x-payment-response"
  };
}

function jsonResponse(data, status = 200, env = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(env)
    }
  });
}

export async function handleRequest(request, env = {}, ctx = {}, fetchFn = globalThis.fetch) {
  const headers = corsHeaders(env);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  try {
    if (path === "/api/health" && request.method === "GET") {
      return jsonResponse(
        {
          ok: true,
          service: "stellar-upgrade-watch",
          targetProtocolVersion: Number(env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL),
          timestamp: new Date().toISOString()
        },
        200,
        env
      );
    }

    if (path === "/api/plans" && request.method === "GET") {
      const tokens = TOKENS.map((t) => ({
        ...t,
        recipient: getRecipientAddress(t, env)
      }));
      return jsonResponse({ plans: PLANS, tokens, x402: X402_CONFIG }, 200, env);
    }

    if ((path === "/api/check" || path === "/check") && (request.method === "GET" || request.method === "POST")) {
      let targetUrl = url.searchParams.get("url");
      let contracts = url.searchParams.get("contracts") || "";
      let targetProtocolVersion = Number(
        url.searchParams.get("targetProtocol") || env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL
      );

      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        targetUrl = body.url || targetUrl;
        contracts = body.contracts ?? contracts;
        if (body.targetProtocol) targetProtocolVersion = Number(body.targetProtocol);
      }

      if (!targetUrl) {
        return jsonResponse({ error: "Missing required parameter: url" }, 400, env);
      }

      const report = await checkEndpoint({
        url: targetUrl,
        contracts,
        targetProtocolVersion,
        fetchFn
      });
      return jsonResponse(report, 200, env);
    }

    if (path === "/api/x402/check" && request.method === "GET") {
      return handleX402Check({ request, env, fetchFn, corsHeaders: headers });
    }

    if (path === "/api/scorecard" && request.method === "GET") {
      const targetProtocolVersion = Number(
        url.searchParams.get("targetProtocol") || env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL
      );
      const scorecard = await runPublicScorecard({ targetProtocolVersion, fetchFn });
      return jsonResponse(scorecard, 200, env);
    }

    if (path === "/api/registry" && request.method === "GET") {
      return jsonResponse(getRegistryManifest(), 200, env);
    }

    if (path === "/api/upgrades" && (request.method === "GET" || request.method === "POST")) {
      let targets = CURATED_WATCHED_CONTRACTS;
      let includeEvents = url.searchParams.get("events") !== "false";

      if (request.method === "GET") {
        const contractsParam = url.searchParams.get("contracts");
        const networkParam = (url.searchParams.get("network") || "testnet").toLowerCase();
        const baselineParam = url.searchParams.get("baseline") || null;
        if (contractsParam) {
          targets = contractsParam
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean)
            .map((contractId) => ({
              contractId,
              label: `Watched ${contractId.slice(0, 8)}…`,
              network: networkParam,
              category: "Custom",
              baselineWasmHash: baselineParam
            }));
        }
      } else {
        const body = await request.json().catch(() => ({}));
        if (Array.isArray(body.contracts) && body.contracts.length > 0) {
          targets = body.contracts.map((item) =>
            typeof item === "string"
              ? { contractId: item.trim(), network: body.network || "testnet", category: "Custom" }
              : item
          );
        }
        if (typeof body.includeEvents === "boolean") includeEvents = body.includeEvents;
      }

      const feed = await runUpgradeWatcher({ contracts: targets, includeEvents, fetchFn });
      return jsonResponse(feed, 200, env);
    }

    if (path === "/api/releases" && request.method === "GET") {
      const snapshot = await getReleaseWatcherSnapshot({ fetchFn });
      return jsonResponse(snapshot, 200, env);
    }

    if (path === "/api/alerts/test" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const channel = body.channel || "webhook";
      const report = body.report || {
        url: "https://soroban-testnet.stellar.org",
        endpointType: "rpc",
        severity: "WARN",
        score: 76,
        protocol: { current: 29, target: 30, aligned: false },
        retention: { status: "PARTIAL_RETENTION", observedLedgers: 95000, coveragePct: 78.54 },
        checks: [
          {
            id: "protocol-version",
            label: "Protocol Upgrade Readiness (Target P30)",
            status: "WARN",
            detail: "Running Protocol 29, behind target P30 by 1 version(s)."
          }
        ],
        checkedAt: new Date().toISOString()
      };

      const result = await dispatchAlert({
        channel,
        targetUrl: body.targetUrl || "",
        chatId: body.chatId || "<TELEGRAM_CHAT_ID>",
        report,
        webhookSecret: env?.ALERT_WEBHOOK_SECRET || "",
        dryRun: body.dryRun !== false,
        fetchFn
      });
      return jsonResponse(result, 200, env);
    }

    if (path === "/api/canary/run" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const targets =
        Array.isArray(body.targets) && body.targets.length > 0
          ? body.targets
          : String(env?.DEFAULT_CANARY_TARGETS || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);

      const summary = await runCanarySuite({
        targets,
        targetProtocolVersion: Number(env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL),
        alertChannel: body.channel || "webhook",
        alertTargetUrl: body.alertTargetUrl || "",
        chatId: body.chatId || "",
        webhookSecret: env?.ALERT_WEBHOOK_SECRET || "",
        dryRun: body.dryRun !== false,
        fetchFn
      });
      return jsonResponse(summary, 200, env);
    }

    if (path === "/api/orders" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const order = await createOrder({
        planId: body.planId || "starter",
        tokenId: body.tokenId || "stellar-usdc",
        env,
        fetchFn
      });
      return jsonResponse(order, 201, env);
    }

    if (path === "/api/verify" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      let order = body.order || null;
      if (!order && body.orderId && env?.WATCH_KV) {
        const stored = await env.WATCH_KV.get(`order:${body.orderId}`);
        if (stored) order = JSON.parse(stored);
      }
      const result = await verifyPaymentAndIssueLicense({
        order,
        txHash: body.txHash,
        env,
        fetchFn
      });
      return jsonResponse(result, result.verified ? 200 : 400, env);
    }

    return jsonResponse({ error: "Not found", path }, 404, env);
  } catch (err) {
    return jsonResponse(
      { error: err?.message || "Internal server error" },
      500,
      env
    );
  }
}

export async function handleScheduled(event, env = {}, ctx = {}, fetchFn = globalThis.fetch) {
  const targets = String(env?.DEFAULT_CANARY_TARGETS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const summary = await runCanarySuite({
    targets,
    targetProtocolVersion: Number(env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL),
    alertChannel: env?.ALERT_CHANNEL || "webhook",
    alertTargetUrl: env?.ALERT_TARGET_URL || "",
    chatId: env?.TELEGRAM_CHAT_ID || "",
    webhookSecret: env?.ALERT_WEBHOOK_SECRET || "",
    dryRun: !env?.ALERT_TARGET_URL,
    fetchFn
  });

  if (env?.WATCH_KV) {
    await env.WATCH_KV.put("canary:last_run", JSON.stringify(summary), { expirationTtl: 86400 });
  }
  return summary;
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
  scheduled(event, env, ctx) {
    ctx?.waitUntil?.(handleScheduled(event, env, ctx));
  }
};
