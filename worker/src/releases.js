/**
 * Stellar Upgrade Watch — Release & Governance Watcher
 * Tracks stellar/stellar-core and stellar/stellar-rpc releases + protocol vote dates.
 */

export const SEED_GOVERNANCE_SCHEDULE = [
  {
    protocolVersion: 30,
    codename: "Protocol 30",
    status: "ACTIVE_ON_TESTNET",
    coreRelease: "v30.0.0",
    rpcRelease: "v30.0.1",
    testnetUpgradeDate: "2026-10-21",
    mainnetVoteDate: "2026-12-30T17:00:00Z",
    notes: "Verify stellar-core >= v30.0.0, stellar-rpc >= v30.0.1, and 7-day RPC event retention before validator vote."
  },
  {
    protocolVersion: 31,
    codename: "Protocol 31 (Upcoming)",
    status: "DRAFT_CAP_REVIEW",
    coreRelease: "TBD",
    rpcRelease: "TBD",
    testnetUpgradeDate: "2027-Q1 (est.)",
    mainnetVoteDate: "TBD",
    notes: "Track CAP discussions on stellar/stellar-protocol and monitor testnet reset announcements."
  }
];

export const SEED_RELEASES = {
  core: [
    {
      repo: "stellar/stellar-core",
      tag: "v30.0.0",
      name: "v30.0.0",
      protocolVersion: 30,
      publishedAt: "2026-10-16T21:09:15Z",
      url: "https://github.com/stellar/stellar-core/releases/tag/v30.0.0"
    },
    {
      repo: "stellar/stellar-core",
      tag: "v29.0.0",
      name: "v29.0.0",
      protocolVersion: 29,
      publishedAt: "2026-10-05T19:19:08Z",
      url: "https://github.com/stellar/stellar-core/releases/tag/v29.0.0"
    }
  ],
  rpc: [
    {
      repo: "stellar/stellar-rpc",
      tag: "v30.0.1",
      name: "v30.0.1",
      protocolVersion: 30,
      publishedAt: "2026-11-12T17:06:18Z",
      url: "https://github.com/stellar/stellar-rpc/releases/tag/v30.0.1"
    },
    {
      repo: "stellar/stellar-rpc",
      tag: "v30.0.0",
      name: "v30.0.0",
      protocolVersion: 30,
      publishedAt: "2026-10-21T06:07:32Z",
      url: "https://github.com/stellar/stellar-rpc/releases/tag/v30.0.0"
    }
  ]
};

export function extractProtocolVersion(tagOrTitle = "") {
  const m = String(tagOrTitle).match(/v?(\d{2})\.\d+/i) || String(tagOrTitle).match(/protocol\s+(\d{2})/i);
  return m ? Number(m[1]) : null;
}

async function fetchRepoReleases(repo, fetchFn) {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "stellar-upgrade-watch/1.0"
    }
  });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} for ${repo}`);
  }
  const items = await res.json();
  if (!Array.isArray(items)) {
    throw new Error(`Unexpected GitHub response for ${repo}`);
  }
  return items
    .filter((r) => !r.draft)
    .slice(0, 4)
    .map((r) => ({
      repo,
      tag: r.tag_name,
      name: r.name || r.tag_name,
      prerelease: Boolean(r.prerelease),
      protocolVersion: extractProtocolVersion(r.tag_name || r.name),
      publishedAt: r.published_at,
      url: r.html_url
    }));
}

export async function getReleaseWatcherSnapshot({ fetchFn = globalThis.fetch } = {}) {
  let source = "github-live";
  let core = SEED_RELEASES.core;
  let rpc = SEED_RELEASES.rpc;

  try {
    const [liveCore, liveRpc] = await Promise.all([
      fetchRepoReleases("stellar/stellar-core", fetchFn),
      fetchRepoReleases("stellar/stellar-rpc", fetchFn)
    ]);
    if (liveCore.length > 0) core = liveCore;
    if (liveRpc.length > 0) rpc = liveRpc;
  } catch {
    source = "seed-fallback";
  }

  const latestProtocol = Math.max(
    30,
    ...core.map((r) => r.protocolVersion || 0),
    ...rpc.map((r) => r.protocolVersion || 0)
  );

  return {
    source,
    fetchedAt: new Date().toISOString(),
    latestProtocol,
    core,
    rpc,
    governance: SEED_GOVERNANCE_SCHEDULE
  };
}
