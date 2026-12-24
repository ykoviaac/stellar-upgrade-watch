#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — Zero-Dependency On-Chain & Live Infrastructure Verifier
 *
 * Run with: npm run verify:onchain
 *
 * Independently verifies against live Stellar Testnet & Mainnet RPC/Horizon:
 *   1. Deployed Soroban Testnet ReadinessRegistry WASM upload & deploy transactions
 *   2. All anchored live Mainnet & Testnet record_attestation Testnet tx hashes
 *   3. Original v1 manageData readiness proof transaction on Testnet Horizon
 *   4. Live Mainnet & Testnet RPC/Horizon endpoint health & Protocol 30 readiness
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const registryPath = path.resolve(__dirname, "../config/registry.json");
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));

const TIMEOUT_MS = 10000;

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // ignore non-json
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall(rpcUrl, method, params = undefined) {
  const body = { jsonrpc: "2.0", id: 1, method };
  if (params !== undefined) body.params = params;
  const res = await fetchJson(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok || !res.json || res.json.error) {
    throw new Error(`RPC ${method} failed (HTTP ${res.status})`);
  }
  return res.json.result;
}

async function verifySorobanTx(label, txHash) {
  try {
    const result = await rpcCall(registry.rpcUrl, "getTransaction", { hash: txHash });
    const ok = result?.status === "SUCCESS";
    return {
      category: "Soroban Testnet",
      label,
      passed: ok,
      detail: ok
        ? `SUCCESS · ledger ${result.ledger} · ${txHash.slice(0, 12)}…`
        : `status=${result?.status || "UNKNOWN"}`
    };
  } catch (err) {
    return { category: "Soroban Testnet", label, passed: false, detail: err?.message || String(err) };
  }
}

async function verifyHorizonTx(label, txHash) {
  try {
    const res = await fetchJson(`${registry.horizonTestnetUrl}/transactions/${txHash}`);
    const ok = res.ok && res.json?.successful === true;
    return {
      category: "Testnet Horizon",
      label,
      passed: ok,
      detail: ok
        ? `SUCCESS · ledger ${res.json.ledger} · ${txHash.slice(0, 12)}…`
        : `HTTP ${res.status}`
    };
  } catch (err) {
    return { category: "Testnet Horizon", label, passed: false, detail: err?.message || String(err) };
  }
}

async function verifyLiveEndpoint(att) {
  try {
    if (att.endpointType === "horizon") {
      const res = await fetchJson(att.url);
      const proto = res.json?.current_protocol_version;
      const ok = res.ok && Number(proto) >= 30;
      return {
        category: `Live ${att.network}`,
        label: att.name,
        passed: ok,
        detail: ok
          ? `P${proto} · ledger ${res.json.history_latest_ledger} · ${res.json.horizon_version?.split("-")[0]}`
          : `HTTP ${res.status} proto=${proto}`
      };
    } else {
      const [health, latest] = await Promise.all([
        rpcCall(att.url, "getHealth"),
        rpcCall(att.url, "getLatestLedger")
      ]);
      const ok = health?.status === "healthy" && Number(latest?.protocolVersion) >= 30;
      return {
        category: `Live ${att.network}`,
        label: att.name,
        passed: ok,
        detail: ok
          ? `P${latest.protocolVersion} · ledger ${health.latestLedger} · window ${health.ledgerRetentionWindow}`
          : `status=${health?.status} proto=${latest?.protocolVersion}`
      };
    }
  } catch (err) {
    return { category: `Live ${att.network}`, label: att.name, passed: false, detail: err?.message || String(err) };
  }
}

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

async function run() {
  console.log("\nStellar Upgrade Watch — Independent On-Chain & Live Infrastructure Verifier");
  console.log("============================================================================");
  console.log(`Soroban Testnet Contract : ${registry.contractId}`);
  console.log(`Stellar Expert Explorer  : ${registry.contractExplorerUrl}\n`);

  const checks = await Promise.all([
    verifySorobanTx("WASM Upload Tx", registry.uploadTxHash),
    verifySorobanTx("Contract Deploy Tx", registry.deployTxHash),
    ...(registry.attestations || []).map((a) =>
      verifySorobanTx(`Attestation #${a.attestationIndex} (${a.endpointId})`, a.txHash)
    ),
    verifyHorizonTx("v1 manageData Proof Tx", registry.legacyManageDataProof.txHash),
    ...(registry.attestations || []).map((a) => verifyLiveEndpoint(a))
  ]);

  console.log(`${pad("STATUS", 8)} ${pad("CATEGORY", 18)} ${pad("CHECK", 38)} DETAIL`);
  console.log("-".repeat(110));
  for (const c of checks) {
    console.log(
      `${pad(c.passed ? "[PASS]" : "[FAIL]", 8)} ${pad(c.category, 18)} ${pad(c.label, 38)} ${c.detail}`
    );
  }

  const passedCount = checks.filter((c) => c.passed).length;
  console.log("-".repeat(110));
  console.log(`TOTAL: ${passedCount}/${checks.length} checks PASSED\n`);

  process.exit(passedCount === checks.length ? 0 : 1);
}

run().catch((err) => {
  console.error("Verifier failed:", err?.message || err);
  process.exit(1);
});
