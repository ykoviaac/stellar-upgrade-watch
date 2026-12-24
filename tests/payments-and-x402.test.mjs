import test from "node:test";
import assert from "node:assert/strict";
import {
  TOKENS,
  createOrder,
  verifyPaymentAndIssueLicense,
  verifyLicenseToken
} from "../worker/src/payments.js";
import { handleX402Check } from "../worker/src/x402.js";

function createMemoryKv() {
  const store = new Map();
  return {
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, v); }
  };
}

const TEST_ENV = {
  SOLANA_PUBLIC_ADDRESS: "<SOLANA_PUBLIC_ADDRESS>",
  STELLAR_PUBLIC_ADDRESS: "<STELLAR_PUBLIC_ADDRESS>",
  SIGNING_SECRET: "unit-test-hmac-secret-at-least-32-chars"
};

test("token display order defaults to Stellar USDC followed by Stellar XLM, Solana USDT, Solana USDC", () => {
  assert.deepEqual(
    TOKENS.map((t) => t.id),
    ["stellar-usdc", "stellar-xlm", "solana-usdt", "solana-usdc"]
  );
  assert.equal(TOKENS[0].default, true);
});

test("Solana USDT payment verification issues 30-day HMAC license and blocks replay via KV", async () => {
  const kv = createMemoryKv();
  const env = { ...TEST_ENV, WATCH_KV: kv };
  const order = await createOrder({ planId: "starter", tokenId: "solana-usdt", env });
  assert.equal(order.recipient, "<SOLANA_PUBLIC_ADDRESS>");
  assert.ok(order.uniqueCents >= 1 && order.uniqueCents <= 99);

  const mockFetch = async () =>
    new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        meta: {
          err: null,
          preTokenBalances: [
            { accountIndex: 2, mint: order.mint, owner: order.recipient, uiTokenAmount: { amount: "1000000" } }
          ],
          postTokenBalances: [
            {
              accountIndex: 2,
              mint: order.mint,
              owner: order.recipient,
              uiTokenAmount: { amount: String(1000000n + BigInt(order.amountAtomic)) }
            }
          ]
        }
      }
    }));

  const txHash = "5j7s6NiJS3JAkvgkoc18WVAsiSaci2pxB2A6ueCJP4tprA2TFg9wSyTLeYouxPBJEMzJinENTkpA52YStRW5Dia7";
  const res = await verifyPaymentAndIssueLicense({ order, txHash, env, fetchFn: mockFetch });
  assert.equal(res.verified, true);
  assert.ok(res.licenseToken.startsWith("suw1."));

  // Verify HMAC token & tamper rejection
  const valid = await verifyLicenseToken(res.licenseToken, env.SIGNING_SECRET);
  assert.equal(valid.valid, true);
  assert.equal(valid.payload.planId, "starter");

  const tampered = await verifyLicenseToken(res.licenseToken + "x", env.SIGNING_SECRET);
  assert.equal(tampered.valid, false);

  // Replay attempt must fail
  const replay = await verifyPaymentAndIssueLicense({ order, txHash, env, fetchFn: mockFetch });
  assert.equal(replay.verified, false);
  assert.match(replay.reason, /replay/i);
});

test("Stellar USDC memo payment verification succeeds on matching memo, issuer, and amount", async () => {
  const kv = createMemoryKv();
  const env = { ...TEST_ENV, WATCH_KV: kv };
  const order = await createOrder({ planId: "team", tokenId: "stellar-usdc", env });
  assert.equal(order.memo, order.orderId);
  assert.equal(order.recipient, "<STELLAR_PUBLIC_ADDRESS>");

  const mockFetch = async (url) => {
    if (url.endsWith("/payments")) {
      return new Response(JSON.stringify({
        _embedded: {
          records: [
            {
              type: "payment",
              to: order.recipient,
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: order.issuer,
              amount: "149.0000000"
            }
          ]
        }
      }));
    }
    return new Response(JSON.stringify({ successful: true, memo: order.memo }));
  };

  const res = await verifyPaymentAndIssueLicense({
    order,
    txHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    env,
    fetchFn: mockFetch
  });
  assert.equal(res.verified, true);
  assert.equal(res.planId, "team");
});

test("x402 endpoint returns 402 Payment Required when unpaid and 200 OK with valid Bearer license", async () => {
  const unpaidReq = new Request("https://watch.local/api/x402/check?url=https://soroban-testnet.stellar.org");
  const unpaidRes = await handleX402Check({ request: unpaidReq, env: TEST_ENV });
  assert.equal(unpaidRes.status, 402);
  assert.ok(unpaidRes.headers.get("x-payment-required"));
  const body402 = await unpaidRes.json();
  assert.equal(body402.paymentRequirements.priceUsd, 0.05);
  assert.equal(body402.paymentRequirements.accepts[0].payTo, "<STELLAR_PUBLIC_ADDRESS>");

  // Issue a valid license token via mock Solana order
  const kv = createMemoryKv();
  const env = { ...TEST_ENV, WATCH_KV: kv };
  const order = await createOrder({ planId: "starter", tokenId: "solana-usdc", env });
  const mockPayFetch = async () =>
    new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        meta: {
          err: null,
          preTokenBalances: [],
          postTokenBalances: [
            { accountIndex: 1, mint: order.mint, owner: order.recipient, uiTokenAmount: { amount: order.amountAtomic } }
          ]
        }
      }
    }));
  const verified = await verifyPaymentAndIssueLicense({
    order,
    txHash: "4k8s6NiJS3JAkvgkoc18WVAsiSaci2pxB2A6ueCJP4tprA2TFg9wSyTLeYouxPBJEMzJinENTkpA52YStRW5Dia8",
    env,
    fetchFn: mockPayFetch
  });

  const mockRpcFetch = async (_u, opts) => {
    const b = JSON.parse(opts.body);
    if (b.method === "getHealth") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { status: "healthy", latestLedger: 6400000, oldestLedger: 6279041, latestLedgerCloseTime: String(Math.floor(Date.now() / 1000)) }
      }));
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: 30, sequence: 6400000 } }));
  };

  const paidReq = new Request("https://watch.local/api/x402/check?url=https://soroban-testnet.stellar.org", {
    headers: { authorization: `Bearer ${verified.licenseToken}` }
  });
  const paidRes = await handleX402Check({ request: paidReq, env, fetchFn: mockRpcFetch });
  assert.equal(paidRes.status, 200);
  const paidBody = await paidRes.json();
  assert.equal(paidBody.paid, true);
  assert.equal(paidBody.report.severity, "READY");
});
