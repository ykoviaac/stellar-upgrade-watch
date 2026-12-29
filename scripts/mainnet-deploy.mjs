#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — one-command Stellar MAINNET deploy + attest for ReadinessRegistry.
 *
 *   npm run deploy:mainnet                          # DRY RUN (default): checks, simulations, fee estimate. Never submits.
 *   npm run deploy:mainnet -- --broadcast           # Uploads WASM, creates the contract, initialize(admin, restricted=true),
 *                                                   # records one live Protocol 30 readiness attestation, writes evidence/mainnet-proof.json
 *   npm run deploy:mainnet -- --refund G...         # DRY RUN of returning leftover XLM (account merge, or payment fallback)
 *   npm run deploy:mainnet -- --refund G... --broadcast   # Actually returns leftover XLM
 *
 * Mirrors the Testnet flow recorded in config/registry.json:
 *   uploadContractWasm -> createContractV2 (no constructor args) -> initialize(deployer, restricted_mode=true)
 *   -> record_attestation(deployer, "rpc_main", protocol, score, retention_healthy, report_sha256)
 *
 * The deployer secret is read from /home/box/.stellar-mainnet-deployer.env (or $STELLAR_MAINNET_DEPLOYER_ENV)
 * and is never printed, logged, or written anywhere.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as StellarSdk from "@stellar/stellar-sdk";
import { checkEndpoint } from "../worker/src/checker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const NETWORK_PASSPHRASE = "Public Global Stellar Network ; September 2015";
const RPC_URLS = [
  "https://mainnet.sorobanrpc.com",
  "https://rpc.lightsail.network",
  "https://rpc.ankr.com/stellar_soroban"
];
const HORIZON_URL = "https://horizon.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/public";
const KEY_FILE = process.env.STELLAR_MAINNET_DEPLOYER_ENV || "/home/box/.stellar-mainnet-deployer.env";
const EXPECTED_PUBLIC = "GBZ3EK2WMT2JT6GVVZ7NW72WE4JIYH5L3WWUYTCRF3U5XF7WA3FWAD3O";
const WASM_PATH = "contracts/readiness-registry/target/wasm32v1-none/release/readiness_registry.wasm";
const EXPECTED_WASM_SHA256 = "1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1";
const EXPECTED_WASM_BYTES = 20251;
const EVIDENCE_PATH = path.join(rootDir, "evidence/mainnet-proof.json");
const ATTEST_ENDPOINT = {
  endpointId: "rpc_main",
  name: "Stellar Mainnet Soroban RPC (Public)",
  url: "https://mainnet.sorobanrpc.com"
};
const TARGET_PROTOCOL = 30;
const INCLUSION_FEE = "1000"; // stroops per operation bid; resource fee is added by simulation
const STROOPS = 10_000_000;
const FEE_MARGIN = 1.10; // safety margin on top of simulated/estimated fees
const TX_TIMEOUT_S = 120;

class AbortError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

const xlm = (stroops) => (Number(stroops) / STROOPS).toFixed(7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = { broadcast: false, refund: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--broadcast") out.broadcast = true;
    else if (a === "--dry-run") out.broadcast = false;
    else if (a === "--refund") {
      out.refund = argv[++i];
      if (!out.refund) throw new AbortError("Missing G... address after --refund");
    } else if (a.startsWith("--refund=")) out.refund = a.slice("--refund=".length);
    else if (a === "--help" || a === "-h") out.help = true;
    else throw new AbortError(`Unknown argument: ${a}`);
  }
  return out;
}

function usage() {
  console.log(`Usage:
  node scripts/mainnet-deploy.mjs                         Dry run: checks + fee estimate, never submits
  node scripts/mainnet-deploy.mjs --broadcast             Deploy + initialize + attest on Stellar Mainnet
  node scripts/mainnet-deploy.mjs --refund G...           Dry run of refunding leftover XLM
  node scripts/mainnet-deploy.mjs --refund G... --broadcast   Refund leftover XLM to G...`);
}

