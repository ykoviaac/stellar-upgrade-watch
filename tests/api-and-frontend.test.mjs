import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("GET /api/health returns service metadata and targetProtocolVersion", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/health"), { TARGET_PROTOCOL_VERSION: "30" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "stellar-upgrade-watch");
  assert.equal(body.targetProtocolVersion, 30);
});

test("OPTIONS preflight returns 204 with CORS headers", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/upgrades", { method: "OPTIONS" }), {});
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.match(res.headers.get("access-control-allow-methods"), /POST/);
});

test("GET /api/check without url parameter returns 400 error", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/check"), {});
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /Missing required parameter: url/);
});

test("Unknown API route returns 404 JSON", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/does-not-exist"), {});
  assert.equal(res.status, 404);
});

test("GET /api/plans returns Stellar-first payment tokens and 4 plans", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/plans"), {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.plans.length, 4);
  assert.equal(body.tokens[0].id, "stellar-usdc");
  assert.equal(body.tokens[1].id, "stellar-xlm");
});

test("GET /api/registry returns deployed Testnet contract ID and 6 anchored attestations", async () => {
  const res = await worker.fetch(new Request("https://example.com/api/registry"), {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.contractId, "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3");
  assert.equal(body.attestations.length, 6);
});

test("SEP-55 build-manifest.json exists and records deterministic SHA-256 WASM build", () => {
  const manifestPath = path.join(root, "contracts/readiness-registry/build-manifest.json");
  assert.equal(fs.existsSync(manifestPath), true);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.spec, "SEP-55");
  assert.equal(manifest.crate, "readiness-registry");
  assert.equal(manifest.deterministicVerified, true);
  assert.match(manifest.wasmSha256, /^[0-9a-f]{64}$/);
  assert.ok(manifest.wasmBytes > 0);
});

test("public/index.html contains One-Click No-Wallet Judge Walkthrough and WASM Upgrade Watcher sections", () => {
  const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.match(html, /id="judge-walkthrough"/);
  assert.match(html, /No Wallet Needed/);
  assert.match(html, /id="btn-judge-walkthrough"/);
  assert.match(html, /id="upgrades"/);
  assert.match(html, /id="upgrade-form"/);
});

test("public/app.js wires /api/scorecard, /api/upgrades, and /api/registry for Judge Walkthrough", () => {
  const appJs = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  assert.equal(appJs.includes("/api/scorecard"), true);
  assert.equal(appJs.includes("/api/upgrades"), true);
  assert.equal(appJs.includes("/api/registry"), true);
  assert.equal(appJs.includes("runJudgeWalkthrough"), true);
});

test("Repository source files contain zero Stellar S... secret keys", () => {
  const dirs = ["public", "worker/src", "scripts", "config"];
  for (const rel of dirs) {
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs)) {
      const full = path.join(abs, entry);
      if (!fs.statSync(full).isFile()) continue;
      const text = fs.readFileSync(full, "utf8");
      assert.doesNotMatch(text, /S[A-Z2-7]{55}/, `Possible secret key in ${rel}/${entry}`);
    }
  }
});

test("netlify.toml bundles watched-contracts.json alongside registry.json and plans.json", () => {
  const toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8");
  assert.equal(toml.includes("config/watched-contracts.json"), true);
  assert.equal(toml.includes("config/registry.json"), true);
  assert.equal(toml.includes("config/plans.json"), true);
});

test("README.md includes Judging Rubric Verification Table covering all 4 criteria", () => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.match(readme, /Judging Rubric Verification/);
  assert.match(readme, /Working Product/);
  assert.match(readme, /Innovation/);
  assert.match(readme, /Market Fit/);
  assert.match(readme, /Code Quality/);
});
