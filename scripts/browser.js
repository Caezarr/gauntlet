/**
 * Gauntlet — Browser Test Runner
 *
 * Usage (from bash):
 *   node /path/to/gauntlet/scripts/browser.js \
 *     --url http://localhost:3000 \
 *     --browser chromium \
 *     --script /tmp/my-test.js \
 *     --screenshots /tmp/screenshots \
 *     --output /tmp/results.json
 *
 * The --script file must export an async function:
 *   module.exports = async function(page, context, helpers) { ... }
 *
 * helpers = { screenshot, bug, pass, error, checkStatus }
 *
 * Screenshots are only taken when helpers.screenshot() is explicitly called —
 * never automatically. Call it only when you've confirmed a bug.
 *
 * Results written to --output as JSON:
 *   { bugs: [...], passed: [...], screenshots: [...], errors: [...] }
 */

import { chromium, firefox, webkit } from "playwright";
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { createRequire } from "module";
import path from "path";

/** Keep in sync with `src/browser-results.ts` (unit-tested). */
function screenshotFilename(index, label) {
  const safe = String(label ?? "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/\.\.+/g, "")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return `${index}-${safe || "shot"}.png`;
}

function screenshotPath(screenshotsDir, index, label) {
  const dir = path.resolve(screenshotsDir);
  const name = screenshotFilename(index, label);
  const filepath = path.resolve(dir, name);
  const rel = path.relative(dir, filepath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return path.join(dir, `${index}-shot.png`);
  }
  return filepath;
}

/** Keep in sync with `src/browser-results.ts` (unit-tested). */
function runnerExitCode(results) {
  if (!results || !Array.isArray(results.errors) || results.errors.length > 0) return 1;
  return 0;
}

function summarizeResults(results) {
  const bugs = Array.isArray(results?.bugs) ? results.bugs.length : 0;
  const passed = Array.isArray(results?.passed) ? results.passed.length : 0;
  const errors = Array.isArray(results?.errors) ? results.errors.length : 0;
  if (!results || errors > 0) {
    return `${errors} runner error(s), ${bugs} bug(s) recorded — not a clean scan`;
  }
  if (bugs === 0) {
    return `0 bugs, ${passed} pass(es) — clean scan`;
  }
  return `${bugs} bug(s), ${passed} pass(es), 0 errors`;
}

const args = process.argv.slice(2);

/**
 * Read `--flag value` or `--flag=value` from argv.
 * Missing flag → null (caller applies a default).
 * Flag present without a value (end of argv, empty `--flag=`, or next token is
 * another `--flag`) → exit so the next token is not silently treated as the
 * value, and so `--browser=firefox` is not ignored in favour of Chromium.
 */
const get = (flag) => {
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === flag) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) {
        console.error(`ERROR: ${flag} requires a value`);
        process.exit(1);
      }
      return value;
    }
    if (token.startsWith(flag + "=")) {
      const value = token.slice(flag.length + 1);
      if (value === "") {
        console.error(`ERROR: ${flag} requires a value`);
        process.exit(1);
      }
      return value;
    }
  }
  return null;
};

const url = get("--url") || "http://localhost:3000";
const browserName = get("--browser") || "chromium";
const scriptPath = get("--script");
const screenshotsDir = get("--screenshots") || "/tmp/gauntlet-screenshots";
const outputPath = get("--output") || "/tmp/gauntlet-results.json";

if (!scriptPath) {
  console.error("ERROR: --script is required");
  process.exit(1);
}

const browserMap = { chromium, firefox, webkit };
if (!Object.hasOwn(browserMap, browserName)) {
  console.error(
    `ERROR: unknown browser "${browserName}". Choose from: ${Object.keys(browserMap).join(", ")}`,
  );
  process.exit(1);
}
const browserFactory = browserMap[browserName];

const results = { bugs: [], passed: [], screenshots: [], errors: [] };
let screenshotIndex = 0;

if (!existsSync(screenshotsDir)) mkdirSync(screenshotsDir, { recursive: true });