// ---------- secrets ----------
function loadDeployerKeypair() {
  let text;
  try {
    text = fs.readFileSync(KEY_FILE, "utf8");
  } catch {
    throw new AbortError(`Cannot read deployer key file ${KEY_FILE}`);
  }
  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
  const secret = vars.STELLAR_MAINNET_DEPLOYER_SECRET;
  const declaredPublic = vars.STELLAR_MAINNET_DEPLOYER_PUBLIC;
  if (!secret) throw new AbortError("STELLAR_MAINNET_DEPLOYER_SECRET missing from key file");
  let kp;
  try {
    kp = StellarSdk.Keypair.fromSecret(secret);
  } catch {
    throw new AbortError("STELLAR_MAINNET_DEPLOYER_SECRET is not a valid Stellar secret seed");
  }
  if (declaredPublic && kp.publicKey() !== declaredPublic) {
    throw new AbortError("Deployer secret does not match STELLAR_MAINNET_DEPLOYER_PUBLIC in key file");
  }
  if (kp.publicKey() !== EXPECTED_PUBLIC) {
    throw new AbortError(`Deployer public key ${kp.publicKey()} is not the expected throwaway wallet ${EXPECTED_PUBLIC}`);
  }
  return kp;
}

// ---------- network helpers ----------
async function rpcRaw(url, method, params) {
  const body = { jsonrpc: "2.0", id: 1, method };
  if (params !== undefined) body.params = params;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || "RPC error");
  return json.result;
}

async function pickRpc() {
  const status = [];
  let chosen = null;
  for (const url of RPC_URLS) {
    try {
      const [health, network] = await Promise.all([rpcRaw(url, "getHealth"), rpcRaw(url, "getNetwork")]);
      const ok = health?.status === "healthy" && network?.passphrase === NETWORK_PASSPHRASE;
      status.push({ url, ok, health: health?.status, protocol: network?.protocolVersion, latestLedger: health?.latestLedger });
      if (ok && !chosen) chosen = url;
    } catch (err) {
      status.push({ url, ok: false, error: err.message });
    }
  }
  if (!chosen) throw new AbortError("No healthy Stellar Mainnet Soroban RPC available: " + JSON.stringify(status));
  return { chosen, status };
}

async function horizonJson(pathname) {
  const res = await fetch(HORIZON_URL + pathname, { signal: AbortSignal.timeout(20000) });
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, ok: res.ok, json };
}

