/**
 * Stellar Upgrade Watch — Live Public Mainnet & Testnet Infrastructure Scorecard
 * Probes a curated matrix of real public Stellar Mainnet & Testnet RPC and Horizon
 * endpoints in parallel with strict timeout guards, and attaches the verified
 * Soroban Testnet Readiness Registry manifest.
 */

import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "./checker.js";
import registryConfig from "../../config/registry.json" with { type: "json" };

export const CURATED_ENDPOINTS = [
  {
    id: "hz_main",
    name: "Stellar Mainnet Horizon",
    network: "mainnet",
    provider: "Stellar Development Foundation",
    url: "https://horizon.stellar.org"
  },
  {
    id: "rpc_main",
    name: "Stellar Mainnet Soroban RPC (Public)",
    network: "mainnet",
    provider: "Public Soroban RPC",
    url: "https://mainnet.sorobanrpc.com"
  },
  {
    id: "rpc_lght",
    name: "Stellar Mainnet Soroban RPC (Lightsail)",
    network: "mainnet",
    provider: "Lightsail Network",
    url: "https://rpc.lightsail.network"
  },
  {
    id: "rpc_ankr",
    name: "Stellar Mainnet Soroban RPC (Ankr)",
    network: "mainnet",
    provider: "Ankr",
    url: "https://rpc.ankr.com/stellar_soroban"
  },
  {
    id: "hz_test",
    name: "Stellar Testnet Horizon",
    network: "testnet",
    provider: "Stellar Development Foundation",
    url: "https://horizon-testnet.stellar.org"
  },
  {
    id: "rpc_test",
    name: "Stellar Testnet Soroban RPC",
    network: "testnet",
    provider: "Stellar Development Foundation",
    url: "https://soroban-testnet.stellar.org"
  }
];

export function getRegistryManifest() {
  return registryConfig;
}

export async function runPublicScorecard({
  endpoints = CURATED_ENDPOINTS,
  targetProtocolVersion = DEFAULT_TARGET_PROTOCOL,
  timeoutMs = 7000,
  fetchFn = globalThis.fetch
} = {}) {
  const checkedAt = new Date().toISOString();

  const results = await Promise.all(
    endpoints.map(async (ep) => {
      try {
        const report = await checkEndpoint({
          url: ep.url,
          targetProtocolVersion,
          timeoutMs,
          fetchFn
        });
        const anchored = (registryConfig.attestations || []).find((a) => a.endpointId === ep.id) || null;
        return {
          id: ep.id,
          name: ep.name,
          network: ep.network,
          provider: ep.provider,
          url: ep.url,
          endpointType: report.endpointType,
          severity: report.severity,
          score: report.score,
          latencyMs: report.latencyMs,
          protocolVersion: report.protocol?.current ?? null,
          protocolAligned: Boolean(report.protocol?.aligned),
          latestLedger: report.lag?.latestLedger ?? null,
          lagLedgers: report.lag?.ledgers ?? null,
          retentionStatus: report.retention?.status ?? "UNKNOWN",
          retentionDays: report.retention?.estimatedDays ?? null,
          retentionCoveragePct: report.retention?.coveragePct ?? null,
          checkedAt: report.checkedAt,
          anchoredTxHash: anchored?.txHash ?? null,
          anchoredExplorerUrl: anchored?.explorerTxUrl ?? null
        };
      } catch (err) {
        return {
          id: ep.id,
          name: ep.name,
          network: ep.network,
          provider: ep.provider,
          url: ep.url,
          endpointType: "unknown",
          severity: "CRITICAL",
          score: 0,
          latencyMs: null,
          protocolVersion: null,
          protocolAligned: false,
          latestLedger: null,
          lagLedgers: null,
          retentionStatus: "UNKNOWN",
          retentionDays: null,
          retentionCoveragePct: null,
          checkedAt,
          error: err?.message || String(err),
          anchoredTxHash: null,
          anchoredExplorerUrl: null
        };
      }
    })
  );

  const ready = results.filter((r) => r.severity === "READY").length;
  const warning = results.filter((r) => r.severity === "WARNING").length;
  const critical = results.filter((r) => r.severity === "CRITICAL").length;
  const avgScore = results.length
    ? Math.round(results.reduce((acc, r) => acc + (Number(r.score) || 0), 0) / results.length)
    : 0;

  return {
    checkedAt,
    targetProtocolVersion,
    summary: {
      total: results.length,
      ready,
      warning,
      critical,
      avgScore,
      mainnetCount: results.filter((r) => r.network === "mainnet").length,
      testnetCount: results.filter((r) => r.network === "testnet").length
    },
    registry: {
      network: registryConfig.network,
      contractId: registryConfig.contractId,
      contractExplorerUrl: registryConfig.contractExplorerUrl,
      deployTxHash: registryConfig.deployTxHash,
      deployExplorerUrl: registryConfig.deployExplorerUrl,
      verifiedCount: registryConfig.verifiedCount,
      attestationCount: (registryConfig.attestations || []).length
    },
    endpoints: results
  };
}
