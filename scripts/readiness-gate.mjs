#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — Zero-Dependency CI Readiness Gate CLI
 * Checks one or more Stellar RPC / Horizon URLs against protocol-upgrade,
 * readiness score, ledger lag, and 7-day RPC event-retention thresholds.
 *
 * Exits 0 when all endpoints pass, or 1 when any endpoint violates a gate threshold.
 */

import fs from "node:fs";
import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "../worker/src/checker.js";

export function parseBool(val, defaultVal = true) {
  if (val === undefined || val === null || val === "") return defaultVal;
  if (typeof val === "boolean") return val;
  const s = String(val).trim().toLowerCase();
  if (["false", "0", "no", "off"].includes(s)) return false;
  if (["true", "1", "yes", "on"].includes(s)) return true;
  return defaultVal;
}

export function parseArgs(argv = [], env = process.env) {
  const urls = [];
  let targetProtocol = Number(env.INPUT_TARGET_PROTOCOL || env.TARGET_PROTOCOL || DEFAULT_TARGET_PROTOCOL);
  let minScore = Number(env.INPUT_MIN_SCORE || env.MIN_SCORE || 80);
  let maxLag = Number(env.INPUT_MAX_LAG || env.MAX_LAG || 30);
  let requireRetentionHealthy = parseBool(
    env.INPUT_REQUIRE_RETENTION_HEALTHY ?? env.REQUIRE_RETENTION_HEALTHY,
    true
  );
  let timeoutMs = Number(env.INPUT_TIMEOUT_MS || env.TIMEOUT_MS || 10000);
  let json = false;

  const envUrls = env.INPUT_URLS || env.READINESS_URLS || "";
  if (envUrls.trim()) {
    for (const u of envUrls.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)) {
      urls.push(u);
    }
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--urls" || arg === "-u") {
      const next = argv[++i] || "";
      for (const u of next.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)) urls.push(u);
    } else if (arg.startsWith("--urls=")) {
      for (const u of arg.slice(7).split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)) urls.push(u);
    } else if (arg === "--target-protocol") {
      targetProtocol = Number(argv[++i]);
    } else if (arg.startsWith("--target-protocol=")) {
      targetProtocol = Number(arg.slice(18));
    } else if (arg === "--min-score") {
      minScore = Number(argv[++i]);
    } else if (arg.startsWith("--min-score=")) {
      minScore = Number(arg.slice(12));
    } else if (arg === "--max-lag") {
      maxLag = Number(argv[++i]);
    } else if (arg.startsWith("--max-lag=")) {
      maxLag = Number(arg.slice(10));
    } else if (arg === "--require-retention-healthy") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        requireRetentionHealthy = parseBool(next, true);
        i++;
      } else {
        requireRetentionHealthy = true;
      }
    } else if (arg.startsWith("--require-retention-healthy=")) {
      requireRetentionHealthy = parseBool(arg.slice(28), true);
    } else if (arg === "--no-require-retention-healthy") {
      requireRetentionHealthy = false;
    } else if (arg === "--timeout-ms") {
      timeoutMs = Number(argv[++i]);
    } else if (arg.startsWith("--timeout-ms=")) {
      timeoutMs = Number(arg.slice(13));
    } else if (arg === "--json") {
      json = true;
    } else if (!arg.startsWith("-")) {
      urls.push(arg);
    }
  }

  return {
    urls: [...new Set(urls)],
    targetProtocol: Number.isFinite(targetProtocol) ? targetProtocol : DEFAULT_TARGET_PROTOCOL,
    minScore: Number.isFinite(minScore) ? minScore : 80,
    maxLag: Number.isFinite(maxLag) ? maxLag : 30,
    requireRetentionHealthy,
    timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 10000,
    json
  };
}