async function loadHorizonAccount(pub) {
  const r = await horizonJson(`/accounts/${pub}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new AbortError(`Horizon account lookup failed: HTTP ${r.status}`);
  return r.json;
}

async function ledgerParams() {
  const r = await horizonJson("/ledgers?order=desc&limit=1");
  const rec = r.json?._embedded?.records?.[0];
  if (!rec) throw new AbortError("Could not read latest Mainnet ledger from Horizon");
  return {
    sequence: rec.sequence,
    baseReserve: Number(rec.base_reserve_in_stroops),
    baseFee: Number(rec.base_fee_in_stroops),
    protocol: rec.protocol_version
  };
}

function nativeBalanceStroops(acct) {
  const b = acct.balances.find((x) => x.asset_type === "native");
  return Math.round(Number(b.balance) * STROOPS);
}

function minimumBalanceStroops(acct, baseReserve) {
  const sub = Number(acct.subentry_count || 0) + Number(acct.num_sponsoring || 0) - Number(acct.num_sponsored || 0);
  return (2 + sub) * baseReserve;
}

// ---------- wasm ----------
function loadAndVerifyWasm() {
  const p = path.join(rootDir, WASM_PATH);
  if (!fs.existsSync(p)) throw new AbortError(`WASM not found: ${WASM_PATH}`);
  const wasm = fs.readFileSync(p);
  const sha = crypto.createHash("sha256").update(wasm).digest("hex");
  if (sha !== EXPECTED_WASM_SHA256 || wasm.length !== EXPECTED_WASM_BYTES) {
    throw new AbortError(`WASM mismatch: got sha256 ${sha} (${wasm.length} bytes), expected ${EXPECTED_WASM_SHA256} (${EXPECTED_WASM_BYTES} bytes). Aborting.`);
  }
  return { wasm, sha256: sha, bytes: wasm.length, hash: StellarSdk.hash(wasm) };
}

// ---------- tx helpers ----------
function buildTx(sourceAccount, op) {
  return new StellarSdk.TransactionBuilder(sourceAccount, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op)
    .setTimeout(TX_TIMEOUT_S)
    .build();
}

function resourceSummary(sim) {
  try {
    const r = sim.transactionData.build().resources();
    return { instructions: r.instructions(), diskReadBytes: r.diskReadBytes(), writeBytes: r.writeBytes() };
  } catch {
    return null;
  }
}

async function simulate(server, tx) {
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    return { ok: false, error: String(sim.error || "simulation error") };
  }
  return {
    ok: true,
    sim,
    minResourceFee: Number(sim.minResourceFee || 0),
    fee: Number(INCLUSION_FEE) + Number(sim.minResourceFee || 0),
    resources: resourceSummary(sim)
  };
}

function txFeeStroops(envelopeXdr) {
  const parsed = StellarSdk.TransactionBuilder.fromXDR(envelopeXdr, NETWORK_PASSPHRASE);
  const inner = parsed.innerTransaction ?? parsed;
  return Number(inner.fee);
}

async function submitAndWait(server, preparedTx, label) {
  const sent = await server.sendTransaction(preparedTx);
  if (sent.status === "ERROR") {
    throw new AbortError(`${label}: submission rejected: ${sent.errorResult ? sent.errorResult.toXDR("base64") : JSON.stringify(sent)}`);
  }
  const hash = sent.hash;
  console.log(`  ${label}: submitted ${hash} (status ${sent.status}); waiting for ledger...`);
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    await sleep(2000);
    let res;
    try { res = await server.getTransaction(hash); } catch { continue; }
    if (res.status === "SUCCESS") {
      let h = await horizonJson(`/transactions/${hash}`);
      for (let i = 0; i < 10 && !(h.ok && h.json?.fee_charged != null); i++) {
        await sleep(2000);
        h = await horizonJson(`/transactions/${hash}`);
      }
      return {
        hash,
        ledger: res.ledger,
        createdAt: res.createdAt ? new Date(Number(res.createdAt) * 1000).toISOString() : null,
        feeCharged: h.json?.fee_charged != null ? Number(h.json.fee_charged) : null,
        result: res
      };
    }
    if (res.status === "FAILED") {
      throw new AbortError(`${label}: transaction ${hash} FAILED on ledger ${res.ledger}`);
    }
  }
  throw new AbortError(`${label}: timed out waiting for ${hash}`);
}

async function freshAccount(server, pub) {
  return server.getAccount(pub);
}

// ---------- fallback fee estimate from Testnet evidence ----------
async function testnetEvidenceFees() {
  const reg = JSON.parse(fs.readFileSync(path.join(rootDir, "config/registry.json"), "utf8"));
  const H = reg.horizonTestnetUrl || "https://horizon-testnet.stellar.org";
  const items = {
    upload: reg.uploadTxHash,
    deploy: reg.deployTxHash,
    init: reg.initTxHash,
    attest: reg.attestations.find((a) => a.endpointId === "rpc_main")?.txHash || reg.attestations[0].txHash
  };
  const out = {};
  for (const [k, h] of Object.entries(items)) {
    const r = await fetch(`${H}/transactions/${h}`, { signal: AbortSignal.timeout(20000) });
    const tx = await r.json();
    const parsed = StellarSdk.TransactionBuilder.fromXDR(tx.envelope_xdr, StellarSdk.Networks.TESTNET);
    const inner = parsed.innerTransaction ?? parsed;
    const sd = inner.toEnvelope().v1().tx().ext().sorobanData();
    const res = sd.resources();
    out[k] = {
      txHash: h,
      resourceFee: Number(sd.resourceFee().toString()),
      feeCharged: Number(tx.fee_charged),
      writeBytes: res.writeBytes(),
      instructions: res.instructions()
    };
  }
  return out;
}

async function configSetting(server, idName) {
  const key = StellarSdk.xdr.LedgerKey.configSetting(
    new StellarSdk.xdr.LedgerKeyConfigSetting({ configSettingId: StellarSdk.xdr.ConfigSettingId[idName]() })
  );
  const res = await server.getLedgerEntries(key);
  return res.entries[0].val.configSetting();
}

async function persistentTtl(server) {
  const cs = await configSetting(server, "configSettingStateArchival");
  return Number(cs.stateArchivalSettings().minPersistentTtl());
}

/**
 * Fallback when deploy/init/attest cannot be simulated on Mainnet (WASM or contract not on chain yet).
 * Non-rent part of each Testnet resource fee is kept; the rent part (dominant, scales with the
 * minimum persistent TTL) is scaled by mainnetTTL/testnetTTL. Upload is split using the live
 * Mainnet upload simulation vs the historical Testnet upload.
 */
async function fallbackEstimates(mainnetServer, mainnetUploadResourceFee) {
  const tn = await testnetEvidenceFees();
  const testnetServer = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
  const [ttlMain, ttlTest] = await Promise.all([persistentTtl(mainnetServer), persistentTtl(testnetServer)]);
  const ttlRatio = ttlMain / ttlTest;
  // Conservative: scale each whole Testnet resource fee by the TTL ratio (rent dominates writes,
  // and non-rent CPU/IO fees are similar on both networks, so this over-estimates slightly).
  const est = {};
  for (const k of ["deploy", "init", "attest"]) {
    est[k] = Math.ceil(tn[k].resourceFee * Math.max(1, ttlRatio)) + Number(INCLUSION_FEE);
  }
  void mainnetUploadResourceFee;
  return {
    estimates: est,
    basis: {
      testnetEvidence: tn,
      minPersistentTtlMainnet: ttlMain,
      minPersistentTtlTestnet: ttlTest,
      ttlRatio: Number(ttlRatio.toFixed(4))
    }
  };
}

// ---------- readiness report ----------
async function liveReadinessReport() {
  const report = await checkEndpoint({ url: ATTEST_ENDPOINT.url, targetProtocolVersion: TARGET_PROTOCOL });
  const preimage = JSON.stringify({
    url: report.url,
    protocol: report.protocol.current,
    latestLedger: report.lag.latestLedger,
    retentionStatus: report.retention?.status,
    score: report.score,
    checkedAt: report.checkedAt
  });
  const digest = crypto.createHash("sha256").update(preimage).digest("hex");
  return {
    report,
    preimage,
    digest,
    protocolVersion: Number(report.protocol.current),
    score: Number(report.score),
    retentionHealthy: report.retention?.status === "HEALTHY"
  };
}

function attestationArgs(pub, live) {
  return [
    StellarSdk.Address.fromString(pub).toScVal(),
    StellarSdk.nativeToScVal(ATTEST_ENDPOINT.endpointId, { type: "symbol" }),
    StellarSdk.nativeToScVal(live.protocolVersion, { type: "u32" }),
    StellarSdk.nativeToScVal(live.score, { type: "u32" }),
    StellarSdk.xdr.ScVal.scvBool(live.retentionHealthy),
    StellarSdk.xdr.ScVal.scvBytes(Buffer.from(live.digest, "hex"))
  ];
}

async function readContract(server, pub, contractId, fn, ...args) {
  const tx = buildTx(new StellarSdk.Account(pub, "0"), new StellarSdk.Contract(contractId).call(fn, ...args));
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${fn} simulation failed: ${sim.error}`);
  return StellarSdk.scValToNative(sim.result.retval);
}

