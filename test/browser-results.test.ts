import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "node:url";
import { screenshotFilename, screenshotPath } from "../src/browser-results.js";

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
