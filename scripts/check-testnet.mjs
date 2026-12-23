/**
 * Live Stellar Testnet readiness check against public RPC and Horizon endpoints.
 */
import { checkEndpoint } from "../worker/src/checker.js";

const TARGETS = [
  "https://soroban-testnet.stellar.org",
  "https://horizon-testnet.stellar.org"
];

async function main() {
  for (const url of TARGETS) {
    const report = await checkEndpoint({ url, targetProtocolVersion: 30 });
    console.log("\n========================================");
    console.log(`Endpoint : ${report.url}`);
    console.log(`Type     : ${report.endpointType.toUpperCase()} | Severity: ${report.severity} | Score: ${report.score}/100 | Latency: ${report.latencyMs}ms`);
    console.log(`Protocol : P${report.protocol.current} (Core Supported: P${report.protocol.coreSupported}, Target: P${report.protocol.target})`);
    console.log(`Ledger   : #${report.lag.latestLedger} (Lag: ${report.lag.ledgers})`);
    if (report.retention) {
      console.log(`Retention: ${report.retention.status} (${report.retention.observedLedgers.toLocaleString()} ledgers, ${report.retention.coveragePct}% of 7-day 120,960 target)`);
    }
    console.log(`Versions : ${JSON.stringify(report.versions)}`);
    for (const c of report.checks) {
      console.log(`  [${c.status}] ${c.label}: ${c.detail}`);
    }
  }
}

main().catch((err) => {
  console.error("Testnet check failed:", err);
  process.exit(1);
});
