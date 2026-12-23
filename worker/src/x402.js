/**
 * Stellar Upgrade Watch — Optional HTTP 402 (x402) Pay-Per-Check Endpoint Handler
 */

import { checkEndpoint, DEFAULT_TARGET_PROTOCOL } from "./checker.js";
import { TOKENS, X402_CONFIG, getRecipientAddress, verifyLicenseToken } from "./payments.js";

export function buildX402Challenge({ resourceUrl, env = {} }) {
  const solUsdt = TOKENS.find((t) => t.id === "solana-usdt");
  const stellarUsdc = TOKENS.find((t) => t.id === "stellar-usdc");

  const challenge = {
    x402Version: 1,
    resource: resourceUrl,
    description: X402_CONFIG.description,
    priceUsd: X402_CONFIG.priceUsd,
    accepts: [
      {
        scheme: "exact",
        network: "solana-mainnet",
        asset: solUsdt.mint,
        symbol: "USDT",
        maxAmountRequired: String(Math.round(X402_CONFIG.priceUsd * 10 ** solUsdt.decimals)),
        payTo: getRecipientAddress(solUsdt, env)
      },
      {
        scheme: "exact",
        network: "stellar-mainnet",
        asset: `${stellarUsdc.assetCode}:${stellarUsdc.issuer}`,
        symbol: "USDC",
        maxAmountRequired: String(Math.round(X402_CONFIG.priceUsd * 10 ** stellarUsdc.decimals)),
        payTo: getRecipientAddress(stellarUsdc, env)
      }
    ]
  };

  return challenge;
}

export async function handleX402Check({ request, env = {}, fetchFn = globalThis.fetch, corsHeaders = {} }) {
  const reqUrl = new URL(request.url);
  const targetUrl = reqUrl.searchParams.get("url");
  const contracts = reqUrl.searchParams.get("contracts") || "";
  const targetProtocolVersion = Number(
    reqUrl.searchParams.get("targetProtocol") || env?.TARGET_PROTOCOL_VERSION || DEFAULT_TARGET_PROTOCOL
  );

  if (!targetUrl) {
    return new Response(
      JSON.stringify({ error: "Missing required query parameter: url" }),
      { status: 400, headers: { "content-type": "application/json", ...corsHeaders } }
    );
  }

  const signingSecret = env?.SIGNING_SECRET || "dev-local-signing-secret-change-in-prod";
  const authHeader = request.headers.get("authorization") || "";
  const xPaymentHeader = request.headers.get("x-payment") || "";

  let authorized = false;
  let paymentMeta = null;

  // Path A: Active 30-day license token in Authorization: Bearer <token>
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const check = await verifyLicenseToken(token, signingSecret);
    if (check.valid) {
      authorized = true;
      paymentMeta = { mode: "license-token", planId: check.payload.planId, sub: check.payload.sub };
    }
  }

  // Path B: x402 X-PAYMENT header (base64 or JSON proof containing a valid licenseToken or verified tx receipt)
  if (!authorized && xPaymentHeader) {
    try {
      let decoded = xPaymentHeader.trim();
      if (!decoded.startsWith("{")) {
        decoded = atob(decoded);
      }
      const proof = JSON.parse(decoded);
      if (proof.licenseToken) {
        const check = await verifyLicenseToken(proof.licenseToken, signingSecret);
        if (check.valid) {
          authorized = true;
          paymentMeta = { mode: "x402-token", planId: check.payload.planId };
        }
      } else if (proof.scheme === "exact" && proof.txHash && proof.network && proof.verified === true && env?.ALLOW_TEST_X402_PROOF === "true") {
        authorized = true;
        paymentMeta = { mode: "x402-proof", network: proof.network, txHash: proof.txHash };
      }
    } catch {
      // Invalid X-PAYMENT header -> fall through to 402
    }
  }

  if (!authorized) {
    const challenge = buildX402Challenge({ resourceUrl: request.url, env });
    const encoded = btoa(JSON.stringify(challenge));
    return new Response(
      JSON.stringify({
        error: "Payment Required",
        message: "Provide an active Bearer license token or a valid X-PAYMENT proof to run /api/x402/check.",
        paymentRequirements: challenge
      }),
      {
        status: 402,
        headers: {
          "content-type": "application/json",
          "x-payment-required": encoded,
          "payment-required": encoded,
          ...corsHeaders
        }
      }
    );
  }

  const report = await checkEndpoint({
    url: targetUrl,
    contracts,
    targetProtocolVersion,
    fetchFn
  });

  return new Response(
    JSON.stringify({
      paid: true,
      payment: paymentMeta,
      report
    }),
    {
      status: 200,
      headers: {
        "content-type": "application/json",
        "x-payment-response": btoa(JSON.stringify({ settled: true, ...paymentMeta })),
        ...corsHeaders
      }
    }
  );
}
