import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const registry = JSON.parse(fs.readFileSync(path.join(rootDir, "config/registry.json"), "utf8"));
const watched = JSON.parse(fs.readFileSync(path.join(rootDir, "config/watched-contracts.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "contracts/readiness-registry/build-manifest.json"), "utf8"));
const proof = JSON.parse(fs.readFileSync(path.join(rootDir, "evidence/v3-onchain-proof.json"), "utf8"));
const runJson = JSON.parse(fs.readFileSync(path.join(rootDir, "run.json"), "utf8"));

test("SEP-55 build-manifest.json matches deployed registry.json WASM SHA-256 and byte length 100%", () => {
  assert.equal(manifest.spec, "SEP-55");
  assert.equal(manifest.deterministicVerified, true);
  assert.equal(manifest.wasmSha256, registry.wasmSha256);
  assert.equal(manifest.wasmBytes, registry.wasmBytes);
});

test("evidence/v3-onchain-proof.json matches registry.json contract ID, WASM hash, and live upgrade txs", () => {
  assert.equal(proof.readinessRegistry.contractId, registry.contractId);
  assert.equal(proof.readinessRegistry.wasmSha256, registry.wasmSha256);
  assert.equal(proof.readinessRegistry.sep55ByteForByteMatch, true);
  assert.equal(proof.liveDetectedUpgradeProof.demoContractId, registry.liveUpgradeProof.demoContractId);
  assert.equal(proof.liveDetectedUpgradeProof.upgradeTxHash, registry.liveUpgradeProof.upgradeTxHash);
  assert.equal(proof.liveDetectedUpgradeProof.recordUpgradeTxHash, registry.liveUpgradeProof.recordUpgradeTxHash);
  assert.equal(proof.liveDetectedUpgradeProof.v1Version, 1);
  assert.equal(proof.liveDetectedUpgradeProof.v2Version, 2);
  assert.notEqual(proof.liveDetectedUpgradeProof.v1WasmSha256, proof.liveDetectedUpgradeProof.v2WasmSha256);
});

test("run.json proof artifact passed all 27 live on-chain, SEP-55, Mainnet WASM, and endpoint checks", () => {
  assert.equal(runJson.summary.allPassed, true);
  assert.equal(runJson.summary.passed, runJson.summary.total);
  assert.ok(runJson.summary.total >= 27);
  assert.equal(runJson.sep55ByteForByteMatch, true);
  assert.equal(runJson.contractId, registry.contractId);
  assert.equal(runJson.wasmSha256, manifest.wasmSha256);
});

test("config/watched-contracts.json includes UpgradeDemo canary + ReadinessRegistry v2.0.0 + 5 Mainnet WASM contracts", () => {
  const ids = watched.contracts.map((c) => c.contractId);
  assert.ok(ids.includes(registry.contractId));
  assert.ok(ids.includes(registry.liveUpgradeProof.demoContractId));
  const mainnetWasm = watched.contracts.filter((c) => c.network === "mainnet");
  assert.equal(mainnetWasm.length, 5);
  for (const c of mainnetWasm) {
    assert.match(c.contractId, /^C[A-Z2-7]{55}$/);
    assert.match(c.baselineWasmHash, /^[0-9a-f]{64}$/);
  }
});

test("public/index.html and public/app.js reference v3 contract ID and SEP-55 hash with zero stale v2 hashes", () => {
  const html = fs.readFileSync(path.join(rootDir, "public/index.html"), "utf8");
  const app = fs.readFileSync(path.join(rootDir, "public/app.js"), "utf8");
  assert.equal(html.includes(registry.contractId), true);
  assert.equal(html.includes(registry.wasmSha256), true);
  assert.equal(app.includes(registry.contractId), true);
  assert.equal(html.includes("870953c6d2ebd0c93db7eea908508439960e4d79c459529ede596ef851b2e2aa"), false);
  assert.equal(app.includes("870953c6d2ebd0c93db7eea908508439960e4d79c459529ede596ef851b2e2aa"), false);
});

test("daily-live-proof.yml scheduled GitHub Actions workflow exists and runs verify:onchain + readiness-gate", () => {
  const yml = fs.readFileSync(path.join(rootDir, ".github/workflows/daily-live-proof.yml"), "utf8");
  assert.match(yml, /schedule:/);
  assert.match(yml, /cron:/);
  assert.match(yml, /verify:onchain/);
  assert.match(yml, /readiness-gate.mjs/);
});

test("action.yml defines reusable GitHub Action CI Readiness Gate inputs", () => {
  const actionYml = fs.readFileSync(path.join(rootDir, "action.yml"), "utf8");
  assert.match(actionYml, /target-protocol/);
  assert.match(actionYml, /min-score/);
  assert.match(actionYml, /readiness-gate.mjs/);
});

test("all 6 anchored attestations in registry.json have valid 64-hex tx hashes and Protocol 30 scores", () => {
  assert.equal(registry.attestations.length, 6);
  for (const a of registry.attestations) {
    assert.match(a.txHash, /^[0-9a-f]{64}$/);
    assert.match(a.reportSha256, /^[0-9a-f]{64}$/);
    assert.equal(a.protocolVersion, 30);
    assert.ok(a.score >= 80 && a.score <= 100);
  }
});

test("no Stellar secret keys (S...) are leaked anywhere in config, evidence, or public assets", () => {
  const files = [
    "config/registry.json",
    "config/watched-contracts.json",
    "evidence/v3-onchain-proof.json",
    "run.json",
    "public/index.html",
    "public/app.js"
  ];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.equal(/S[A-Z2-7]{55}/.test(text), false, `Potential secret key in ${rel}`);
  }
});
