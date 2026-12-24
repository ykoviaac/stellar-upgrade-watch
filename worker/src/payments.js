/**
 * Stellar Upgrade Watch — Self-Serve 30-Day Prepaid Crypto Checkout & Verifier
 * Supports Stellar USDC (default), Stellar XLM, Solana USDT, and Solana USDC.
 * Uses Web Crypto HMAC-SHA256 for 30-day license tokens and KV for replay protection.
 */

import plansConfig from "../../config/plans.json" with { type: "json" };

export const PLANS = plansConfig.plans;
export const TOKENS = plansConfig.tokens;
export const X402_CONFIG = plansConfig.x402;
export const BILLING_CYCLE_DAYS = plansConfig.billingCycleDays || 30;

export function getPlan(planId) {
  return PLANS.find((p) => p.id === planId) || null;
}

export function getToken(tokenId) {
  if (!tokenId) return TOKENS.find((t) => t.default) || TOKENS[0];
  return TOKENS.find((t) => t.id === tokenId) || null;
}

export function getRecipientAddress(token, env = {}) {
  const fromEnv = env?.[token.recipientEnvKey];
  if (fromEnv && typeof fromEnv === "string" && fromEnv.trim()) {
    return fromEnv.trim();
  }
  return token.recipientPlaceholder;
}

export function generateOrderId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `SUW-${hex}`;
}

export function generateUniqueCentTag() {
  const bytes = new Uint8Array(1);
  crypto.getRandomValues(bytes);
  return (bytes[0] % 99) + 1; // 1..99 cents
}

export async function fetchXlmUsdRate(fetchFn = globalThis.fetch) {
  try {
    const res = await fetchFn(
      "https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd",
      { headers: { accept: "application/json" } }
    );
    if (res.ok) {
      const data = await res.json();
      const rate = Number(data?.stellar?.usd);
      if (Number.isFinite(rate) && rate > 0) {
        return { rateUsd: rate, source: "coingecko-live" };
      }
    }
  } catch {
    // Fallback below
  }
  return { rateUsd: 0.35, source: "fallback-estimate" };
}

export async function createOrder({
  planId,
  tokenId = "stellar-usdc",
  env = {},
  fetchFn = globalThis.fetch
}) {
  const plan = getPlan(planId);
  if (!plan) throw new Error(`Unknown plan: ${planId}`);

  const token = getToken(tokenId);
  if (!token) throw new Error(`Unknown token: ${tokenId}`);

  const orderId = generateOrderId();
  const recipient = getRecipientAddress(token, env);
  const now = Date.now();
  const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();

  let amountDisplay;
  let amountAtomic;
  let uniqueCents = null;
  let memo = null;
  let quote = null;

  if (token.uniqueCentTag) {
    uniqueCents = generateUniqueCentTag();
    const totalUsd = Number((plan.usd + uniqueCents / 100).toFixed(2));
    amountDisplay = totalUsd.toFixed(2);
    amountAtomic = String(Math.round(totalUsd * 10 ** token.decimals));
  } else if (token.isStablecoin) {
    memo = orderId;
    amountDisplay = plan.usd.toFixed(2);
    amountAtomic = String(Math.round(plan.usd * 10 ** token.decimals));
  } else {
    // Stellar XLM native live quote
    memo = orderId;
    const { rateUsd, source } = await fetchXlmUsdRate(fetchFn);
    const xlmAmount = Number((plan.usd / rateUsd).toFixed(4));
    amountDisplay = xlmAmount.toFixed(4);
    amountAtomic = String(Math.round(xlmAmount * 10 ** token.decimals));
    quote = {
      rateUsd,
      source,
      slippageTolerancePct: token.slippageTolerancePct || 2,
      lockedUntil: expiresAt
    };
  }

  const order = {
    orderId,
    planId: plan.id,
    planName: plan.name,
    billing: plan.billing,
    targets: plan.targets,
    usd: plan.usd,
    tokenId: token.id,
    chain: token.chain,
    symbol: token.symbol,
    mint: token.mint || null,
    issuer: token.issuer || null,
    decimals: token.decimals,
    recipient,
    amountDisplay,
    amountAtomic,
    uniqueCents,
    memo,
    quote,
    createdAt: new Date(now).toISOString(),
    expiresAt
  };

  if (env?.WATCH_KV) {
    await env.WATCH_KV.put(`order:${orderId}`, JSON.stringify(order), { expirationTtl: 3600 });
  }

  return order;
}