function writeResults() {
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(results, null, 2));
}

async function run() {
  let browser;
  try {
    browser = await browserFactory.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    // Capture console errors automatically
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        results.bugs.push({
          severity: "major",
          title: `Console error: ${msg.text().slice(0, 100)}`,
          description: msg.text(),
          steps_to_reproduce: `Open browser console on ${page.url()}`,
          expected: "No console errors",
          actual: msg.text(),
        });
      }
    });

    // Capture uncaught JS exceptions
    page.on("pageerror", (err) => {
      results.bugs.push({
        severity: "critical",
        title: `Uncaught JS exception: ${err.message.slice(0, 80)}`,
        description: err.message,
        steps_to_reproduce: `Navigate to ${page.url()}`,
        expected: "No JS exceptions",
        actual: `${err.message}\n${err.stack || ""}`,
      });
    });

    const helpers = {
      /**
       * Take a screenshot — call only when you've confirmed a bug.
       * Never take screenshots just to document normal state.
       */
      screenshot: async (label) => {
        const filepath = screenshotPath(screenshotsDir, screenshotIndex++, label);
        await page.screenshot({ path: filepath, fullPage: true });
        results.screenshots.push({ label, path: filepath });
        return filepath;
      },

      /**
       * Report a confirmed bug with full evidence.
       * @param {string} severity - "critical" | "major" | "minor"
       * @param {string} title - Short description
       * @param {string} description - Full evidence: console logs, response body, stack trace
       * @param {string} steps - Numbered reproduction steps
       * @param {string} expected - Expected behavior
       * @param {string} actual - Actual behavior with exact values
       */
      bug: (severity, title, description, steps, expected, actual) => {
        results.bugs.push({
          severity,
          title,
          description,
          steps_to_reproduce: steps || "",
          expected: expected || "",
          actual: actual || description,
          url: page.url(),
        });
      },

      /** Log a passing check */
      pass: (label) => {
        results.passed.push(label);
      },

      /** Log a test infrastructure error (not a bug in the app) */
      error: (msg) => {
        results.errors.push(msg);
      },

      /** Check HTTP status of a URL */
      checkStatus: async (targetUrl, expectedStatus = 200) => {
        const response = await page.request.get(targetUrl).catch(() => null);
        const status = response?.status() ?? 0;
        if (status !== expectedStatus) {
          const body = await response?.text().catch(() => "") ?? "";
          results.bugs.push({
            severity: status >= 500 ? "critical" : "major",
            title: `${targetUrl} returned ${status}, expected ${expectedStatus}`,
            description: `HTTP ${status} on GET ${targetUrl}\nBody: ${body.slice(0, 500)}`,
            steps_to_reproduce: `GET ${targetUrl}`,
            expected: `HTTP ${expectedStatus}`,
            actual: `HTTP ${status}: ${body.slice(0, 200)}`,
          });
        } else {
          results.passed.push(`${targetUrl} → ${status} ✓`);
        }
        return status;
      },
    };

    // Navigate to base URL
    let loaded = true;
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    } catch (e) {
      results.errors.push(`Failed to load ${url}: ${e.message}`);
      loaded = false;
    }

    if (loaded) {
      // Load and run the test script
      const require = createRequire(import.meta.url);
      try {
        const testFn = require(path.resolve(scriptPath));
        const fn = typeof testFn === "function" ? testFn : testFn.default;
        await fn(page, context, helpers);
      } catch (e) {
        results.errors.push(`Test script error: ${e.message}\n${e.stack}`);
      }
    }
  } finally {
    if (browser) await browser.close();
  }

  writeResults();
  const summary = summarizeResults(results);
  console.log(summary);
  console.log(JSON.stringify(results, null, 2));
  const code = runnerExitCode(results);
  if (code !== 0) process.exit(code);
}

run().catch((e) => {
  results.errors.push(`Runner crashed: ${e.message}`);
  writeResults();
  console.error(summarizeResults(results));
  process.exit(1);
});
