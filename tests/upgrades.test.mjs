import test from "node:test";
import assert from "node:assert/strict";
import { Address, xdr } from "@stellar/stellar-sdk";
import {
  isValidContractId,
  buildContractInstanceLedgerKeyXdr,
  decodeContractInstanceXdr,
  classifyUpgradeStatus,
  inspectWatchedContract,
  runUpgradeWatcher
} from "../worker/src/upgrades.js";
import { handleRequest } from "../worker/src/index.js";

const SAMPLE_CONTRACT = "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3";
const SAMPLE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const HASH_A = "2a4601ca97afc9ebab78673e14f2e38b80504037f411f3022b154282b20f327d";
const HASH_B = "fbb7432f31f14a980b9bf7f5801dca8182bed19d1fd8d25d234cf0508ac95909";

function makeWasmEntryXdr(contractId, hexHash) {
  const entry = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: new xdr.ExtensionPoint(0),
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(hexHash, "hex")),
          storage: null
        })
      )
    })
  );
  return entry.toXDR("base64");
}

function makeSacEntryXdr(contractId) {
  const entry = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: new xdr.ExtensionPoint(0),
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
          storage: null
        })
      )
    })
  );
  return entry.toXDR("base64");
}

function rpcResponse(result) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

test("isValidContractId accepts valid C... strkeys and rejects malformed inputs", () => {
  assert.equal(isValidContractId(SAMPLE_CONTRACT), true);
  assert.equal(isValidContractId(SAMPLE_SAC), true);
  assert.equal(isValidContractId("GAKL6ZF7VFIAQWVDDN5ZJLAHAIZXV3EMXW7QTW7B6HHBB3HV7BDBVCGY"), false);
  assert.equal(isValidContractId("CINVALID"), false);
  assert.equal(isValidContractId(""), false);
  assert.equal(isValidContractId(null), false);
});

test("buildContractInstanceLedgerKeyXdr produces decodable persistent contractData LedgerKey", () => {
  const keyB64 = buildContractInstanceLedgerKeyXdr(SAMPLE_CONTRACT);
  const decoded = xdr.LedgerKey.fromXDR(keyB64, "base64");
  assert.equal(decoded.switch().name, "contractData");
  assert.equal(decoded.contractData().key().switch().name, "scvLedgerKeyContractInstance");
  assert.equal(decoded.contractData().durability().name, "persistent");
});

test("buildContractInstanceLedgerKeyXdr throws on invalid contract ID", () => {
  assert.throws(() => buildContractInstanceLedgerKeyXdr("NOT_A_CONTRACT"), /Invalid Soroban contract ID/);
});

test("decodeContractInstanceXdr extracts 64-char hex WASM hash from contractExecutableWasm", () => {
  const xdrB64 = makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_A);
  const decoded = decodeContractInstanceXdr(xdrB64);
  assert.equal(decoded.executableType, "WASM");
  assert.equal(decoded.wasmHash, HASH_A);
});

test("decodeContractInstanceXdr identifies SAC built-in contracts", () => {
  const xdrB64 = makeSacEntryXdr(SAMPLE_SAC);
  const decoded = decodeContractInstanceXdr(xdrB64);
  assert.equal(decoded.executableType, "SAC_BUILTIN");
  assert.equal(decoded.wasmHash, null);
});

test("decodeContractInstanceXdr handles empty/null XDR gracefully", () => {
  assert.deepEqual(decodeContractInstanceXdr(""), { executableType: "UNKNOWN", wasmHash: null });
  assert.deepEqual(decodeContractInstanceXdr(null), { executableType: "UNKNOWN", wasmHash: null });
});

test("classifyUpgradeStatus detects UNCHANGED with case-insensitive hex match", () => {
  const res = classifyUpgradeStatus({
    executableType: "WASM",
    liveWasmHash: HASH_A.toUpperCase(),
    baselineWasmHash: HASH_A
  });
  assert.equal(res.status, "UNCHANGED");
  assert.equal(res.severity, "INFO");
  assert.equal(res.upgraded, false);
  assert.equal(res.diff, null);
});

test("classifyUpgradeStatus detects UPGRADED and returns previous -> new WASM diff", () => {
  const res = classifyUpgradeStatus({
    executableType: "WASM",
    liveWasmHash: HASH_B,
    baselineWasmHash: HASH_A
  });
  assert.equal(res.status, "UPGRADED");
  assert.equal(res.severity, "ALERT");
  assert.equal(res.upgraded, true);
  assert.deepEqual(res.diff, { previousWasmHash: HASH_A, newWasmHash: HASH_B });
});

