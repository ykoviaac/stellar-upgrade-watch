#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — Zero-Dependency On-Chain & Live Infrastructure Verifier
 *
 * Run with: npm run verify:onchain
 * Optional: node scripts/verify-onchain.mjs --out run.json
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
const rootDir = path.resolve(__dirname, "..");
const registryPath = path.resolve(rootDir, "config/registry.json");
const packagePath = path.resolve(rootDir, "package.json");
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));

const TIMEOUT_MS = 10000;
const EXPLORER_TX_BASE = "https://stellar.expert/explorer/testnet/tx";

function parseArgs(argv) {
  let outFile = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out") {
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) {
        throw new Error("Missing file path after --out");
      }
      outFile = value;
      i += 1;
    } else if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      if (!value) {
        throw new Error("Missing file path after --out");
      }
      outFile = value;
    }
  }
  return { outFile };
}

function explorerTxUrl(txHash) {
  return `${EXPLORER_TX_BASE}/${txHash}`;
}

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
  const explorerUrl = explorerTxUrl(txHash);
  try {
    const result = await rpcCall(registry.rpcUrl, "getTransaction", { hash: txHash });
    const ok = result?.status === "SUCCESS";
    const ledger = result?.ledger ?? null;
    const status = result?.status || "UNKNOWN";
    return {
      kind: "onchain",
      category: "Soroban Testnet",
      label,
      passed: ok,
      txHash,
      explorerUrl,
      status,
      ledger,
      detail: ok
        ? `SUCCESS · ledger ${ledger} · ${txHash.slice(0, 12)}…`
        : `status=${status}`
    };
  } catch (err) {
    return {
      kind: "onchain",
      category: "Soroban Testnet",
      label,
      passed: false,
      txHash,
      explorerUrl,
      status: "ERROR",
      ledger: null,
      detail: err?.message || String(err)
    };
  }
}

async function verifyHorizonTx(label, txHash) {
  const explorerUrl = explorerTxUrl(txHash);
  try {
    const res = await fetchJson(`${registry.horizonTestnetUrl}/transactions/${txHash}`);
    const ok = res.ok && res.json?.successful === true;
    const ledger = res.json?.ledger ?? null;
    const status = ok ? "SUCCESS" : res.ok ? "FAILED" : `HTTP ${res.status}`;
    return {
      kind: "onchain",
      category: "Testnet Horizon",
      label,
      passed: ok,
      txHash,
      explorerUrl,
      status,
      ledger,
      detail: ok
        ? `SUCCESS · ledger ${ledger} · ${txHash.slice(0, 12)}…`
        : `HTTP ${res.status}`
    };
  } catch (err) {
    return {
      kind: "onchain",
      category: "Testnet Horizon",
      label,
      passed: false,
      txHash,
      explorerUrl,
      status: "ERROR",
      ledger: null,
      detail: err?.message || String(err)
    };
  }
}

async function verifyLiveEndpoint(att) {
  try {
    if (att.endpointType === "horizon") {
      const res = await fetchJson(att.url);
      const proto = res.json?.current_protocol_version;
      const latestLedger = res.json?.history_latest_ledger ?? null;
      const ok = res.ok && Number(proto) >= 30;
      return {
        kind: "endpoint",
        category: `Live ${att.network}`,
        label: att.name,
        passed: ok,
        name: att.name,
        network: att.network,
        url: att.url,
        endpointType: att.endpointType,
        status: ok ? "healthy" : `HTTP ${res.status}`,
        protocolVersion: proto ?? null,
        latestLedger,
        horizonVersion: res.json?.horizon_version ?? null,
        detail: ok
          ? `P${proto} · ledger ${latestLedger} · ${res.json.horizon_version?.split("-")[0]}`
          : `HTTP ${res.status} proto=${proto}`
      };
    }

    const [health, latest] = await Promise.all([
      rpcCall(att.url, "getHealth"),
      rpcCall(att.url, "getLatestLedger")
    ]);
    const ok = health?.status === "healthy" && Number(latest?.protocolVersion) >= 30;
    return {
      kind: "endpoint",
      category: `Live ${att.network}`,
      label: att.name,
      passed: ok,
      name: att.name,
      network: att.network,
      url: att.url,
      endpointType: att.endpointType,
      status: health?.status || "unknown",
      protocolVersion: latest?.protocolVersion ?? null,
      latestLedger: health?.latestLedger ?? latest?.sequence ?? null,
      ledgerRetentionWindow: health?.ledgerRetentionWindow ?? null,
      detail: ok
        ? `P${latest.protocolVersion} · ledger ${health.latestLedger} · window ${health.ledgerRetentionWindow}`
        : `status=${health?.status} proto=${latest?.protocolVersion}`
    };
  } catch (err) {
    return {
      kind: "endpoint",
      category: `Live ${att.network}`,
      label: att.name,
      passed: false,
      name: att.name,
      network: att.network,
      url: att.url,
      endpointType: att.endpointType,
      status: "ERROR",
      protocolVersion: null,
      latestLedger: null,
      detail: err?.message || String(err)
    };
  }
}

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

function buildArtifact(checks) {
  const passedCount = checks.filter((c) => c.passed).length;
  const onChainTransactions = checks
    .filter((c) => c.kind === "onchain")
    .map((c) => ({
      label: c.label,
      txHash: c.txHash,
      explorerUrl: c.explorerUrl,
      status: c.status,
      ledger: c.ledger,
      passed: c.passed
    }));
  const endpointChecks = checks
    .filter((c) => c.kind === "endpoint")
    .map((c) => ({
      name: c.name,
      network: c.network,
      url: c.url,
      endpointType: c.endpointType,
      status: c.status,
      protocolVersion: c.protocolVersion,
      latestLedger: c.latestLedger,
      passed: c.passed,
      detail: c.detail
    }));

  return {
    project: pkg.name,
    version: pkg.version,
    verifiedAt: new Date().toISOString(),
    network: registry.network,
    contractId: registry.contractId,
    contractExplorerUrl: registry.contractExplorerUrl,
    wasmSha256: registry.wasmSha256,
    summary: {
      passed: passedCount,
      total: checks.length,
      allPassed: passedCount === checks.length
    },
    onChainTransactions,
    endpointChecks
  };
}

function writeArtifact(outFile, artifact) {
  const dest = path.resolve(process.cwd(), outFile);
  fs.writeFileSync(dest, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
  return dest;
}

async function run() {
  const { outFile } = parseArgs(process.argv.slice(2));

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

  if (outFile) {
    const dest = writeArtifact(outFile, buildArtifact(checks));
    console.log(`Wrote verification artifact: ${dest}`);
  }

  process.exit(passedCount === checks.length ? 0 : 1);
}

run().catch((err) => {
  console.error("Verifier failed:", err?.message || err);
  process.exit(1);
});
