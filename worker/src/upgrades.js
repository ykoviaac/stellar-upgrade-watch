/**
 * Stellar Upgrade Watch — Live Soroban Contract WASM-Hash Upgrade Watcher
 *
 * Uses official @stellar/stellar-sdk XDR encoding/decoding + Soroban RPC JSON-RPC
 * (getLedgerEntries, getLatestLedger, getEvents) to inspect live Soroban contract
 * instance executables, extract 32-byte WASM SHA-256 hashes, detect WASM hash
 * transitions against baseline digests, and fetch recent upgrade/registry events.
 */

import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import watchedConfig from "../../config/watched-contracts.json" with { type: "json" };

export const DEFAULT_RPC_BY_NETWORK = {
  testnet: watchedConfig.rpcEndpoints?.testnet || "https://soroban-testnet.stellar.org",
  mainnet: watchedConfig.rpcEndpoints?.mainnet || "https://mainnet.sorobanrpc.com"
};

export const FALLBACK_RPCS_BY_NETWORK = {
  testnet: ["https://soroban-testnet.stellar.org"],
  mainnet: [
    "https://mainnet.sorobanrpc.com",
    "https://rpc.lightsail.network",
    "https://rpc.ankr.com/stellar_soroban"
  ]
};

const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

export const CURATED_WATCHED_CONTRACTS = watchedConfig.contracts || [];

/**
 * Validate a Soroban C... contract strkey.
 */
export function isValidContractId(contractId) {
  if (typeof contractId !== "string") return false;
  const trimmed = contractId.trim();
  if (!trimmed.startsWith("C") || trimmed.length !== 56) return false;
  try {
    return StrKey.isValidContract(trimmed);
  } catch {
    return false;
  }
}

/**
 * Build the base64-encoded XDR LedgerKey for a Soroban contract's persistent
 * ScVal::LedgerKeyContractInstance entry (which holds its executable WASM hash).
 */
export function buildContractInstanceLedgerKeyXdr(contractId) {
  if (!isValidContractId(contractId)) {
    throw new Error(`Invalid Soroban contract ID: ${contractId}`);
  }
  const ledgerKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contractId.trim()).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent()
    })
  );
  return ledgerKey.toXDR("base64");
}

/**
 * Decode a base64 LedgerEntryData XDR returned by Soroban RPC getLedgerEntries
 * and extract executable type ("WASM" | "SAC_BUILTIN" | "UNKNOWN") and 64-char hex WASM hash.
 */
export function decodeContractInstanceXdr(xdrBase64) {
  if (!xdrBase64 || typeof xdrBase64 !== "string") {
    return { executableType: "UNKNOWN", wasmHash: null };
  }
  const entryData = xdr.LedgerEntryData.fromXDR(xdrBase64, "base64");
  const contractData = entryData.contractData();
  const instance = contractData.val().instance();
  const executable = instance.executable();
  const switchName = executable.switch().name;

  if (switchName === "contractExecutableWasm") {
    const rawHash = executable.wasmHash();
    const hex = Buffer.from(rawHash).toString("hex");
    return { executableType: "WASM", wasmHash: hex };
  }
  if (switchName === "contractExecutableStellarAsset") {
    return { executableType: "SAC_BUILTIN", wasmHash: null };
  }
  return { executableType: switchName || "UNKNOWN", wasmHash: null };
}

/**
 * Perform a JSON-RPC 2.0 POST call against a Soroban RPC endpoint with timeout protection.
 */
async function singleRpcRequest(rpcUrl, method, params, { timeoutMs = 8000, fetchFn = globalThis.fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal
    });
    if (!res.ok) {
      const err = new Error(`RPC HTTP ${res.status} on ${method}`);
      err.httpStatus = res.status;
      throw err;
    }
    const payload = await res.json();
    if (payload.error) {
      throw new Error(`RPC error ${payload.error.code ?? ""}: ${payload.error.message || "unknown"}`);
    }
    return payload.result;
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall(
  rpcUrl,
  method,
  params,
  { timeoutMs = 8000, fetchFn = globalThis.fetch, fallbackUrls = [], retryDelayMs = 150 } = {}
) {
  const candidates = [rpcUrl, ...fallbackUrls.filter((u) => u && u !== rpcUrl)];
  let lastErr;
  for (let i = 0; i < candidates.length; i++) {
    const url = candidates[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await singleRpcRequest(url, method, params, { timeoutMs, fetchFn });
      } catch (err) {
        lastErr = err;
        const retryable = RETRYABLE_HTTP_STATUSES.has(err?.httpStatus);
        if (retryable && attempt === 0) {
          if (retryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, retryDelayMs));
          }
          continue;
        }
        break;
      }
    }
  }
  throw lastErr;
}

