/**
 * Stellar Upgrade Watch — Netlify Functions v2 adapter
 *
 * Serves /api/* on Netlify by delegating to the existing Cloudflare Worker
 * handler (worker/src/index.js). The Worker code is unchanged; this file only
 * adapts the request URL, env vars, and a KV-like store.
 *
 * Storage note: WATCH_KV here is an in-memory Map. It lives only for the
 * lifetime of a warm function instance and is not shared across instances,
 * so order lookup by orderId and replay protection are best-effort on Netlify.
 */

import worker from "../../worker/src/index.js";

const FN_PREFIX = "/.netlify/functions/api";

// ---- In-memory KV adapter (Cloudflare KV-compatible subset) -----------------
const store = new Map(); // key -> { value: string, expiration: number|null (epoch s), metadata }

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function live(key) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (entry.expiration !== null && entry.expiration <= nowSec()) {
    store.delete(key);
    return undefined;
  }
  return entry;
}

export function createMemoryKV() {
  return {
    async get(key, options) {
      const type = typeof options === "string" ? options : options?.type || "text";
      const entry = live(key);
      if (!entry) return null;
      const value = entry.value;
      if (type === "json") {
        try {
          return JSON.parse(value);
        } catch {
          return null;
        }
      }
      if (type === "arrayBuffer") return new TextEncoder().encode(value).buffer;
      if (type === "stream") return new Blob([value]).stream();
      return value;
    },
    async getWithMetadata(key, options) {
      const value = await this.get(key, options);
      const entry = live(key);
      return { value, metadata: entry ? entry.metadata ?? null : null };
    },
    async put(key, value, options = {}) {
      let str;
      if (typeof value === "string") str = value;
      else if (value instanceof ArrayBuffer) str = new TextDecoder().decode(value);
      else if (ArrayBuffer.isView(value)) str = new TextDecoder().decode(value);
      else if (value instanceof ReadableStream) str = await new Response(value).text();
      else str = String(value);

      let expiration = null;
      if (options.expiration) expiration = Number(options.expiration);
      else if (options.expirationTtl) expiration = nowSec() + Number(options.expirationTtl);
      store.set(key, { value: str, expiration, metadata: options.metadata });
    },
    async delete(key) {
      store.delete(key);
    },
    async list(options = {}) {
      const prefix = options.prefix || "";
      const limit = Math.min(Number(options.limit) || 1000, 1000);
      const startAfter = options.cursor ? Number(options.cursor) : 0;
      const names = [];
      for (const key of [...store.keys()].sort()) {
        if (!live(key)) continue;
        if (key.startsWith(prefix)) names.push(key);
      }
      const slice = names.slice(startAfter, startAfter + limit);
      const next = startAfter + slice.length;
      const complete = next >= names.length;
      return {
        keys: slice.map((name) => {
          const e = store.get(name);
          const k = { name };
          if (e?.expiration !== null && e?.expiration !== undefined) k.expiration = e.expiration;
          if (e?.metadata !== undefined) k.metadata = e.metadata;
          return k;
        }),
        list_complete: complete,
        cursor: complete ? undefined : String(next),
        cacheStatus: null
      };
    }
  };
}

const WATCH_KV = createMemoryKV();

// ---- Env mapping ------------------------------------------------------------
const PLACEHOLDERS = {
  SOLANA_PUBLIC_ADDRESS: "<SOLANA_PUBLIC_ADDRESS>",
  STELLAR_PUBLIC_ADDRESS: "<STELLAR_PUBLIC_ADDRESS>"
};

const DEFAULTS = {
  TARGET_PROTOCOL_VERSION: "30",
  ALLOWED_ORIGIN: "*",
  DEFAULT_CANARY_TARGETS: "https://soroban-testnet.stellar.org,https://horizon-testnet.stellar.org"
};

const PASSTHROUGH = [
  "SIGNING_SECRET",
  "ALERT_WEBHOOK_SECRET",
  "ALERT_CHANNEL",
  "ALERT_TARGET_URL",
  "TELEGRAM_CHAT_ID",
  "ALLOW_TEST_X402_PROOF"
];

function clean(v) {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

export function buildEnv(source = process.env) {
  const env = { WATCH_KV };
  for (const [k, fallback] of Object.entries(PLACEHOLDERS)) {
    // Only accept a real configured value; never fall back to anything but the placeholder.
    const v = clean(source[k]);
    env[k] = v && !/^<.*>$/.test(v) ? v : fallback;
  }
  for (const [k, fallback] of Object.entries(DEFAULTS)) {
    env[k] = clean(source[k]) || fallback;
  }
  for (const k of PASSTHROUGH) {
    const v = clean(source[k]);
    if (v) env[k] = v;
  }
  return env;
}

// ---- URL normalization ------------------------------------------------------
export function toWorkerUrl(rawUrl) {
  const url = new URL(rawUrl);
  const p = url.pathname;
  if (p === FN_PREFIX || p.startsWith(FN_PREFIX + "/")) {
    const rest = p.slice(FN_PREFIX.length); // "" or "/plans" ...
    url.pathname = "/api" + rest;
  } else if (!(p === "/api" || p.startsWith("/api/"))) {
    url.pathname = "/api" + (p.startsWith("/") ? p : "/" + p);
  }
  return url;
}

// ---- Handler (Netlify Functions v2) -----------------------------------------
export default async (request, context) => {
  const target = toWorkerUrl(request.url);
  const init = { method: request.method, headers: request.headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }
  const forwarded = new Request(target.toString(), init);
  const env = buildEnv(process.env);
  const ctx = {
    waitUntil: (p) => {
      Promise.resolve(p).catch(() => {});
    }
  };
  return worker.fetch(forwarded, env, ctx);
};

export const config = {
  path: ["/.netlify/functions/api", "/.netlify/functions/api/*"]
};
