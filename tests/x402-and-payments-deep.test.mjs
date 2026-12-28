import test from "node:test";
import assert from "node:assert/strict";
import { buildX402Challenge, handleX402Check } from "../worker/src/x402.js";
import {
  PLANS,
  TOKENS,
  createOrder,
  signLicenseToken,
  verifyLicenseToken,
  verifyPaymentAndIssueLicense,
  getRecipientAddress,
  fetchXlmUsdRate,
  generateOrderId,
  generateUniqueCentTag,
  getPlan,
  getToken
} from "../worker/src/payments.js";

const SECRET = "unit-test-signing-secret-v3-extra-long";

function mockHorizonOk() {
  return async () =>
    new Response(
      JSON.stringify({
        current_protocol_version: 30,
        core_supported_protocol_version: 30,
        history_latest_ledger: 66220100,
        core_latest_ledger: 66220100,
        history_elder_ledger: 65000000,
        network_passphrase: "Public Global Stellar Network ; September 2015"
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
}

test("buildX402Challenge includes both stellar-mainnet USDC and solana-mainnet USDT accepts", () => {
  const stellarTok = TOKENS.find((t) => t.id === "stellar-usdc");
  const solTok = TOKENS.find((t) => t.id === "solana-usdt");
  const env = { [stellarTok.recipientEnvKey]: "GABC123", [solTok.recipientEnvKey]: "So111111" };
  const ch = buildX402Challenge({
    resourceUrl: "https://suw.test/api/x402/check?url=https://horizon.stellar.org",
    env
  });
  assert.equal(ch.x402Version, 1);
  assert.equal(ch.accepts.length, 2);
  assert.equal(ch.accepts[0].network, "stellar-mainnet");
  assert.equal(ch.accepts[0].payTo, "GABC123");
  assert.equal(ch.accepts[1].network, "solana-mainnet");
  assert.equal(ch.accepts[1].payTo, "So111111");
});

test("handleX402Check returns 400 when url query param is missing", async () => {
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check"),
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.status, 400);
});

test("handleX402Check returns 402 with x-payment-required header when unauthenticated", async () => {
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org"),
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.status, 402);
  const encoded = res.headers.get("x-payment-required");
  assert.ok(encoded);
  const decoded = JSON.parse(atob(encoded));
  assert.equal(decoded.x402Version, 1);
});

test("handleX402Check succeeds with valid Bearer license token", async () => {
  const token = await signLicenseToken({ sub: "ops@example.com", planId: PLANS[0].id, exp: Date.now() + 3600_000 }, SECRET);
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { authorization: `Bearer ${token}` }
    }),
    env: { SIGNING_SECRET: SECRET },
    fetchFn: mockHorizonOk()
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.paid, true);
  assert.equal(body.payment.mode, "license-token");
  assert.ok(res.headers.get("x-payment-response"));
});

test("handleX402Check rejects tampered Bearer token with 402", async () => {
  const token = await signLicenseToken({ sub: "ops@example.com", planId: PLANS[0].id, exp: Date.now() + 3600_000 }, SECRET);
  const tampered = token.slice(0, -4) + "AAAA";
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { authorization: `Bearer ${tampered}` }
    }),
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.status, 402);
});

test("handleX402Check accepts base64 X-PAYMENT containing licenseToken", async () => {
  const token = await signLicenseToken({ sub: "agent@example.com", planId: PLANS[0].id, exp: Date.now() + 3600_000 }, SECRET);
  const headerVal = btoa(JSON.stringify({ licenseToken: token }));
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { "x-payment": headerVal }
    }),
    env: { SIGNING_SECRET: SECRET },
    fetchFn: mockHorizonOk()
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.payment.mode, "x402-token");
});

test("handleX402Check accepts raw JSON X-PAYMENT exact proof when ALLOW_TEST_X402_PROOF=true", async () => {
  const proof = JSON.stringify({ scheme: "exact", network: "stellar-mainnet", txHash: "a".repeat(64), verified: true });
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { "x-payment": proof }
    }),
    env: { SIGNING_SECRET: SECRET, ALLOW_TEST_X402_PROOF: "true" },
    fetchFn: mockHorizonOk()
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.payment.mode, "x402-proof");
});

