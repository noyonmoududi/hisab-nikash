// Run a command against the Neon `test` branch.
// Usage: node scripts/with-test-db.mjs <command> [...args]
// Loads .env when present (local); in CI the variables come from the workflow.
//
// Points DATABASE_URL and DIRECT_URL at TEST_DATABASE_URL for the child process.
// Refuses to run when TEST_DATABASE_URL is missing or targets the same Neon endpoint
// as the dev URLs, so tests can never touch `dev` or `main` by accident.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// Existing env vars win over .env (same as --env-file).
if (existsSync(".env")) process.loadEnvFile(".env");

function endpointOf(url) {
  try {
    // ep-name-123456[-pooler].region.aws.neon.tech → "ep-name-123456"
    return new URL(url).hostname.split(".")[0].replace(/-pooler$/, "");
  } catch {
    return null;
  }
}

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) fail("Usage: node scripts/with-test-db.mjs <command> [...args]");

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || testUrl.includes("USER:PASSWORD")) fail("TEST_DATABASE_URL is not set.");
const testEp = endpointOf(testUrl);
if (!testEp) fail("TEST_DATABASE_URL is not a valid URL.");
for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
  if (process.env[key] && endpointOf(process.env[key]) === testEp) {
    fail(`TEST_DATABASE_URL uses the same Neon endpoint as ${key}. Refusing to run.`);
  }
}

console.log(`→ test branch: ${cmd} ${args.join(" ")}`);
const result = spawnSync(cmd, args, {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, DATABASE_URL: testUrl, DIRECT_URL: testUrl, HN_TEST_DB: "1" },
});
process.exit(result.status ?? 1);
