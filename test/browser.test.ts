import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const runner = path.resolve(fileURLToPath(new URL("../scripts/browser.js", import.meta.url)));

function run(args: string[]) {
  return spawnSync(process.execPath, [runner, ...args], {
    encoding: "utf8",
    timeout: 15_000,
    env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });
}

describe("scripts/browser.js CLI argument validation", () => {
  it("exits 1 when --script is omitted", () => {
    const r = run(["--browser", "chromium"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: --script is required/);
  });

  it("exits 1 when --script is present without a value", () => {
    const r = run(["--browser", "chromium", "--script"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: --script requires a value/);
  });

  it("exits 1 when --browser is the last argv token", () => {
    const r = run(["--script", "/tmp/test.js", "--browser"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: --browser requires a value/);
  });

  it("exits 1 when --browser is immediately followed by another --flag", () => {
    const r = run(["--script", "/tmp/test.js", "--browser", "--url", "http://localhost:3000"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: --browser requires a value/);
  });

  for (const flag of ["--url", "--output", "--screenshots"] as const) {
    it(`exits 1 when ${flag} is present without a value`, () => {
      const r = run(["--script", "/tmp/test.js", flag]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, new RegExp(`ERROR: ${flag} requires a value`));
    });
  }
});

describe("scripts/browser.js unknown --browser rejection", () => {
  for (const name of ["safari", "chrome", "Chromium", "edge"]) {
    it(`exits 1 for unknown engine "${name}" instead of falling back to chromium`, () => {
      const r = run(["--script", "/tmp/test.js", "--browser", name]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, new RegExp(`ERROR: unknown browser "${name}"`));
      assert.match(r.stderr, /Choose from: chromium, firefox, webkit/);
    });
  }

  for (const name of ["constructor", "toString", "__proto__", "prototype", "hasOwnProperty"]) {
    it(`exits 1 for inherited name "${name}" instead of hitting a prototype property`, () => {
      const r = run(["--script", "/tmp/test.js", "--browser", name]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, new RegExp(`ERROR: unknown browser "${name}"`));
    });
  }
});

describe("scripts/browser.js --flag=value form", () => {
  it("honours --script=path so a missing --script token is not reported", () => {
    const r = run(["--script=/tmp/test.js", "--browser", "safari"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: unknown browser "safari"/);
    assert.doesNotMatch(r.stderr, /--script is required/);
  });

  it("honours --browser=engine instead of silently defaulting to chromium", () => {
    const r = run(["--script", "/tmp/test.js", "--browser=safari"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: unknown browser "safari"/);
  });

  it("exits 1 when --browser= is present with an empty value", () => {
    const r = run(["--script", "/tmp/test.js", "--browser="]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ERROR: --browser requires a value/);
  });
});