function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function signLicenseToken(payload, secret) {
  if (!secret || secret.length < 16) {
    throw new Error("SIGNING_SECRET must be at least 16 characters.");
  }
  const enc = new TextEncoder();
  const bodyB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(bodyB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return `suw1.${bodyB64}.${sigB64}`;
}

export async function verifyLicenseToken(token, secret) {
  if (!token || typeof token !== "string" || !secret) {
    return { valid: false, reason: "Missing token or secret" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "suw1") {
    return { valid: false, reason: "Malformed token format" };
  }
  const [, bodyB64, sigB64] = parts;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  let sigBytes;
  try {
    sigBytes = fromBase64Url(sigB64);
  } catch {
    return { valid: false, reason: "Invalid signature encoding" };
  }
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(bodyB64));
  if (!ok) {
    return { valid: false, reason: "Invalid signature" };
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(fromBase64Url(bodyB64)));
  } catch {
    return { valid: false, reason: "Invalid payload JSON" };
  }
  if (payload.exp && Date.now() > Number(payload.exp)) {
    return { valid: false, reason: "License token expired", payload };
  }
  return { valid: true, payload };
}

export async function verifySolanaSplPayment({ order, txHash, fetchFn = globalThis.fetch }) {
  const token = getToken(order.tokenId);
  const rpcUrl = token?.rpcUrl || "https://api.mainnet-beta.solana.com";

  const res = await fetchFn(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [txHash, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]
    })
  });

  if (!res.ok) {
    return { verified: false, reason: `Solana RPC HTTP ${res.status}` };
  }
  const data = await res.json();
  const tx = data?.result;
  if (!tx || !tx.meta) {
    return { verified: false, reason: "Solana transaction not found or not yet confirmed." };
  }
  if (tx.meta.err) {
    return { verified: false, reason: "Solana transaction failed on-chain." };
  }

  const preMap = new Map();
  for (const b of tx.meta.preTokenBalances || []) {
    if (b.mint === order.mint && b.owner === order.recipient) {
      preMap.set(b.accountIndex, BigInt(b.uiTokenAmount?.amount || "0"));
    }
  }

  let receivedAtomic = 0n;
  for (const b of tx.meta.postTokenBalances || []) {
    if (b.mint === order.mint && b.owner === order.recipient) {
      const post = BigInt(b.uiTokenAmount?.amount || "0");
      const pre = preMap.get(b.accountIndex) || 0n;
      if (post > pre) {
        receivedAtomic += post - pre;
      }
    }
  }

  const expectedAtomic = BigInt(order.amountAtomic);
  if (receivedAtomic !== expectedAtomic) {
    return {
      verified: false,
      reason: `Expected exact SPL amount ${expectedAtomic.toString()} atomic units (unique cent tag), observed ${receivedAtomic.toString()}.`
    };
  }

  return {
    verified: true,
    chain: "solana",
    txHash,
    receivedAtomic: receivedAtomic.toString()
  };
}

