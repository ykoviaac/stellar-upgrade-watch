#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — Independent On-Chain & Live Infrastructure Verifier
 *
 * Verifies against live Stellar Testnet Soroban RPC, Stellar Mainnet Soroban RPC,
 * and Horizon:
 *   1. ReadinessRegistry v2.0.0 upload, deploy, and init transactions
 *   2. Byte-for-byte SEP-55 WASM SHA-256 match between local build-manifest.json and live chain
 *   3. All 6 anchored Protocol 30 readiness attestation transactions
 *   4. Live UpgradeDemo v1 -> v2 upgrade lifecycle transactions (register, upgrade, record_contract_upgrade)
 *   5. All 5 live Mainnet upgradeable Soroban WASM contracts (Soroswap, Blend, Aquarius, Reflector)
 *   6. All 6 live Stellar Mainnet + Testnet Horizon & Soroban RPC endpoints
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectWatchedContract } from "../worker/src/upgrades.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const registry = JSON.parse(fs.readFileSync(path.join(rootDir, "config/registry.json"), "utf8"));
const watched = JSON.parse(fs.readFileSync(path.join(rootDir, "config/watched-contracts.json"), "utf8"));
const buildManifest = JSON.parse(
  fs.readFileSync(path.join(rootDir, "contracts/readiness-registry/build-manifest.json"), "utf8")
);

const EXPLORER_TX_BASE = "https://stellar.expert/explorer/testnet/tx";
const TIMEOUT_MS = 10000;

function pad(str, width) {
  const s = String(str);
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

function parseArgs(argv) {
  let outFile = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out") {
      outFile = argv[i + 1];
      if (!outFile) throw new Error("Missing file path after --out");
      i++;
    } else if (arg.startsWith("--out=")) {
      outFile = arg.slice("--out=".length);
      if (!outFile) throw new Error("Missing file path after --out");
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
    try { json = JSON.parse(text); } catch { /* ignore */ }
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
      detail: ok ? `SUCCESS · ledger ${ledger} · ${txHash.slice(0, 12)}…` : `status=${status}`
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
      detail: err.message
    };
  }
}

async function verifyHorizonTx(label, txHash) {
  const explorerUrl = explorerTxUrl(txHash);
  try {
    const res = await fetchJson(`${registry.horizonTestnetUrl}/transactions/${txHash}`);
    const ok = res.ok && res.json?.successful === true;
    const ledger = res.json?.ledger ?? null;
    return {
      kind: "onchain",
      category: "Horizon Testnet",
      label,
      passed: ok,
      txHash,
      explorerUrl,
      status: ok ? "SUCCESS" : `HTTP ${res.status}`,
      ledger,
      detail: ok ? `SUCCESS · ledger ${ledger} · ${txHash.slice(0, 12)}…` : `HTTP ${res.status}`
    };
  } catch (err) {
    return {
      kind: "onchain",
      category: "Horizon Testnet",
      label,
      passed: false,
      txHash,
      explorerUrl,
      status: "ERROR",
      ledger: null,
      detail: err.message
    };
  }
}

async function verifySep55OnChainMatch() {
  try {
    const inspected = await inspectWatchedContract(
      {
        contractId: registry.contractId,
        label: "ReadinessRegistry v2.0.0",
        network: "testnet",
        baselineWasmHash: buildManifest.wasmSha256
      },
      { timeoutMs: TIMEOUT_MS, includeEvents: false }
    );
    const matched =
      inspected.executableType === "WASM" &&
      inspected.liveWasmHash === buildManifest.wasmSha256 &&
      inspected.liveWasmHash === registry.wasmSha256;
    return {
      kind: "sep55",
      category: "SEP-55 Verify",
      label: "Registry WASM == SEP-55 Manifest",
      passed: matched,
      liveWasmHash: inspected.liveWasmHash,
      manifestWasmHash: buildManifest.wasmSha256,
      detail: matched
        ? `EXACT MATCH · ${inspected.liveWasmHash.slice(0, 16)}… (${buildManifest.wasmBytes} bytes)`
        : `MISMATCH live=${inspected.liveWasmHash} manifest=${buildManifest.wasmSha256}`
    };
  } catch (err) {
    return {
      kind: "sep55",
      category: "SEP-55 Verify",
      label: "Registry WASM == SEP-55 Manifest",
      passed: false,
      detail: err.message
    };
  }
}

