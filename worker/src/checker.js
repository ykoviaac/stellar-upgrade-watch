/**
 * Stellar Upgrade Watch — Health & Protocol-Upgrade Readiness Engine
 * Pure, dependency-free ES module compatible with Cloudflare Workers and Node 22+.
 */

export const SEVEN_DAY_LEDGERS = 120960; // 7 days * 86400s / 5s per ledger
export const DEFAULT_TARGET_PROTOCOL = 30;
export const CONTRACT_ID_REGEX = /^C[A-Z2-7]{55}$/;

export function normalizeEndpointUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error("Endpoint URL is required.");
  }
  const trimmed = rawUrl.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid endpoint URL: ${trimmed}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Endpoint URL must use http:// or https://");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function parseContractIds(input) {
  if (!input) return [];
  const rawList = Array.isArray(input)
    ? input
    : String(input).split(/[\s,;]+/);
  return rawList
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function validateContractId(id) {
  return CONTRACT_ID_REGEX.test(id);
}

export function evaluateRetentionWindow({ latestLedger, oldestLedger, ledgerRetentionWindow }) {
  const latest = Number(latestLedger);
  const oldest = Number(oldestLedger);
  const declared = Number(ledgerRetentionWindow);

  if (!Number.isFinite(latest) || !Number.isFinite(oldest) || latest <= 0 || oldest <= 0 || oldest > latest) {
    return {
      status: "GAP_DETECTED",
      observedLedgers: 0,
      declaredWindow: Number.isFinite(declared) ? declared : null,
      targetLedgers: SEVEN_DAY_LEDGERS,
      coveragePct: 0,
      estimatedDays: 0,
      detail: "Unable to verify 7-day RPC event retention (oldestLedger or latestLedger missing/invalid)."
    };
  }

  const observedLedgers = latest - oldest + 1;
  const coveragePct = Math.min(100, Number(((observedLedgers / SEVEN_DAY_LEDGERS) * 100).toFixed(2)));
  const estimatedDays = Number(((observedLedgers * 5) / 86400).toFixed(2));

  let status = "HEALTHY";
  let detail = `Retains ${observedLedgers.toLocaleString()} ledgers (~${estimatedDays} days, ${coveragePct}% of 7-day 120,960-ledger target).`;

  if (coveragePct < 50) {
    status = "GAP_DETECTED";
    detail = `7-day retention gap detected: only ${observedLedgers.toLocaleString()} ledgers (~${estimatedDays} days, ${coveragePct}% of target). Indexers resuming after downtime risk missing Soroban events.`;
  } else if (coveragePct < 95) {
    status = "PARTIAL_RETENTION";
    detail = `Partial 7-day retention: ${observedLedgers.toLocaleString()} ledgers (~${estimatedDays} days, ${coveragePct}% of 120,960-ledger target).`;
  }

  return {
    status,
    observedLedgers,
    declaredWindow: Number.isFinite(declared) ? declared : null,
    targetLedgers: SEVEN_DAY_LEDGERS,
    coveragePct,
    estimatedDays,
    detail
  };
}

export function evaluateXdrReadiness({ endpointType, protocolVersion, targetProtocolVersion, hasHeaderXdr, hasMetadataXdr }) {
  const checks = [
    {
      id: "xdr-protocol-alignment",
      label: "Protocol XDR Schema Alignment",
      status: protocolVersion != null && protocolVersion >= targetProtocolVersion ? "PASS" : "WARN",
      detail:
        protocolVersion != null && protocolVersion >= targetProtocolVersion
          ? `Endpoint serves Protocol ${protocolVersion} XDR structures (meets target P${targetProtocolVersion}).`
          : `Endpoint is on Protocol ${protocolVersion ?? "unknown"} vs target P${targetProtocolVersion}; upgrade stellar-core / SDK XDR bindings before vote.`
    },
    {
      id: "xdr-scval-map-keys",
      label: "ScVal Map Key Collision Guard",
      status: "INFO",
      detail: "Verify downstream indexers do not coerce mixed ScVal map keys (u32/i32/symbol/bytes) via JS object keys."
    },
    {
      id: "xdr-muxed-sep41",
      label: "Muxed ScAddress (SEP-41 / CAP-67)",
      status: protocolVersion != null && protocolVersion >= 23 ? "PASS" : "WARN",
      detail: "Protocol 23+ supports muxed ScAddress in Soroban token transfers; ensure parsers handle scvAddress muxed variants."
    },
    {
      id: "xdr-preconditions-cap21",
      label: "CAP-21 / CAP-40 Preconditions & Signed Payloads",
      status: "PASS",
      detail: "Ensure transaction envelope decoders preserve minSeqAge, minSeqLedgerGap, and ed25519SignedPayload signers."
    }
  ];

  if (endpointType === "rpc") {
    checks.unshift({
      id: "xdr-rpc-ledger-meta",
      label: "RPC Ledger Header & Metadata XDR Availability",
      status: hasHeaderXdr || hasMetadataXdr ? "PASS" : "WARN",
      detail:
        hasHeaderXdr || hasMetadataXdr
          ? "getLatestLedger exposes raw XDR payloads for deterministic indexer verification."
          : "getLatestLedger did not include headerXdr/metadataXdr; confirm RPC version >= v22."
    });
  }

  return checks;
}

