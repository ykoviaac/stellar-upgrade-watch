#!/usr/bin/env node
/**
 * Stellar Upgrade Watch — Production Frontend Verification & Static Bundle Check
 * Validates public/ HTML, CSS, JS syntax, required DOM hooks, and API routes.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");

const html = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(publicDir, "app.js"), "utf8");
const css = fs.readFileSync(path.join(publicDir, "styles.css"), "utf8");

// 1. Validate JS syntax of public/app.js
execFileSync("node", ["--check", path.join(publicDir, "app.js")], { stdio: "inherit" });

// 2. Verify required interactive DOM hooks exist in index.html
const requiredIds = [
  "judge-walkthrough",
  "btn-judge-walkthrough",
  "btn-judge-run-card",
  "judge-results",
  "upgrades",
  "upgrade-form",
  "upgrades-tbody",
  "scorecard",
  "checker"
];
const missingIds = requiredIds.filter((id) => !html.includes(`id="${id}"`));
if (missingIds.length > 0) {
  console.error("Missing required DOM IDs in public/index.html:", missingIds.join(", "));
  process.exit(1);
}

// 3. Verify API references in app.js
for (const route of ["/api/scorecard", "/api/upgrades", "/api/registry"]) {
  if (!appJs.includes(route)) {
    console.error(`Missing API route reference in public/app.js: ${route}`);
    process.exit(1);
  }
}

// 4. Verify zero accidental secret keys in public bundle
if (/S[A-Z2-7]{55}/.test(html + appJs + css)) {
  console.error("Possible Stellar secret key detected in public/ bundle!");
  process.exit(1);
}

console.log(
  `Production frontend verified cleanly: index.html (${Buffer.byteLength(html)}B), app.js (${Buffer.byteLength(appJs)}B), styles.css (${Buffer.byteLength(css)}B)`
);