export function evaluateGate(reports, thresholds = {}) {
  const {
    targetProtocol = DEFAULT_TARGET_PROTOCOL,
    minScore = 80,
    maxLag = 30,
    requireRetentionHealthy = true
  } = thresholds;

  const evaluations = reports.map((report) => {
    const failures = [];
    const score = Number(report.score ?? 0);
    const protocol = report.protocol?.current ?? null;
    const lagLedgers = report.lag?.ledgers ?? null;
    const retentionStatus = report.retention?.status ?? "UNKNOWN";

    if (score < minScore) {
      failures.push(`score ${score} < min-score ${minScore}`);
    }
    if (protocol == null || protocol < targetProtocol) {
      failures.push(`protocol ${protocol ?? "unknown"} < target P${targetProtocol}`);
    }
    if (lagLedgers != null && lagLedgers > maxLag) {
      failures.push(`lag ${lagLedgers} ledgers > max-lag ${maxLag}`);
    }
    if (requireRetentionHealthy && retentionStatus !== "HEALTHY") {
      failures.push(`retention ${retentionStatus} != HEALTHY`);
    }

    return {
      url: report.url,
      endpointType: report.endpointType,
      passed: failures.length === 0,
      score,
      severity: report.severity,
      protocol,
      latestLedger: report.lag?.latestLedger ?? null,
      lagLedgers,
      retentionStatus,
      failures
    };
  });

  const passed = evaluations.length > 0 && evaluations.every((e) => e.passed);
  return {
    passed,
    thresholds: { targetProtocol, minScore, maxLag, requireRetentionHealthy },
    summary: {
      total: evaluations.length,
      passedCount: evaluations.filter((e) => e.passed).length,
      failedCount: evaluations.filter((e) => !e.passed).length
    },
    evaluations
  };
}

export function formatMarkdownSummary(result) {
  const lines = [
    `### Stellar Upgrade Watch — CI Readiness Gate (${result.passed ? "PASS" : "FAIL"})`,
    "",
    `Thresholds: Target **P${result.thresholds.targetProtocol}** · Min Score **${result.thresholds.minScore}** · Max Lag **${result.thresholds.maxLag} ledgers** · Retention Healthy Required: **${result.thresholds.requireRetentionHealthy}**`,
    "",
    "| Status | Endpoint | Protocol | Score | Lag | Retention | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- |"
  ];
  for (const e of result.evaluations) {
    lines.push(
      `| ${e.passed ? "PASS" : "FAIL"} | ${e.url} | P${e.protocol ?? "?"} | ${e.score}/100 | ${e.lagLedgers ?? "—"} | ${e.retentionStatus} | ${e.failures.length ? e.failures.join("; ") : "OK"} |`
    );
  }
  return lines.join("\n") + "\n";
}

export async function runGate(argv = process.argv.slice(2), { fetchFn = globalThis.fetch, env = process.env } = {}) {
  const opts = parseArgs(argv, env);
  if (opts.urls.length === 0) {
    opts.urls = ["https://horizon.stellar.org", "https://mainnet.sorobanrpc.com"];
  }

  const reports = await Promise.all(
    opts.urls.map(async (url) => {
      try {
        return await checkEndpoint({
          url,
          targetProtocolVersion: opts.targetProtocol,
          timeoutMs: opts.timeoutMs,
          fetchFn
        });
      } catch (err) {
        return {
          url,
          endpointType: "unknown",
          severity: "CRITICAL",
          score: 0,
          protocol: { current: null, target: opts.targetProtocol, aligned: false },
          lag: { ledgers: null, latestLedger: null },
          retention: { status: "UNREACHABLE" },
          error: err?.message || String(err)
        };
      }
    })
  );

  const result = evaluateGate(reports, opts);

  if (env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, formatMarkdownSummary(result));
    } catch {
      // Ignore summary write failure outside GitHub Actions
    }
  }

  if (env.GITHUB_OUTPUT) {
    try {
      fs.appendFileSync(
        env.GITHUB_OUTPUT,
        `passed=${result.passed}\nsummary-json=${JSON.stringify(result.summary)}\n`
      );
    } catch {
      // Ignore output write failure
    }
  }

  return { opts, result };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  runGate()
    .then(({ opts, result }) => {
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log("\nStellar Upgrade Watch — CI Readiness Gate");
        console.log("==========================================");
        console.log(
          `Thresholds: P${result.thresholds.targetProtocol}+ | min-score ${result.thresholds.minScore} | max-lag ${result.thresholds.maxLag} | retention-healthy=${result.thresholds.requireRetentionHealthy}`
        );
        console.log("");
        for (const e of result.evaluations) {
          const tag = e.passed ? "[PASS]" : "[FAIL]";
          console.log(
            `${tag} ${e.url}  P${e.protocol ?? "?"}  score=${e.score}/100  lag=${e.lagLedgers ?? "?"}  retention=${e.retentionStatus}${e.failures.length ? "  -> " + e.failures.join("; ") : ""}`
          );
        }
        console.log(
          `\nResult: ${result.passed ? "PASS" : "FAIL"} (${result.summary.passedCount}/${result.summary.total} endpoints passed)\n`
        );
      }
      process.exit(result.passed ? 0 : 1);
    })
    .catch((err) => {
      console.error("Readiness gate error:", err?.message || err);
      process.exit(1);
    });
}