async function verifyWatchedContract(target) {
  try {
    const res = await inspectWatchedContract(target, { timeoutMs: TIMEOUT_MS, includeEvents: false });
    const isDemoUpgrade = target.contractId === registry.liveUpgradeProof?.demoContractId;
    const passed = isDemoUpgrade
      ? res.executableType === "WASM" && res.status === "UPGRADED" && res.upgraded === true
      : res.executableType === "WASM" && Boolean(res.liveWasmHash);
    return {
      kind: "wasm",
      category: target.network === "mainnet" ? "Mainnet WASM" : "Testnet WASM",
      label: target.label,
      contractId: target.contractId,
      network: target.network,
      executableType: res.executableType,
      status: res.status,
      liveWasmHash: res.liveWasmHash,
      passed,
      detail: passed
        ? `${res.status} · ${res.liveWasmHash.slice(0, 14)}… · ledger ${res.latestLedger}`
        : `${res.status} (${res.error || res.executableType})`
    };
  } catch (err) {
    return {
      kind: "wasm",
      category: target.network === "mainnet" ? "Mainnet WASM" : "Testnet WASM",
      label: target.label,
      contractId: target.contractId,
      network: target.network,
      passed: false,
      detail: err.message
    };
  }
}

async function verifyLiveEndpoint(entry) {
  try {
    if (entry.endpointType === "horizon") {
      const res = await fetchJson(entry.url);
      const pv = res.json?.current_protocol_version ?? null;
      const ledger = res.json?.history_latest_ledger ?? null;
      const ok = res.ok && pv != null && pv >= 22;
      return {
        kind: "endpoint",
        category: `Live ${entry.network}`,
        label: entry.name,
        name: entry.name,
        network: entry.network,
        url: entry.url,
        endpointType: entry.endpointType,
        status: ok ? "READY" : "DEGRADED",
        protocolVersion: pv,
        latestLedger: ledger,
        passed: ok,
        detail: ok ? `Protocol ${pv} · ledger ${ledger}` : `HTTP ${res.status}`
      };
    }
    const [health, latest] = await Promise.all([
      rpcCall(entry.url, "getHealth"),
      rpcCall(entry.url, "getLatestLedger")
    ]);
    const pv = latest?.protocolVersion ?? null;
    const ledger = latest?.sequence ?? null;
    const ok = health?.status === "healthy" && pv != null && pv >= 22;
    return {
      kind: "endpoint",
      category: `Live ${entry.network}`,
      label: entry.name,
      name: entry.name,
      network: entry.network,
      url: entry.url,
      endpointType: entry.endpointType,
      status: ok ? "READY" : "DEGRADED",
      protocolVersion: pv,
      latestLedger: ledger,
      passed: ok,
      detail: ok ? `healthy · Protocol ${pv} · ledger ${ledger}` : `health=${health?.status}`
    };
  } catch (err) {
    return {
      kind: "endpoint",
      category: `Live ${entry.network}`,
      label: entry.name,
      name: entry.name,
      network: entry.network,
      url: entry.url,
      endpointType: entry.endpointType,
      status: "ERROR",
      protocolVersion: null,
      latestLedger: null,
      passed: false,
      detail: err.message
    };
  }
}


