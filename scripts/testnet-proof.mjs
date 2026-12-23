/**
 * Ephemeral Stellar Testnet Proof Transaction Script.
 * Generates an in-memory ephemeral Testnet keypair, funds via Friendbot ($0 real funds),
 * runs a live readiness check against Testnet RPC, anchors the SHA-256 report digest
 * via manageData on Stellar Testnet, and verifies on Horizon Testnet.
 * NEVER touches mainnet, NEVER uses personal addresses, NEVER logs or saves any secret key.
 */
import * as StellarSdk from "@stellar/stellar-sdk";
import { checkEndpoint } from "../worker/src/checker.js";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const RPC_TESTNET = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function main() {
  // 1. Live readiness check against Stellar Testnet RPC
  const report = await checkEndpoint({ url: RPC_TESTNET, targetProtocolVersion: 30 });
  const digestHex = await sha256Hex(
    JSON.stringify({
      url: report.url,
      protocol: report.protocol.current,
      latestLedger: report.lag.latestLedger,
      retentionStatus: report.retention?.status,
      score: report.score,
      checkedAt: report.checkedAt
    })
  );

  // 2. Ephemeral in-memory Testnet keypair
  const keypair = StellarSdk.Keypair.random();
  const publicKey = keypair.publicKey();

  // 3. Fund via Stellar Testnet Friendbot
  const fbRes = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!fbRes.ok) {
    throw new Error(`Friendbot funding failed: HTTP ${fbRes.status}`);
  }

  // 4. Load account & submit manageData proof tx anchoring the readiness check digest
  const server = new StellarSdk.Horizon.Server(HORIZON_TESTNET);
  const account = await server.loadAccount(publicKey);
  const baseFee = await server.fetchBaseFee();

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: String(Math.max(baseFee, 1000)),
    networkPassphrase: StellarSdk.Networks.TESTNET
  })
    .addMemo(StellarSdk.Memo.text("SUW:P30-CHECK"))
    .addOperation(
      StellarSdk.Operation.manageData({
        name: "suw_rpc_p30_sha256",
        value: digestHex.slice(0, 64)
      })
    )
    .addOperation(
      StellarSdk.Operation.manageData({
        name: "suw_score_ledger",
        value: `${report.severity}:${report.score}:L${report.lag.latestLedger}`
      })
    )
    .setTimeout(60)
    .build();

  tx.sign(keypair);
  const submitted = await server.submitTransaction(tx);
  const txHash = submitted.hash;

  // 5. Verify on Horizon Testnet
  const verifyRes = await fetch(`${HORIZON_TESTNET}/transactions/${txHash}`);
  if (!verifyRes.ok) {
    throw new Error(`Horizon verification failed: HTTP ${verifyRes.status}`);
  }
  const verifiedTx = await verifyRes.json();

  console.log("=== STELLAR TESTNET LIVE PROOF ===");
  console.log(`Ephemeral Testnet Account : ${publicKey}`);
  console.log(`Verified Testnet Tx Hash  : ${txHash}`);
  console.log(`Ledger                    : ${verifiedTx.ledger}`);
  console.log(`Successful                : ${verifiedTx.successful}`);
  console.log(`Memo                      : ${verifiedTx.memo}`);
  console.log(`Check Digest (SHA-256)    : ${digestHex}`);
  console.log(`Stellar Expert Link       : https://stellar.expert/explorer/testnet/tx/${txHash}`);
}

main().catch((err) => {
  console.error("Testnet proof failed:", err?.response?.data || err);
  process.exit(1);
});