test("classifyUpgradeStatus handles OBSERVED, SAC_BUILTIN, and NOT_FOUND", () => {
  assert.equal(classifyUpgradeStatus({ executableType: "WASM", liveWasmHash: HASH_A, baselineWasmHash: null }).status, "OBSERVED");
  assert.equal(classifyUpgradeStatus({ executableType: "SAC_BUILTIN", liveWasmHash: null, baselineWasmHash: null }).status, "SAC_BUILTIN");
  assert.equal(classifyUpgradeStatus({ executableType: "UNKNOWN", liveWasmHash: null, baselineWasmHash: HASH_A }).status, "NOT_FOUND");
});

test("inspectWatchedContract detects live WASM hash match and parses recent getEvents", async () => {
  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getLedgerEntries") {
      return rpcResponse({
        latestLedger: 6459500,
        entries: [
          {
            xdr: makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_A),
            lastModifiedLedgerSeq: 6412001,
            liveUntilLedgerSeq: 6532954
          }
        ]
      });
    }
    if (body.method === "getEvents") {
      return rpcResponse({
        events: [
          { id: "ev-1", ledger: 6459400, ledgerClosedAt: "2026-12-26T21:00:00Z", txHash: "abc123", type: "contract" }
        ]
      });
    }
    throw new Error("unexpected method " + body.method);
  };

  const out = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, label: "Registry", network: "testnet", baselineWasmHash: HASH_A },
    { fetchFn: mockFetch }
  );

  assert.equal(out.status, "UNCHANGED");
  assert.equal(out.liveWasmHash, HASH_A);
  assert.equal(out.latestLedger, 6459500);
  assert.equal(out.lastModifiedLedger, 6412001);
  assert.equal(out.recentEvents.length, 1);
  assert.equal(out.recentEvents[0].txHash, "abc123");
});

test("inspectWatchedContract detects UPGRADED transition when live WASM hash differs from baseline", async () => {
  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getLedgerEntries") {
      return rpcResponse({
        latestLedger: 6460000,
        entries: [{ xdr: makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_B), lastModifiedLedgerSeq: 6459999 }]
      });
    }
    return rpcResponse({ events: [] });
  };

  const out = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, label: "Registry", network: "testnet", baselineWasmHash: HASH_A },
    { fetchFn: mockFetch }
  );

  assert.equal(out.status, "UPGRADED");
  assert.equal(out.severity, "ALERT");
  assert.equal(out.upgraded, true);
  assert.equal(out.diff.previousWasmHash, HASH_A);
  assert.equal(out.diff.newWasmHash, HASH_B);
});

test("inspectWatchedContract survives getEvents failure without failing ledger inspection", async () => {
  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getLedgerEntries") {
      return rpcResponse({
        latestLedger: 6460100,
        entries: [{ xdr: makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_A), lastModifiedLedgerSeq: 6412001 }]
      });
    }
    return new Response("Forbidden", { status: 403 });
  };

  const out = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, network: "testnet", baselineWasmHash: HASH_A },
    { fetchFn: mockFetch }
  );

  assert.equal(out.status, "UNCHANGED");
  assert.deepEqual(out.recentEvents, []);
});

test("inspectWatchedContract handles missing/archived contract entry as NOT_FOUND", async () => {
  const mockFetch = async () => rpcResponse({ latestLedger: 6460100, entries: [] });
  const out = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, network: "testnet", baselineWasmHash: HASH_A },
    { fetchFn: mockFetch }
  );
  assert.equal(out.status, "NOT_FOUND");
  assert.equal(out.executableType, "NOT_FOUND");
});

test("inspectWatchedContract returns CRITICAL ERROR on invalid contract ID without calling RPC", async () => {
  let called = false;
  const mockFetch = async () => {
    called = true;
    return rpcResponse({});
  };
  const out = await inspectWatchedContract({ contractId: "BAD_ID", network: "testnet" }, { fetchFn: mockFetch });
  assert.equal(called, false);
  assert.equal(out.status, "ERROR");
  assert.equal(out.severity, "CRITICAL");
});

test("inspectWatchedContract returns CRITICAL ERROR on HTTP 500 or JSON-RPC error", async () => {
  const err500 = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, network: "testnet" },
    { fetchFn: async () => new Response("Internal Error", { status: 500 }) }
  );
  assert.equal(err500.status, "ERROR");
  assert.match(err500.error, /HTTP 500/);

  const rpcErr = await inspectWatchedContract(
    { contractId: SAMPLE_CONTRACT, network: "testnet" },
    {
      fetchFn: async () =>
        new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "bad params" } }), {
          status: 200
        })
    }
  );
  assert.equal(rpcErr.status, "ERROR");
  assert.match(rpcErr.error, /bad params/);
});