/**
 * Classify upgrade status by comparing live executable/WASM hash against a baseline hash.
 */
export function classifyUpgradeStatus({ executableType, liveWasmHash, baselineWasmHash }) {
  if (executableType === "SAC_BUILTIN") {
    return {
      status: "SAC_BUILTIN",
      severity: "INFO",
      upgraded: false,
      detail: "Built-in Stellar Asset Contract (protocol-managed executable, no custom WASM hash)."
    };
  }
  if (!liveWasmHash) {
    return {
      status: "NOT_FOUND",
      severity: "WARNING",
      upgraded: false,
      detail: "Contract instance ledger entry not found or archived on this network."
    };
  }
  if (!baselineWasmHash) {
    return {
      status: "OBSERVED",
      severity: "INFO",
      upgraded: false,
      detail: `Live WASM hash observed (${liveWasmHash.slice(0, 12)}…). Pin as baseline to alert on future upgrades.`
    };
  }
  if (liveWasmHash.toLowerCase() === baselineWasmHash.toLowerCase()) {
    return {
      status: "UNCHANGED",
      severity: "INFO",
      upgraded: false,
      detail: `Executable WASM hash matches pinned baseline (${liveWasmHash.slice(0, 12)}…).`,
      diff: null
    };
  }
  return {
    status: "UPGRADED",
    severity: "ALERT",
    upgraded: true,
    detail: `WASM hash transition detected: ${baselineWasmHash.slice(0, 12)}… -> ${liveWasmHash.slice(0, 12)}…`,
    diff: {
      previousWasmHash: baselineWasmHash.toLowerCase(),
      newWasmHash: liveWasmHash.toLowerCase()
    }
  };
}

/**
 * Inspect a single Soroban contract via getLedgerEntries (+ optional recent getEvents window).
 */