// Optional Mainnet registry proof (evidence/mainnet-proof.json, written by scripts/mainnet-deploy.mjs --broadcast).
// When the file is absent, no checks are added and the existing check set is unchanged.
const MAINNET_PROOF_PATH = path.join(rootDir, "evidence/mainnet-proof.json");
const MAINNET_RPC_URLS = [
  "https://mainnet.sorobanrpc.com",
  "https://rpc.lightsail.network",
  "https://rpc.ankr.com/stellar_soroban"
];

function loadMainnetProof() {
  if (!fs.existsSync(MAINNET_PROOF_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(MAINNET_PROOF_PATH, "utf8"));
  } catch (err) {
    return { __parseError: err.message };
  }
}

async function mainnetRpcCall(method, params) {
  let lastErr;
  for (const url of MAINNET_RPC_URLS) {
    try {
      return await rpcCall(url, method, params);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("No Mainnet RPC available");
}

async function verifyMainnetTx(label, txHash) {
  const explorerUrl = "https://stellar.expert/explorer/public/tx/" + txHash;
  const base = { kind: "onchain", category: "Soroban Mainnet", label, txHash, explorerUrl };
  try {
    if (!/^[0-9a-f]{64}$/.test(String(txHash))) throw new Error("missing or invalid tx hash");
    const result = await mainnetRpcCall("getTransaction", { hash: txHash });
    const ok = result?.status === "SUCCESS";
    const ledger = result?.ledger ?? null;
    const status = result?.status || "UNKNOWN";
    return { ...base, passed: ok, status, ledger, detail: ok ? "SUCCESS · ledger " + ledger + " · " + txHash.slice(0, 12) + "…" : "status=" + status };
  } catch (err) {
    return { ...base, passed: false, status: "ERROR", ledger: null, detail: err.message };
  }
}

async function verifyMainnetRegistryWasm(proof) {
  const label = "Mainnet Registry WASM == SEP-55 Manifest";
  try {
    const inspected = await inspectWatchedContract(
      { contractId: proof.contractId, label: "ReadinessRegistry (Mainnet)", network: "mainnet", baselineWasmHash: buildManifest.wasmSha256 },
      { timeoutMs: TIMEOUT_MS, includeEvents: false }
    );
    const matched = inspected.executableType === "WASM" && inspected.liveWasmHash === buildManifest.wasmSha256 && proof.wasmSha256 === buildManifest.wasmSha256;
    return {
      kind: "sep55",
      category: "SEP-55 Mainnet",
      label,
      passed: matched,
      detail: matched
        ? "EXACT MATCH · " + inspected.liveWasmHash.slice(0, 16) + "… (" + buildManifest.wasmBytes + " bytes)"
        : "MISMATCH live=" + inspected.liveWasmHash + " manifest=" + buildManifest.wasmSha256
    };
  } catch (err) {
    return { kind: "sep55", category: "SEP-55 Mainnet", label, passed: false, detail: err.message };
  }
}

function mainnetProofChecks(proof) {
  if (!proof) return [];
  if (proof.__parseError) {
    return [Promise.resolve({ kind: "onchain", category: "Soroban Mainnet", label: "Mainnet proof file readable", passed: false, detail: proof.__parseError })];
  }
  const t = proof.transactions || {};
  return [
    ...(t.upload?.hash ? [verifyMainnetTx("Mainnet Registry WASM Upload Tx", t.upload.hash)] : []),
    verifyMainnetTx("Mainnet Registry Deploy Tx", t.deploy?.hash),
    verifyMainnetTx("Mainnet Registry Init Tx (restricted)", t.init?.hash),
    verifyMainnetTx("Mainnet Attestation (" + (proof.attestation?.endpointId || "rpc_main") + ")", t.attest?.hash),
    verifyMainnetRegistryWasm(proof)
  ];
}

function buildArtifact(checks) {
  const passedCount = checks.filter((c) => c.passed).length;
  return {
    project: pkg.name,
    version: pkg.version,
    verifiedAt: new Date().toISOString(),
    network: registry.network,
    contractId: registry.contractId,
    contractExplorerUrl: registry.contractExplorerUrl,
    wasmSha256: registry.wasmSha256,
    sep55ByteForByteMatch: checks.some((c) => c.kind === "sep55" && c.passed),
    liveUpgradeProof: registry.liveUpgradeProof || null,
    summary: {
      passed: passedCount,
      total: checks.length,
      allPassed: passedCount === checks.length
    },
    onChainTransactions: checks.filter((c) => c.kind === "onchain").map(({ label, category, txHash, explorerUrl, status, ledger, passed, detail }) => ({
      label, category, txHash, explorerUrl, status, ledger, passed, detail
    })),
    watchedWasmContracts: checks.filter((c) => c.kind === "wasm").map(({ label, contractId, network, executableType, status, liveWasmHash, passed, detail }) => ({
      label, contractId, network, executableType, status, liveWasmHash, passed, detail
    })),
    endpointChecks: checks.filter((c) => c.kind === "endpoint").map(({ name, network, url, endpointType, status, protocolVersion, latestLedger, passed, detail }) => ({
      name, network, url, endpointType, status, protocolVersion, latestLedger, passed, detail
    }))
  };
}

async function run() {
  const { outFile } = parseArgs(process.argv.slice(2));
  console.log("\nStellar Upgrade Watch v3 — Independent On-Chain, SEP-55 & Mainnet WASM Verifier");
  console.log("===============================================================================");
  console.log(`Soroban Testnet Registry : ${registry.contractId}`);
  console.log(`SEP-55 WASM SHA-256      : ${registry.wasmSha256}`);
  console.log(`Stellar Expert Explorer  : ${registry.contractExplorerUrl}\n`);

  const upg = registry.liveUpgradeProof;
  const tasks = [
    verifySorobanTx("Registry WASM Upload Tx", registry.uploadTxHash),
    verifySorobanTx("Registry Deploy Tx", registry.deployTxHash),
    ...(registry.initTxHash ? [verifySorobanTx("Registry Init Tx (restricted)", registry.initTxHash)] : []),
    verifySep55OnChainMatch(),
    ...(upg ? [
      verifySorobanTx("Demo register_watched_contract Tx", upg.registerWatchedTxHash),
      verifySorobanTx("Demo Live v1->v2 Upgrade Tx", upg.upgradeTxHash),
      verifySorobanTx("Registry record_contract_upgrade Tx", upg.recordUpgradeTxHash),
    ] : []),
    ...(registry.attestations || []).map((a) =>
      verifySorobanTx(`Attestation #${a.attestationIndex} (${a.endpointId})`, a.txHash)
    ),
    verifyHorizonTx("v1 manageData Proof Tx", registry.legacyManageDataProof.txHash),
    ...(watched.contracts || []).map((c) => verifyWatchedContract(c)),
    ...(registry.attestations || []).map((a) => verifyLiveEndpoint(a)),
    ...mainnetProofChecks(loadMainnetProof())
  ];

  const checks = await Promise.all(tasks);

  console.log(`${pad("STATUS", 8)} ${pad("CATEGORY", 18)} ${pad("CHECK", 42)} DETAIL`);
  console.log("-".repeat(118));
  for (const c of checks) {
    console.log(`${pad(c.passed ? "PASS" : "FAIL", 8)} ${pad(c.category, 18)} ${pad(c.label.slice(0, 41), 42)} ${c.detail}`);
  }

  const passed = checks.filter((c) => c.passed).length;
  console.log("-".repeat(118));
  console.log(`RESULT: ${passed}/${checks.length} checks passed.\n`);

  if (outFile) {
    const dest = path.resolve(process.cwd(), outFile);
    fs.writeFileSync(dest, `${JSON.stringify(buildArtifact(checks), null, 2)}\n`, "utf8");
    console.log(`Proof artifact written to: ${dest}`);
  }

  if (passed !== checks.length) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("Verifier fatal error:", err);
  process.exit(1);
});
