#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/3] Syntax Check ==="
npm run lint:syntax

echo ""
echo "=== [2/3] Unit & Readiness Test Suite ==="
npm test

echo ""
echo "=== [3/3] Live Stellar Testnet & Mainnet On-Chain Verification ==="
node scripts/verify-onchain.mjs --out run.json

echo ""
echo "=== ALL CHECKS PASSED — Artifact saved to $ROOT_DIR/run.json ==="