export async function inspectWatchedContract(
  target,
  { timeoutMs = 8000, fetchFn = globalThis.fetch, includeEvents = true } = {}
) {
  const checkedAt = new Date().toISOString();
  const network = (target.network || "testnet").toLowerCase() === "mainnet" ? "mainnet" : "testnet";
  const rpcUrl = target.rpcUrl || DEFAULT_RPC_BY_NETWORK[network];
  const explorerBase =
    network === "mainnet"
      ? "https://stellar.expert/explorer/public/contract"
      : "https://stellar.expert/explorer/testnet/contract";

  if (!isValidContractId(target.contractId)) {
    return {
      contractId: target.contractId || "",
      label: target.label || "Invalid Contract",
      network,
      category: target.category || "Custom",
      rpcUrl,
      status: "ERROR",
      severity: "CRITICAL",
      upgraded: false,
      executableType: "UNKNOWN",
      baselineWasmHash: target.baselineWasmHash || null,
      liveWasmHash: null,
      latestLedger: null,
      lastModifiedLedger: null,
      liveUntilLedger: null,
      recentEvents: [],
      detail: "Invalid Soroban C... contract strkey.",
      error: "Invalid Soroban contract ID",
      explorerUrl: null,
      checkedAt
    };
  }

  const startedAt = Date.now();
  try {
    const keyXdr = buildContractInstanceLedgerKeyXdr(target.contractId);
    const fallbackUrls = target.rpcUrl ? [] : (FALLBACK_RPCS_BY_NETWORK[network] || []);
    const result = await rpcCall(
      rpcUrl,
      "getLedgerEntries",
      { keys: [keyXdr] },
      { timeoutMs, fetchFn, fallbackUrls, retryDelayMs: fetchFn === globalThis.fetch ? 150 : 0 }
    );
    const latencyMs = Date.now() - startedAt;
    const latestLedger = result?.latestLedger ?? null;
    const entry = Array.isArray(result?.entries) && result.entries.length > 0 ? result.entries[0] : null;

    if (!entry) {
      const classification = classifyUpgradeStatus({
        executableType: "UNKNOWN",
        liveWasmHash: null,
        baselineWasmHash: target.baselineWasmHash || null
      });
      return {
        contractId: target.contractId,
        label: target.label || target.contractId.slice(0, 10) + "…",
        network,
        category: target.category || "Custom",
        rpcUrl,
        latencyMs,
        ...classification,
        executableType: "NOT_FOUND",
        baselineWasmHash: target.baselineWasmHash || null,
        liveWasmHash: null,
        latestLedger,
        lastModifiedLedger: null,
        liveUntilLedger: null,
        recentEvents: [],
        explorerUrl: target.explorerUrl || `${explorerBase}/${target.contractId}`,
        checkedAt
      };
    }

    const decoded = decodeContractInstanceXdr(entry.xdr);
    const classification = classifyUpgradeStatus({
      executableType: decoded.executableType,
      liveWasmHash: decoded.wasmHash,
      baselineWasmHash: target.baselineWasmHash || null
    });

    let recentEvents = [];
    if (includeEvents && latestLedger && decoded.executableType === "WASM") {
      try {
        const startLedger = Math.max(1, latestLedger - 5000);
        const evRes = await rpcCall(
          rpcUrl,
          "getEvents",
          {
            startLedger,
            filters: [{ type: "contract", contractIds: [target.contractId] }],
            pagination: { limit: 5 }
          },
          { timeoutMs: Math.min(timeoutMs, 4000), fetchFn }
        );
        if (Array.isArray(evRes?.events)) {
          recentEvents = evRes.events.slice(0, 5).map((ev) => ({
            id: ev.id || null,
            ledger: ev.ledger ?? null,
            ledgerClosedAt: ev.ledgerClosedAt || null,
            txHash: ev.txHash || null,
            type: ev.type || "contract"
          }));
        }
      } catch {
        // Non-fatal: some public RPCs restrict getEvents range; ledger entry inspection still succeeds
      }
    }

    return {
      contractId: target.contractId,
      label: target.label || target.contractId.slice(0, 10) + "…",
      network,
      category: target.category || "Custom",
      rpcUrl,
      latencyMs,
      ...classification,
      executableType: decoded.executableType,
      baselineWasmHash: target.baselineWasmHash || null,
      liveWasmHash: decoded.wasmHash,
      latestLedger,
      lastModifiedLedger: entry.lastModifiedLedgerSeq ?? null,
      liveUntilLedger: entry.liveUntilLedgerSeq ?? null,
      recentEvents,
      explorerUrl: target.explorerUrl || `${explorerBase}/${target.contractId}`,
      checkedAt
    };
  } catch (err) {
    return {
      contractId: target.contractId,
      label: target.label || target.contractId.slice(0, 10) + "…",
      network,
      category: target.category || "Custom",
      rpcUrl,
      latencyMs: Date.now() - startedAt,
      status: "ERROR",
      severity: "CRITICAL",
      upgraded: false,
      executableType: "UNKNOWN",
      baselineWasmHash: target.baselineWasmHash || null,
      liveWasmHash: null,
      latestLedger: null,
      lastModifiedLedger: null,
      liveUntilLedger: null,
      recentEvents: [],
      detail: `RPC inspection failed: ${err?.message || String(err)}`,
      error: err?.message || String(err),
      explorerUrl: target.explorerUrl || `${explorerBase}/${target.contractId}`,
      checkedAt
    };
  }
}

/**
 * Inspect a batch of watched Soroban contracts in parallel and return a structured upgrade feed.
 */
export async function runUpgradeWatcher({
  contracts = CURATED_WATCHED_CONTRACTS,
  timeoutMs = 8000,
  fetchFn = globalThis.fetch,
  includeEvents = true
} = {}) {
  const checkedAt = new Date().toISOString();
  const list = Array.isArray(contracts) ? contracts : [];

  const results = await Promise.all(
    list.map((target) => inspectWatchedContract(target, { timeoutMs, fetchFn, includeEvents }))
  );

  const upgradedCount = results.filter((r) => r.status === "UPGRADED").length;
  const unchangedCount = results.filter((r) => r.status === "UNCHANGED").length;
  const observedCount = results.filter((r) => r.status === "OBSERVED" || r.status === "SAC_BUILTIN").length;
  const errorCount = results.filter((r) => r.status === "ERROR" || r.status === "NOT_FOUND").length;

  return {
    checkedAt,
    watcherVersion: "3.0.0",
    summary: {
      total: results.length,
      upgraded: upgradedCount,
      unchanged: unchangedCount,
      observed: observedCount,
      errors: errorCount,
      alertState: upgradedCount > 0 ? "UPGRADE_DETECTED" : errorCount > 0 ? "DEGRADED" : "ALL_CLEAR"
    },
    contracts: results
  };
}