async function jsonRpcCall(url, method, params, fetchFn, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        ...(params !== undefined ? { params } : {})
      }),
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, status: res.status, error: "Non-JSON RPC response" };
    }
    if (!res.ok || json?.error) {
      return {
        ok: false,
        status: res.status,
        error: json?.error?.message || `HTTP ${res.status}`,
        raw: json
      };
    }
    return { ok: true, status: res.status, result: json?.result ?? null };
  } catch (err) {
    return { ok: false, status: 0, error: err?.name === "AbortError" ? "Request timed out" : String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function httpGetJson(url, fetchFn, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, status: res.status, error: "Non-JSON response" };
    }
    return { ok: res.ok, status: res.status, data: json };
  } catch (err) {
    return { ok: false, status: 0, error: err?.name === "AbortError" ? "Request timed out" : String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

export function computeReadinessScore(checks) {
  let score = 100;
  let hasCritical = false;
  let hasWarn = false;

  for (const c of checks) {
    if (c.status === "CRITICAL" || c.status === "FAIL") {
      score -= 30;
      hasCritical = true;
    } else if (c.status === "WARN") {
      score -= 12;
      hasWarn = true;
    }
  }
  score = Math.max(0, Math.min(100, score));
  const severity = hasCritical || score < 60 ? "CRITICAL" : hasWarn || score < 85 ? "WARN" : "READY";
  return { score, severity };
}

/**
 * Run a full protocol-upgrade readiness check against a Stellar RPC, Horizon, or Soroban indexer URL.
 */
export async function checkEndpoint({
  url,
  contracts = [],
  targetProtocolVersion = DEFAULT_TARGET_PROTOCOL,
  referenceLedger = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 10000
}) {
  const normalizedUrl = normalizeEndpointUrl(url);
  const contractIds = parseContractIds(contracts);
  const startedAt = Date.now();
  const checks = [];

  // Probe 1: Try JSON-RPC getHealth first to detect Stellar RPC
  const rpcHealth = await jsonRpcCall(normalizedUrl, "getHealth", undefined, fetchFn, timeoutMs);

  let endpointType = "unknown";
  let protocol = {
    current: null,
    coreSupported: null,
    target: Number(targetProtocolVersion),
    aligned: false
  };
  let lag = {
    ledgers: null,
    status: "UNKNOWN",
    latestLedger: null,
    referenceLedger: referenceLedger != null ? Number(referenceLedger) : null
  };
  let retention = null;
  let versions = {};
  let networkPassphrase = null;
  let hasHeaderXdr = false;
  let hasMetadataXdr = false;
  const contractResults = [];

  if (rpcHealth.ok && rpcHealth.result && typeof rpcHealth.result === "object" && ("latestLedger" in rpcHealth.result || "status" in rpcHealth.result)) {
    endpointType = "rpc";
    const [latestRes, verRes] = await Promise.all([
      jsonRpcCall(normalizedUrl, "getLatestLedger", undefined, fetchFn, timeoutMs),
      jsonRpcCall(normalizedUrl, "getVersionInfo", undefined, fetchFn, timeoutMs)
    ]);

    const healthData = rpcHealth.result;
    const latestData = latestRes.ok ? latestRes.result : null;
    const verData = verRes.ok ? verRes.result : null;

    const healthOk = String(healthData.status || "").toLowerCase() === "healthy";
    checks.push({
      id: "rpc-health",
      label: "RPC Node Health",
      status: healthOk ? "PASS" : "CRITICAL",
      detail: healthOk
        ? `RPC reports healthy at ledger ${healthData.latestLedger}.`
        : `RPC reports non-healthy status: ${healthData.status ?? "unknown"}.`
    });

    const protoVer = Number(latestData?.protocolVersion ?? verData?.protocolVersion ?? NaN);
    protocol.current = Number.isFinite(protoVer) ? protoVer : null;
    protocol.coreSupported = protocol.current;
    protocol.aligned = protocol.current != null && protocol.current >= protocol.target;

    checks.push({
      id: "protocol-version",
      label: `Protocol Upgrade Readiness (Target P${protocol.target})`,
      status:
        protocol.current == null
          ? "WARN"
          : protocol.current >= protocol.target
          ? "PASS"
          : protocol.current === protocol.target - 1
          ? "WARN"
          : "CRITICAL",
      detail:
        protocol.current == null
          ? "Could not determine RPC protocolVersion."
          : protocol.aligned
          ? `Running Protocol ${protocol.current} (meets/exceeds target P${protocol.target}).`
          : `Running Protocol ${protocol.current}, behind target P${protocol.target} by ${protocol.target - protocol.current} version(s).`
    });

    // 7-day RPC event retention check
    retention = evaluateRetentionWindow({
      latestLedger: healthData.latestLedger ?? latestData?.sequence,
      oldestLedger: healthData.oldestLedger,
      ledgerRetentionWindow: healthData.ledgerRetentionWindow
    });

    checks.push({
      id: "rpc-event-retention",
      label: "7-Day RPC Event Retention Window",
      status:
        retention.status === "HEALTHY"
          ? "PASS"
          : retention.status === "PARTIAL_RETENTION"
          ? "WARN"
          : "CRITICAL",
      detail: retention.detail
    });

    // Ledger freshness / lag check
    const latestLedger = Number(healthData.latestLedger ?? latestData?.sequence ?? NaN);
    const closeTimeSec = Number(healthData.latestLedgerCloseTime ?? latestData?.closeTime ?? NaN);
    lag.latestLedger = Number.isFinite(latestLedger) ? latestLedger : null;

    if (lag.referenceLedger != null && lag.latestLedger != null) {
      lag.ledgers = Math.max(0, lag.referenceLedger - lag.latestLedger);
      lag.status = lag.ledgers <= 5 ? "PASS" : lag.ledgers <= 30 ? "WARN" : "CRITICAL";
      checks.push({
        id: "ledger-lag",
        label: "Ledger Lag vs Reference Network",
        status: lag.status,
        detail: `Endpoint is ${lag.ledgers} ledger(s) behind reference ledger ${lag.referenceLedger}.`
      });
    } else if (Number.isFinite(closeTimeSec) && closeTimeSec > 0) {
      const ageSec = Math.max(0, Math.round(Date.now() / 1000 - closeTimeSec));
      lag.ledgers = Math.floor(ageSec / 5);
      lag.status = ageSec <= 30 ? "PASS" : ageSec <= 120 ? "WARN" : "CRITICAL";
      checks.push({
        id: "ledger-freshness",
        label: "Latest Ledger Freshness",
        status: lag.status,
        detail: `Latest ledger ${lag.latestLedger} closed ${ageSec}s ago (~${lag.ledgers} ledger lag).`
      });
    }

    versions = {
      rpc: verData?.version ?? null,
      captiveCore: verData?.captiveCoreVersion ?? null,
      commitHash: verData?.commitHash ?? null
    };
    hasHeaderXdr = Boolean(latestData?.headerXdr);
    hasMetadataXdr = Boolean(latestData?.metadataXdr);

    // Optional contract ID validation & Soroban event probe
    for (const cid of contractIds) {
      const valid = validateContractId(cid);
      if (!valid) {
        contractResults.push({ contractId: cid, validFormat: false, status: "WARN", detail: "Invalid Soroban Contract StrKey (expected 56-char C... address)." });
        continue;
      }
      const startLedger = lag.latestLedger != null ? Math.max(1, lag.latestLedger - 50) : undefined;
      const evRes = await jsonRpcCall(
        normalizedUrl,
        "getEvents",
        {
          startLedger,
          filters: [{ type: "contract", contractIds: [cid] }],
          pagination: { limit: 1 }
        },
        fetchFn,
        timeoutMs
      );
      contractResults.push({
        contractId: cid,
        validFormat: true,
        status: evRes.ok ? "PASS" : "WARN",
        recentEventsFound: evRes.ok ? (evRes.result?.events?.length ?? 0) : 0,
        detail: evRes.ok
          ? `getEvents probe succeeded (${evRes.result?.events?.length ?? 0} event(s) in last 50 ledgers).`
          : `getEvents probe returned: ${evRes.error}`
      });
    }
    if (contractResults.length > 0) {
      const bad = contractResults.filter((c) => c.status !== "PASS").length;
      checks.push({
        id: "contract-probes",
        label: "Soroban Contract Probes",
        status: bad === 0 ? "PASS" : "WARN",
        detail: `${contractResults.length - bad}/${contractResults.length} contract ID(s) passed StrKey & RPC event probe.`
      });
    }
  } else {
    // Probe 2: Try Horizon / Indexer HTTP GET root
    const rootRes = await httpGetJson(normalizedUrl, fetchFn, timeoutMs);
    if (rootRes.ok && rootRes.data && ("horizon_version" in rootRes.data || "current_protocol_version" in rootRes.data)) {
      endpointType = "horizon";
      const d = rootRes.data;
      networkPassphrase = d.network_passphrase ?? null;
      versions = {
        horizon: d.horizon_version ?? null,
        core: d.core_version ?? null
      };

      const curProto = Number(d.current_protocol_version ?? NaN);
      const supProto = Number(d.core_supported_protocol_version ?? NaN);
      protocol.current = Number.isFinite(curProto) ? curProto : null;
      protocol.coreSupported = Number.isFinite(supProto) ? supProto : null;
      protocol.aligned =
        protocol.current != null &&
        protocol.current >= protocol.target &&
        (protocol.coreSupported == null || protocol.coreSupported >= protocol.target);

      checks.push({
        id: "protocol-version",
        label: `Protocol Upgrade Readiness (Target P${protocol.target})`,
        status:
          protocol.current == null
            ? "WARN"
            : protocol.aligned
            ? "PASS"
            : protocol.coreSupported != null && protocol.coreSupported >= protocol.target
            ? "WARN"
            : "CRITICAL",
        detail: `Horizon current_protocol_version=${protocol.current}, core_supported_protocol_version=${protocol.coreSupported} (target P${protocol.target}).`
      });

      const histLatest = Number(d.history_latest_ledger ?? NaN);
      const coreLatest = Number(d.core_latest_ledger ?? NaN);
      const elder = Number(d.history_elder_ledger ?? NaN);
      lag.latestLedger = Number.isFinite(histLatest) ? histLatest : null;
      lag.referenceLedger = Number.isFinite(coreLatest) ? coreLatest : lag.referenceLedger;

      if (Number.isFinite(histLatest) && Number.isFinite(coreLatest)) {
        lag.ledgers = Math.max(0, coreLatest - histLatest);
        lag.status = lag.ledgers <= 5 ? "PASS" : lag.ledgers <= 30 ? "WARN" : "CRITICAL";
        checks.push({
          id: "horizon-ingestion-lag",
          label: "Horizon Ingestion Lag (Core vs History)",
          status: lag.status,
          detail: `history_latest_ledger=${histLatest}, core_latest_ledger=${coreLatest} (lag: ${lag.ledgers} ledger(s)).`
        });
      }

      retention = evaluateRetentionWindow({
        latestLedger: histLatest,
        oldestLedger: elder,
        ledgerRetentionWindow: Number.isFinite(histLatest) && Number.isFinite(elder) ? histLatest - elder + 1 : null
      });
      checks.push({
        id: "horizon-history-window",
        label: "Horizon Historical Ledger Coverage",
        status: retention.status === "HEALTHY" ? "PASS" : retention.status === "PARTIAL_RETENTION" ? "WARN" : "CRITICAL",
        detail: `history_elder_ledger=${elder} through ${histLatest} (${retention.observedLedgers.toLocaleString()} ledgers retained).`
      });
    } else if (rootRes.ok && rootRes.data) {
      endpointType = "indexer";
      checks.push({
        id: "indexer-reachability",
        label: "Custom Soroban Indexer Reachability",
        status: "PASS",
        detail: `HTTP ${rootRes.status} JSON response received from custom indexer endpoint.`
      });
      const proto = Number(rootRes.data.protocolVersion ?? rootRes.data.protocol_version ?? NaN);
      if (Number.isFinite(proto)) {
        protocol.current = proto;
        protocol.aligned = proto >= protocol.target;
      }
      checks.push({
        id: "indexer-protocol",
        label: `Indexer Protocol Metadata (Target P${protocol.target})`,
        status: protocol.aligned ? "PASS" : "WARN",
        detail:
          protocol.current != null
            ? `Indexer reports protocol ${protocol.current} (target P${protocol.target}).`
            : "Custom indexer root did not expose protocolVersion; attach an upstream RPC URL for full upgrade verification."
      });
    } else {
      endpointType = "unreachable";
      checks.push({
        id: "endpoint-reachability",
        label: "Endpoint Reachability",
        status: "CRITICAL",
        detail: `Endpoint failed both Stellar JSON-RPC (${rpcHealth.error}) and Horizon HTTP GET (${rootRes.error || "HTTP " + rootRes.status}).`
      });
    }
  }

  const xdrReadiness = evaluateXdrReadiness({
    endpointType,
    protocolVersion: protocol.current,
    targetProtocolVersion: protocol.target,
    hasHeaderXdr,
    hasMetadataXdr
  });

  const { score, severity } = computeReadinessScore(checks);

  return {
    url: normalizedUrl,
    endpointType,
    severity,
    score,
    latencyMs: Date.now() - startedAt,
    checkedAt: new Date().toISOString(),
    networkPassphrase,
    versions,
    protocol,
    lag,
    retention,
    contracts: contractResults,
    checks,
    xdrReadiness
  };
}