test("runUpgradeWatcher aggregates ALL_CLEAR, UPGRADE_DETECTED, and DEGRADED summary states", async () => {
  const allClear = await runUpgradeWatcher({
    contracts: [
      { contractId: SAMPLE_CONTRACT, network: "testnet", baselineWasmHash: HASH_A },
      { contractId: SAMPLE_SAC, network: "testnet" }
    ],
    includeEvents: false,
    fetchFn: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const isSac = body.params.keys[0] === buildContractInstanceLedgerKeyXdr(SAMPLE_SAC);
      return rpcResponse({
        latestLedger: 6460200,
        entries: [{ xdr: isSac ? makeSacEntryXdr(SAMPLE_SAC) : makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_A) }]
      });
    }
  });
  assert.equal(allClear.summary.alertState, "ALL_CLEAR");
  assert.equal(allClear.summary.unchanged, 1);
  assert.equal(allClear.summary.observed, 1);

  const upgraded = await runUpgradeWatcher({
    contracts: [{ contractId: SAMPLE_CONTRACT, network: "testnet", baselineWasmHash: HASH_A }],
    includeEvents: false,
    fetchFn: async () =>
      rpcResponse({
        latestLedger: 6460300,
        entries: [{ xdr: makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_B) }]
      })
  });
  assert.equal(upgraded.summary.alertState, "UPGRADE_DETECTED");
  assert.equal(upgraded.summary.upgraded, 1);

  const degraded = await runUpgradeWatcher({
    contracts: [{ contractId: "BAD", network: "testnet" }],
    includeEvents: false
  });
  assert.equal(degraded.summary.alertState, "DEGRADED");
  assert.equal(degraded.summary.errors, 1);
});

test("GET /api/upgrades with query params inspects custom contract and baseline via Worker router", async () => {
  const mockFetch = async () =>
    rpcResponse({
      latestLedger: 6460400,
      entries: [{ xdr: makeWasmEntryXdr(SAMPLE_CONTRACT, HASH_B), lastModifiedLedgerSeq: 6460399 }]
    });

  const req = new Request(
    `https://example.com/api/upgrades?contracts=${SAMPLE_CONTRACT}&network=testnet&baseline=${HASH_A}&events=false`
  );
  const res = await handleRequest(req, {}, {}, mockFetch);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.summary.upgraded, 1);
  assert.equal(data.summary.alertState, "UPGRADE_DETECTED");
  assert.equal(data.contracts[0].liveWasmHash, HASH_B);
});

test("POST /api/upgrades accepts JSON contract list via Worker router", async () => {
  const mockFetch = async () =>
    rpcResponse({
      latestLedger: 6460500,
      entries: [{ xdr: makeSacEntryXdr(SAMPLE_SAC), lastModifiedLedgerSeq: 6455384 }]
    });

  const req = new Request("https://example.com/api/upgrades", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ contracts: [SAMPLE_SAC], network: "testnet", includeEvents: false })
  });
  const res = await handleRequest(req, {}, {}, mockFetch);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.summary.total, 1);
  assert.equal(data.contracts[0].status, "SAC_BUILTIN");
});

test("inspectWatchedContract retries once on transient HTTP 429 and succeeds", async () => {
  const contractId = "CAKX2H6LIJJIPKUKF5WG2GI37TDC4HOMVBQJK5IPUFG32HK7RYTMLIB3";
  const wasmHex = "1daed164d36ca6f7e173f34b1e2ef80a9fd9e5277fe05497789edf4ad1c80cd1";
  const xdrBase64 = makeWasmEntryXdr(contractId, wasmHex);
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      return { ok: false, status: 429, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        jsonrpc: "2.0",
        id: 1,
        result: { latestLedger: 6473400, entries: [{ xdr: xdrBase64, lastModifiedLedgerSeq: 6473362 }] }
      })
    };
  };
  const res = await inspectWatchedContract(
    { contractId, label: "RetryTest", network: "testnet", baselineWasmHash: wasmHex },
    { fetchFn: mockFetch, includeEvents: false }
  );
  assert.equal(res.status, "UNCHANGED");
  assert.equal(res.liveWasmHash, wasmHex);
  assert.equal(calls, 2);
});

test("inspectWatchedContract fails over to secondary Mainnet RPC when primary returns 503", async () => {
  const contractId = "CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2";
  const wasmHex = "5db738b05d9148128a240b0e2c1cb935c2805192bf98a579421aacda364c8dae";
  const xdrBase64 = makeWasmEntryXdr(contractId, wasmHex);
  const seenUrls = [];
  const mockFetch = async (url) => {
    seenUrls.push(url);
    if (url.includes("mainnet.sorobanrpc.com")) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        jsonrpc: "2.0",
        id: 1,
        result: { latestLedger: 66220000, entries: [{ xdr: xdrBase64, lastModifiedLedgerSeq: 66151484 }] }
      })
    };
  };
  const res = await inspectWatchedContract(
    { contractId, label: "Soroswap Factory", network: "mainnet", baselineWasmHash: wasmHex },
    { fetchFn: mockFetch, includeEvents: false }
  );
  assert.equal(res.status, "UNCHANGED");
  assert.equal(res.liveWasmHash, wasmHex);
  assert.ok(seenUrls.some((u) => u.includes("lightsail.network")), "expected failover to secondary Mainnet RPC");
});
