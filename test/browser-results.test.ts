import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "node:url";
import { runnerExitCode, screenshotFilename, screenshotPath, summarizeResults } from "../src/browser-results.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runnerSrc = fs.readFileSync(path.join(ROOT, "scripts", "browser.js"), "utf8");

describe("screenshot path handling", () => {
  it("keeps labels with spaces as one filename segment", () => {
    assert.equal(screenshotFilename(0, "broken layout"), "0-broken-layout.png");
  });

  it("does not let .. or slashes escape the screenshots directory", () => {
    const dir = "/tmp/gauntlet-screenshots";
    const escaped = screenshotPath(dir, 0, "../../etc/passwd");
    assert.equal(path.dirname(escaped), dir);
    assert.doesNotMatch(escaped, /\/etc\//);
    assert.equal(screenshotPath(dir, 1, "foo/../../../etc/passwd"), path.join(dir, "1-foo-etc-passwd.png"));
    assert.equal(screenshotPath(dir, 2, "a/b/c"), path.join(dir, "2-a-b-c.png"));
  });

  it("falls back to a safe name when the label is empty", () => {
    assert.equal(screenshotFilename(3, ""), "3-shot.png");
    assert.equal(screenshotFilename(4, "   "), "4-shot.png");
  });

  it("scripts/browser.js uses the sanitizer instead of joining the raw label", () => {
    assert.match(runnerSrc, /function screenshotFilename/);
    assert.match(runnerSrc, /path\.relative\(dir, filepath\)/);
    assert.doesNotMatch(runnerSrc, /label\.replace\(\/\\s\+\/g/);
  });
});

describe("runner exit code and summary", () => {
  it("exits 0 on a genuine zero-bug scan (no runner errors)", () => {
    const results = { bugs: [], passed: ["home loads"], errors: [], screenshots: [] };
    assert.equal(runnerExitCode(results), 0);
    assert.match(summarizeResults(results), /clean scan/);
    assert.doesNotMatch(summarizeResults(results), /not a clean scan/);
  });

  it("exits 1 when runner errors are present, even if zero bugs were recorded", () => {
    const results = {
      bugs: [],
      passed: [],
      errors: ["Failed to load http://localhost:3000: net::ERR_CONNECTION_REFUSED"],
      screenshots: [],
    };
    assert.equal(runnerExitCode(results), 1);
    assert.match(summarizeResults(results), /not a clean scan/);
    assert.match(summarizeResults(results), /1 runner error/);
  });

  it("exits 0 when bugs were found and the runner itself succeeded", () => {
    const results = { bugs: [{ title: "crash" }], passed: [], errors: [], screenshots: [] };
    assert.equal(runnerExitCode(results), 0);
    assert.match(summarizeResults(results), /1 bug/);
    assert.doesNotMatch(summarizeResults(results), /not a clean scan/);
  });

  it("exits 1 on missing or malformed results", () => {
    assert.equal(runnerExitCode(null), 1);
    assert.equal(runnerExitCode(undefined), 1);
    assert.equal(runnerExitCode({ bugs: [] }), 1);
    assert.match(summarizeResults(null), /not a clean scan/);
  });

  it("scripts/browser.js exits non-zero when results.errors is non-empty", () => {
    assert.match(runnerSrc, /function runnerExitCode/);
    assert.match(runnerSrc, /not a clean scan/);
  });
});