export async function verifyStellarPayment({ order, txHash, fetchFn = globalThis.fetch }) {
  const token = getToken(order.tokenId);
  const horizonUrl = (token?.horizonUrl || "https://horizon.stellar.org").replace(/\/+$/, "");

  const [txRes, payRes] = await Promise.all([
    fetchFn(`${horizonUrl}/transactions/${encodeURIComponent(txHash)}`, {
      headers: { accept: "application/json" }
    }),
    fetchFn(`${horizonUrl}/transactions/${encodeURIComponent(txHash)}/payments`, {
      headers: { accept: "application/json" }
    })
  ]);

  if (!txRes.ok) {
    return { verified: false, reason: `Stellar Horizon tx lookup HTTP ${txRes.status}` };
  }
  const tx = await txRes.json();
  if (!tx.successful) {
    return { verified: false, reason: "Stellar transaction was not successful." };
  }
  if (String(tx.memo || "").trim() !== String(order.memo || "").trim()) {
    return {
      verified: false,
      reason: `Stellar memo mismatch: expected "${order.memo}", got "${tx.memo || ""}".`
    };
  }

  if (!payRes.ok) {
    return { verified: false, reason: `Stellar Horizon payments lookup HTTP ${payRes.status}` };
  }
  const payData = await payRes.json();
  const records = payData?._embedded?.records || [];

  const expectedFloat = Number(order.amountDisplay);
  const minAllowed = token.isStablecoin
    ? expectedFloat
    : expectedFloat * (1 - (order.quote?.slippageTolerancePct || 2) / 100);

  let matchedAmount = 0;
  for (const op of records) {
    if (op.type !== "payment" && op.type !== "path_payment_strict_receive" && op.type !== "path_payment_strict_send") {
      continue;
    }
    if (op.to !== order.recipient) continue;
    if (token.type === "native") {
      if (op.asset_type !== "native") continue;
    } else {
      if (op.asset_code !== token.assetCode || op.asset_issuer !== token.issuer) continue;
    }
    matchedAmount += Number(op.amount || 0);
  }

  if (matchedAmount + 1e-7 < minAllowed) {
    return {
      verified: false,
      reason: `Insufficient Stellar payment to recipient: expected >= ${minAllowed.toFixed(4)} ${token.symbol}, got ${matchedAmount.toFixed(4)}.`
    };
  }

  return {
    verified: true,
    chain: "stellar",
    txHash,
    memo: tx.memo,
    receivedAmount: matchedAmount.toFixed(7)
  };
}

export async function verifyPaymentAndIssueLicense({
  order,
  txHash,
  env = {},
  fetchFn = globalThis.fetch
}) {
  if (!order || !order.orderId) {
    return { verified: false, reason: "Order details are required." };
  }
  if (!txHash || typeof txHash !== "string" || txHash.trim().length < 16) {
    return { verified: false, reason: "Valid transaction hash is required." };
  }
  const cleanHash = txHash.trim();
  const replayKey = `used_tx:${order.chain}:${cleanHash}`;

  if (env?.WATCH_KV) {
    const existing = await env.WATCH_KV.get(replayKey);
    if (existing) {
      return { verified: false, reason: "Transaction hash has already been redeemed (replay rejected)." };
    }
  }

  const checkResult =
    order.chain === "solana"
      ? await verifySolanaSplPayment({ order, txHash: cleanHash, fetchFn })
      : order.chain === "stellar"
      ? await verifyStellarPayment({ order, txHash: cleanHash, fetchFn })
      : { verified: false, reason: `Unsupported payment chain: ${order.chain}` };

  if (!checkResult.verified) {
    return checkResult;
  }

  if (env?.WATCH_KV) {
    await env.WATCH_KV.put(
      replayKey,
      JSON.stringify({ orderId: order.orderId, verifiedAt: new Date().toISOString() })
    );
  }

  const signingSecret = env?.SIGNING_SECRET || "dev-local-signing-secret-change-in-prod";
  const now = Date.now();
  const exp = now + BILLING_CYCLE_DAYS * 24 * 60 * 60 * 1000;
  const licensePayload = {
    sub: order.orderId,
    planId: order.planId,
    targets: order.targets,
    chain: order.chain,
    txHash: cleanHash,
    iat: now,
    exp
  };

  const licenseToken = await signLicenseToken(licensePayload, signingSecret);

  return {
    verified: true,
    orderId: order.orderId,
    planId: order.planId,
    expiresAt: new Date(exp).toISOString(),
    licenseToken,
    payment: checkResult
  };
}