const jsonSafe = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? Buffer.from(x).toString("hex") : (x && x.type === "Buffer" && Array.isArray(x.data) ? Buffer.from(x.data).toString("hex") : x))));

// ---------- refund ----------
async function runRefund(args, kp) {
  const dest = args.refund;
  if (!StellarSdk.StrKey.isValidEd25519PublicKey(dest)) throw new AbortError(`--refund destination is not a valid G... address: ${dest}`);
  const pub = kp.publicKey();
  if (dest === pub) throw new AbortError("--refund destination is the deployer itself");
  const acct = await loadHorizonAccount(pub);
  if (!acct) throw new AbortError(`UNFUNDED: deployer ${pub} does not exist on Mainnet; nothing to refund.`, 2);
  const lp = await ledgerParams();
  const destAcct = await loadHorizonAccount(dest);
  const balance = nativeBalanceStroops(acct);
  const fee = Number(INCLUSION_FEE);
  const hasSubentries = Number(acct.subentry_count) > 0 || Number(acct.num_sponsoring) > 0;
  const mode = destAcct && !hasSubentries ? "account_merge" : "payment";
  let amount;
  if (mode === "account_merge") amount = balance - fee;
  else {
    const minBal = minimumBalanceStroops(acct, lp.baseReserve);
    amount = balance - minBal - fee;
    if (!destAcct && amount < lp.baseReserve) throw new AbortError("Destination does not exist and leftover is below the base reserve; cannot create it.");
  }
  console.log(`Refund mode      : ${mode}${destAcct ? "" : " (destination does not exist yet)"}`);
  console.log(`Deployer balance : ${xlm(balance)} XLM`);
  console.log(`Amount to return : ${xlm(Math.max(0, amount))} XLM to ${dest}`);
  if (amount <= 0) throw new AbortError("Nothing to refund after reserve and fee.");
  if (!args.broadcast) {
    console.log("DRY RUN: refund not submitted. Re-run with --refund <G...> --broadcast to send it.");
    return;
  }
  const server = new StellarSdk.Horizon.Server(HORIZON_URL);
  const source = await server.loadAccount(pub);
  const op = mode === "account_merge"
    ? StellarSdk.Operation.accountMerge({ destination: dest })
    : StellarSdk.Operation.payment({ destination: dest, asset: StellarSdk.Asset.native(), amount: (amount / STROOPS).toFixed(7) });
  const tx = new StellarSdk.TransactionBuilder(source, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op).setTimeout(TX_TIMEOUT_S).build();
  tx.sign(kp);
  const r = await server.submitTransaction(tx);
  console.log(`Refund submitted : ${r.hash}`);
  console.log(`Explorer         : ${EXPLORER}/tx/${r.hash}`);
}

