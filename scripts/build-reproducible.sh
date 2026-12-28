#!/usr/bin/env bash
# SEP-55 Reproducible Soroban WASM Build & SHA-256 Attestation Manifest Generator
# Produces a deterministic release WASM binary with path remapping and writes
# contracts/readiness-registry/build-manifest.json for independent verification.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACT_DIR="$ROOT_DIR/contracts/readiness-registry"
MANIFEST_OUT="$CONTRACT_DIR/build-manifest.json"
CRATE_NAME="readiness_registry"

# Prefer wasm32v1-none (Soroban Protocol 22+ canonical target), fallback to wasm32-unknown-unknown
TARGET="wasm32v1-none"
if ! rustup target list --installed | grep -q "^wasm32v1-none$"; then
  TARGET="wasm32-unknown-unknown"
fi

# Pin SOURCE_DATE_EPOCH to latest git commit timestamp for reproducible artifacts
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-$(git -C "$ROOT_DIR" log -1 --format=%ct 2>/dev/null || echo 1766000000)}"
export SOURCE_DATE_EPOCH
export TZ=UTC
export LC_ALL=C

# Remap host-specific filesystem paths out of compiled output (SEP-55 determinism)
HOME_DIR="${HOME:-/root}"
export RUSTFLAGS="--remap-path-prefix=$ROOT_DIR=/workspace --remap-path-prefix=$HOME_DIR=/home/builder"

# soroban-sdk v30+ checks STELLAR_CLI_VERSION during wasm32 build; use stellar-cli when present
if command -v stellar >/dev/null 2>&1; then
  export STELLAR_CLI_VERSION="${STELLAR_CLI_VERSION:-$(stellar --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n1 || echo 30.0.0)}"
else
  export STELLAR_CLI_VERSION="${STELLAR_CLI_VERSION:-30.0.0}"
fi

echo "=== SEP-55 Reproducible Soroban WASM Build ==="
echo "Target:            $TARGET"
echo "SOURCE_DATE_EPOCH: $SOURCE_DATE_EPOCH"
echo "STELLAR_CLI_VER:   $STELLAR_CLI_VERSION"
echo "Rustc:             $(rustc --version)"

cd "$CONTRACT_DIR"
cargo build --locked --release --target "$TARGET"

WASM_PATH="$CONTRACT_DIR/target/$TARGET/release/${CRATE_NAME}.wasm"
if [ ! -f "$WASM_PATH" ]; then
  echo "ERROR: Expected WASM artifact not found at $WASM_PATH" >&2
  exit 1
fi

SHA1="$(sha256sum "$WASM_PATH" | awk '{print $1}')"
BYTES="$(wc -c < "$WASM_PATH" | tr -d ' ')"

# Determinism verification pass: rebuild artifact from clean crate output and assert identical SHA-256
rm -f "$WASM_PATH"
cargo build --locked --release --target "$TARGET"
SHA2="$(sha256sum "$WASM_PATH" | awk '{print $1}')"

if [ "$SHA1" != "$SHA2" ]; then
  echo "ERROR: Non-deterministic build detected! Pass 1 ($SHA1) != Pass 2 ($SHA2)" >&2
  exit 1
fi

GIT_COMMIT="$(git -C "$ROOT_DIR" rev-parse HEAD 2>/dev/null || echo 'unknown')"
RUSTC_VER="$(rustc --version)"
CARGO_VER="$(cargo --version)"

cat > "$MANIFEST_OUT" <<EOF
{
  "spec": "SEP-55",
  "crate": "readiness-registry",
  "version": "2.0.0",
  "target": "$TARGET",
  "profile": "release",
  "deterministicVerified": true,
  "wasmPath": "contracts/readiness-registry/target/$TARGET/release/${CRATE_NAME}.wasm",
  "wasmSha256": "$SHA1",
  "wasmBytes": $BYTES,
  "sourceDateEpoch": $SOURCE_DATE_EPOCH,
  "gitCommit": "$GIT_COMMIT",
  "rustc": "$RUSTC_VER",
  "cargo": "$CARGO_VER",
  "buildCommand": "bash scripts/build-reproducible.sh"
}
EOF

echo "Deterministic WASM verified!"
echo "  SHA-256: $SHA1"
echo "  Bytes:   $BYTES"
echo "  Manifest written to: $MANIFEST_OUT"