test("handleX402Check rejects exact proof when ALLOW_TEST_X402_PROOF is not enabled", async () => {
  const proof = JSON.stringify({ scheme: "exact", network: "stellar-mainnet", txHash: "a".repeat(64), verified: true });
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { "x-payment": proof }
    }),
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.status, 402);
});

test("handleX402Check falls back to 402 on malformed X-PAYMENT header", async () => {
  const res = await handleX402Check({
    request: new Request("https://suw.test/api/x402/check?url=https://horizon.stellar.org", {
      headers: { "x-payment": "%%%not-valid-base64-or-json%%%" }
    }),
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.status, 402);
});

test("signLicenseToken rejects short secrets and verifyLicenseToken rejects expired/wrong-secret tokens", async () => {
  await assert.rejects(() => signLicenseToken({ sub: "x" }, "short"));
  const bad1 = await verifyLicenseToken("not-a-token", SECRET);
  assert.equal(bad1.valid, false);

  const token = await signLicenseToken({ sub: "x@test.io", planId: PLANS[0].id, exp: Date.now() + 3600_000 }, SECRET);
  const wrongSecret = await verifyLicenseToken(token, "wrong-secret-longer-than-16");
  assert.equal(wrongSecret.valid, false);

  const expired = await signLicenseToken({ sub: "x@test.io", planId: PLANS[0].id, exp: Date.now() - 10_000 }, SECRET);
  const expCheck = await verifyLicenseToken(expired, SECRET);
  assert.equal(expCheck.valid, false);

  const valid = await verifyLicenseToken(token, SECRET);
  assert.equal(valid.valid, true);
  assert.equal(valid.payload.planId, PLANS[0].id);
});

test("createOrder validates planId and tokenId across all configured plans and token types", async () => {
  const mockRateFetch = async () =>
    new Response(JSON.stringify({ stellar: { usd: 0.42 } }), { status: 200, headers: { "content-type": "application/json" } });

  for (const plan of PLANS) {
    for (const token of TOKENS) {
      const order = await createOrder({ planId: plan.id, tokenId: token.id, env: { SIGNING_SECRET: SECRET }, fetchFn: mockRateFetch });
      assert.equal(order.planId, plan.id);
      assert.ok(order.orderId.startsWith("SUW-"));
      assert.ok(order.amountDisplay);
      assert.ok(order.amountAtomic);
    }
  }
  await assert.rejects(() => createOrder({ planId: "bad", tokenId: TOKENS[0].id, env: { SIGNING_SECRET: SECRET } }));
  await assert.rejects(() => createOrder({ planId: PLANS[0].id, tokenId: "bad-token", env: { SIGNING_SECRET: SECRET } }));
});

test("fetchXlmUsdRate uses CoinGecko live response and falls back cleanly on network error", async () => {
  const live = await fetchXlmUsdRate(async () => new Response(JSON.stringify({ stellar: { usd: 0.38 } }), { status: 200 }));
  assert.equal(live.rateUsd, 0.38);
  assert.equal(live.source, "coingecko-live");

  const fallback = await fetchXlmUsdRate(async () => { throw new Error("network down"); });
  assert.equal(fallback.rateUsd, 0.35);
  assert.equal(fallback.source, "fallback-estimate");
});

test("getRecipientAddress reads recipientEnvKey overrides and falls back to placeholder", () => {
  for (const tok of TOKENS) {
    assert.equal(getRecipientAddress(tok, { [tok.recipientEnvKey]: "CUSTOM_ADDR" }), "CUSTOM_ADDR");
    assert.equal(getRecipientAddress(tok, {}), tok.recipientPlaceholder);
  }
});

test("helper utilities generateOrderId, generateUniqueCentTag, getPlan, and getToken behave deterministically", () => {
  assert.match(generateOrderId(), /^SUW-[0-9A-F]{8}$/);
  const tag = generateUniqueCentTag();
  assert.ok(tag >= 1 && tag <= 99);
  assert.equal(getPlan("does-not-exist"), null);
  assert.ok(getToken(null));
  assert.equal(getToken("does-not-exist"), null);
});

test("verifyPaymentAndIssueLicense rejects missing or invalid txHash/order cleanly", async () => {
  const res = await verifyPaymentAndIssueLicense({
    order: null,
    txHash: "",
    env: { SIGNING_SECRET: SECRET }
  });
  assert.equal(res.verified, false);
});