// ---------- main deploy flow ----------
async function runDeploy(args, kp) {
  const pub = kp.publicKey();
  const mode = args.broadcast ? "BROADCAST" : "DRY RUN (no transactions will be submitted)";
  console.log("\nStellar Upgrade Watch — ReadinessRegistry Mainnet deploy + attest");
  console.log("==================================================================");
  console.log(`Mode              : ${mode}`);
  console.log(`Deployer          : ${pub}`);

  const w = loadAndVerifyWasm();
  console.log(`WASM              : ${WASM_PATH}`);
  console.log(`WASM SHA-256      : ${w.sha256} (${w.bytes} bytes) — MATCH`);

  const { chosen, status } = await pickRpc();
  for (const s of status) console.log(`RPC ${s.ok ? "OK  " : "DOWN"}         : ${s.url}${s.ok ? ` (healthy, protocol ${s.protocol}, ledger ${s.latestLedger})` : ` (${s.error || s.health})`}`);
  console.log(`Using RPC         : ${chosen}`);
  const server = new StellarSdk.rpc.Server(chosen);

  const lp = await ledgerParams();
  const acct = await loadHorizonAccount(pub);
  const baseReserveXlm = xlm(lp.baseReserve);
  console.log(`Mainnet ledger    : ${lp.sequence} (protocol ${lp.protocol}, base reserve ${baseReserveXlm} XLM)`);

  // Live readiness data (real, fetched now)
  const live = await liveReadinessReport();
  console.log(`Live check        : ${ATTEST_ENDPOINT.url} -> P${live.protocolVersion}, score ${live.score}, ${live.report.severity}, retention ${live.report.retention?.status}, ledger ${live.report.lag.latestLedger}`);
  console.log(`Report SHA-256    : ${live.digest}`);
  if (live.protocolVersion !== TARGET_PROTOCOL) {
    throw new AbortError(`Live endpoint reports Protocol ${live.protocolVersion}, expected ${TARGET_PROTOCOL}; refusing to attest.`);
  }

  // Simulate upload (works even if the source account is not funded)
  const uploadSim = await simulate(server, buildTx(new StellarSdk.Account(pub, "0"), StellarSdk.Operation.uploadContractWasm({ wasm: w.wasm })));
  if (!uploadSim.ok) throw new AbortError(`Upload simulation failed: ${uploadSim.error}`);
  const wasmAlreadyUploaded = uploadSim.resources && uploadSim.resources.writeBytes === 0;
  console.log(`Upload simulation : OK, resource fee ${xlm(uploadSim.minResourceFee)} XLM, writeBytes ${uploadSim.resources?.writeBytes}${wasmAlreadyUploaded ? " (WASM already on Mainnet)" : ""}`);

  // Estimate remaining steps
  const fees = { upload: wasmAlreadyUploaded ? Number(INCLUSION_FEE) : uploadSim.fee };
  const feeSource = { upload: wasmAlreadyUploaded ? "already uploaded" : "mainnet simulation" };
  let fallback = null;
  const salt = crypto.randomBytes(32);
  const deployOp = StellarSdk.Operation.createCustomContract({ wasmHash: w.hash, address: StellarSdk.Address.fromString(pub), salt });
  const deploySim = await simulate(server, buildTx(new StellarSdk.Account(pub, "0"), deployOp));
  let predictedContractId = null;
  if (deploySim.ok) {
    fees.deploy = deploySim.fee;
    feeSource.deploy = "mainnet simulation";
    predictedContractId = StellarSdk.Address.fromScAddress(deploySim.sim.result.retval.address()).toString();
  }
  // init + attest cannot be simulated before the contract exists; use Testnet evidence scaled to Mainnet rent
  fallback = await fallbackEstimates(server, uploadSim.minResourceFee);
  if (!deploySim.ok) {
    fees.deploy = fallback.estimates.deploy;
    feeSource.deploy = "testnet evidence, rent-scaled (WASM not on Mainnet yet)";
  }
  fees.init = fallback ? fallback.estimates.init : 0;
  feeSource.init = fallback ? "testnet evidence, rent-scaled" : "pending";
  fees.attest = fallback ? fallback.estimates.attest : 0;
  feeSource.attest = fallback ? "testnet evidence, rent-scaled" : "pending";

  if (predictedContractId) {
    const c = new StellarSdk.Contract(predictedContractId);
    const initSim = await simulate(server, buildTx(new StellarSdk.Account(pub, "0"), c.call("initialize", StellarSdk.Address.fromString(pub).toScVal(), StellarSdk.xdr.ScVal.scvBool(true))));
    if (initSim.ok) { fees.init = initSim.fee; feeSource.init = "mainnet simulation"; }
  }

  const totalFee = fees.upload + fees.deploy + fees.init + fees.attest;
  const totalWithMargin = Math.ceil(totalFee * FEE_MARGIN);
  const accountReserve = 2 * lp.baseReserve; // account base reserve (2 x base reserve)
  const needed = totalWithMargin + accountReserve + Number(INCLUSION_FEE); // + fee for later refund tx

  console.log("\nEstimated fees");
  for (const k of ["upload", "deploy", "init", "attest"]) {
    console.log(`  ${k.padEnd(7)}: ${xlm(fees[k]).padStart(12)} XLM   (${feeSource[k]})`);
  }
  console.log(`  total  : ${xlm(totalFee).padStart(12)} XLM  (+10% margin: ${xlm(totalWithMargin)} XLM)`);
  console.log(`  account reserve kept: ${xlm(accountReserve)} XLM; total needed incl. reserve: ${xlm(needed)} XLM`);
  if (fallback) {
    console.log(`  fallback basis: min persistent TTL mainnet ${fallback.basis.minPersistentTtlMainnet} vs testnet ${fallback.basis.minPersistentTtlTestnet} ledgers (x${fallback.basis.ttlRatio})`);
  }

  if (!acct) {
    console.log(`\nUNFUNDED: Mainnet account ${pub} does not exist yet (Horizon 404).`);
    console.log(`Send at least ${(needed / STROOPS).toFixed(2)} XLM to ${pub}, then re-run.`);
    console.log(`10 XLM is ${10 * STROOPS >= needed ? "enough" : "NOT enough"} for this estimate.`);
    if (args.broadcast) throw new AbortError("Refusing to broadcast: deployer account is unfunded.", 2);
    console.log("Dry run finished; nothing was submitted.");
    process.exitCode = 2;
    return;
  }

  const balance = nativeBalanceStroops(acct);
  console.log(`\nAccount balance   : ${xlm(balance)} XLM (subentries ${acct.subentry_count})`);
  if (balance < needed) {
    const msg = `INSUFFICIENT BALANCE: ${xlm(balance)} XLM < estimated need ${xlm(needed)} XLM (fees with margin + reserve). Top up ${pub}.`;
    if (args.broadcast) throw new AbortError("Refusing to broadcast: " + msg, 3);
    console.log(msg);
    console.log("Dry run finished; nothing was submitted.");
    process.exitCode = 3;
    return;
  }
  console.log(`Balance check     : OK (>= ${xlm(needed)} XLM needed)`);

  if (!args.broadcast) {
    console.log("\nDry run complete. Nothing was submitted. Re-run with --broadcast to deploy.");
    return;
  }

  // ---------------- BROADCAST ----------------
  if (fs.existsSync(EVIDENCE_PATH)) {
    const prev = JSON.parse(fs.readFileSync(EVIDENCE_PATH, "utf8"));
    if (prev.contractId && prev.transactions?.attest?.hash) {
      throw new AbortError(`evidence/mainnet-proof.json already records contract ${prev.contractId}; refusing to deploy again.`);
    }
  }
  const startedAt = new Date().toISOString();
  const balanceBefore = balance;
  const txs = {};
  console.log("\nBroadcasting to Stellar Mainnet...");

  // 1. Upload WASM
  if (!wasmAlreadyUploaded) {
    const src = await freshAccount(server, pub);
    const prepared = await server.prepareTransaction(buildTx(src, StellarSdk.Operation.uploadContractWasm({ wasm: w.wasm })));
    prepared.sign(kp);
    const r = await submitAndWait(server, prepared, "upload");
    txs.upload = { hash: r.hash, ledger: r.ledger, feeCharged: r.feeCharged, maxFee: txFeeStroops(prepared.toXDR()) };
  } else {
    txs.upload = { skipped: true, reason: "WASM already present on Mainnet" };
  }

  // 2. Create contract (createContractV2, no constructor args — same as Testnet)
  {
    const src = await freshAccount(server, pub);
    const prepared = await server.prepareTransaction(buildTx(src, deployOp));
    prepared.sign(kp);
    const preSim = await simulate(server, buildTx(src, deployOp));
    const preId = preSim.ok ? StellarSdk.Address.fromScVal(preSim.sim.result.retval).toString() : null;
    if (preId) console.log(`  deploy simulation OK, resource fee ${xlm(preSim.minResourceFee)} XLM, predicted contract ${preId}`);
    const r = await submitAndWait(server, prepared, "deploy");
    try {
      predictedContractId = StellarSdk.Address.fromScVal(r.result.returnValue).toString();
    } catch {
      predictedContractId = preId;
    }
    if (!predictedContractId) throw new AbortError(`deploy ${r.hash} succeeded but contract id could not be determined`);
    txs.deploy = { hash: r.hash, ledger: r.ledger, feeCharged: r.feeCharged, maxFee: txFeeStroops(prepared.toXDR()), salt: salt.toString("hex") };
    console.log(`  contract id: ${predictedContractId}`);
  }
  const contractId = predictedContractId;
  const contract = new StellarSdk.Contract(contractId);

  // 3. initialize(admin = deployer, restricted_mode = true) — same as Testnet init tx
  {
    const src = await freshAccount(server, pub);
    const prepared = await server.prepareTransaction(buildTx(src, contract.call("initialize", StellarSdk.Address.fromString(pub).toScVal(), StellarSdk.xdr.ScVal.scvBool(true))));
    prepared.sign(kp);
    const r = await submitAndWait(server, prepared, "init");
    txs.init = { hash: r.hash, ledger: r.ledger, feeCharged: r.feeCharged, maxFee: txFeeStroops(prepared.toXDR()), args: { admin: pub, restricted_mode: true } };
  }

  // 4. record_attestation with fresh live data
  const liveNow = await liveReadinessReport();
  if (liveNow.protocolVersion !== TARGET_PROTOCOL) throw new AbortError(`Live endpoint reports Protocol ${liveNow.protocolVersion}; refusing to attest.`);
  {
    const src = await freshAccount(server, pub);
    const prepared = await server.prepareTransaction(buildTx(src, contract.call("record_attestation", ...attestationArgs(pub, liveNow))));
    prepared.sign(kp);
    const r = await submitAndWait(server, prepared, "attest");
    txs.attest = { hash: r.hash, ledger: r.ledger, feeCharged: r.feeCharged, maxFee: txFeeStroops(prepared.toXDR()) };
  }

  // Read back on-chain state
  const sym = StellarSdk.nativeToScVal(ATTEST_ENDPOINT.endpointId, { type: "symbol" });
  const [admin, restricted, count, latest] = await Promise.all([
    readContract(server, pub, contractId, "get_admin"),
    readContract(server, pub, contractId, "is_restricted_mode"),
    readContract(server, pub, contractId, "get_count"),
    readContract(server, pub, contractId, "get_latest", sym)
  ]);
  const after = await loadHorizonAccount(pub);
  const balanceAfter = after ? nativeBalanceStroops(after) : null;
  const totalCharged = Object.values(txs).reduce((s, t) => s + (t.feeCharged || 0), 0);

  const withLinks = {};
  for (const [k, t] of Object.entries(txs)) withLinks[k] = t.hash ? { ...t, explorerUrl: `${EXPLORER}/tx/${t.hash}` } : t;

  const evidence = {
    project: "stellar-upgrade-watch",
    network: "Stellar Mainnet (Public)",
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcUrl: chosen,
    horizonUrl: HORIZON_URL,
    startedAt,
    completedAt: new Date().toISOString(),
    deployerPublicKey: pub,
    deployerExplorerUrl: `${EXPLORER}/account/${pub}`,
    contractId,
    contractExplorerUrl: `${EXPLORER}/contract/${contractId}`,
    wasmPath: WASM_PATH,
    wasmSha256: w.sha256,
    wasmBytes: w.bytes,
    transactions: withLinks,
    onChainState: jsonSafe({ admin: admin ? String(admin) : null, restrictedMode: restricted, attestationCount: count, latestAttestation: latest }),
    attestation: {
      endpointId: ATTEST_ENDPOINT.endpointId,
      name: ATTEST_ENDPOINT.name,
      url: ATTEST_ENDPOINT.url,
      checkedAt: liveNow.report.checkedAt,
      protocolVersion: liveNow.protocolVersion,
      score: liveNow.score,
      severity: liveNow.report.severity,
      latestLedger: liveNow.report.lag.latestLedger,
      retentionStatus: liveNow.report.retention?.status ?? null,
      retentionHealthy: liveNow.retentionHealthy,
      reportSha256: liveNow.digest,
      reportDigestPreimage: liveNow.preimage,
      txHash: txs.attest.hash,
      txLedger: txs.attest.ledger,
      explorerTxUrl: `${EXPLORER}/tx/${txs.attest.hash}`
    },
    fees: {
      totalFeeChargedStroops: totalCharged,
      totalFeeChargedXlm: xlm(totalCharged),
      balanceBeforeXlm: xlm(balanceBefore),
      balanceAfterXlm: balanceAfter != null ? xlm(balanceAfter) : null
    }
  };
  const text = JSON.stringify(evidence, null, 2) + "\n";
  if (/S[A-Z2-7]{55}/.test(text)) throw new AbortError("Refusing to write evidence: secret-like string detected");
  fs.writeFileSync(EVIDENCE_PATH, text, "utf8");

  console.log("\n=== MAINNET DEPLOY COMPLETE ===");
  console.log(`Contract : ${contractId}  ${EXPLORER}/contract/${contractId}`);
  for (const [k, t] of Object.entries(withLinks)) if (t.hash) console.log(`${k.padEnd(7)}  : ${t.hash}  ledger ${t.ledger}  fee ${xlm(t.feeCharged ?? 0)} XLM  ${t.explorerUrl}`);
  console.log(`Total fees charged: ${xlm(totalCharged)} XLM; balance after: ${balanceAfter != null ? xlm(balanceAfter) : "?"} XLM`);
  console.log(`Evidence written to evidence/mainnet-proof.json`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return usage();
  if (StellarSdk.Networks.PUBLIC !== NETWORK_PASSPHRASE) throw new AbortError("Unexpected SDK public network passphrase");
  const kp = loadDeployerKeypair();
  if (args.refund) return runRefund(args, kp);
  return runDeploy(args, kp);
}

main().catch((err) => {
  if (err instanceof AbortError) {
    console.error(`\nABORT: ${err.message}`);
    process.exit(err.code);
  }
  console.error("\nMainnet deploy failed:", err?.message || err);
  process.exit(1);
});
