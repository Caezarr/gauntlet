import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBugfinderConfig,
  buildDesignConfig,
  isHarnessConfig,
  parseCount,
  parseFocusAreas,
  type SessionContext,
} from "../src/config.js";
import { ALL_FOCUS_AREAS } from "../src/types.js";

const ctx: SessionContext = { sessionId: "s", startedAt: "t", harnessDir: "/h", workspaceDir: "/h/w" };

describe("isHarnessConfig", () => {
  const ok = {
    sessionId: "s",
    mode: "review",
    prompt: "all",
    startedAt: "t",
    harnessDir: "/h",
    workspaceDir: "/h/w",
    maxIterations: 3,
    targetScore: 0,
  };
  it("accepts a session object", () => assert.equal(isHarnessConfig(ok), true));
  it("rejects null, arrays and primitives that JSON.parse can return", () => {
    for (const bad of [null, [], 1, "x", true]) assert.equal(isHarnessConfig(bad), false);
  });
  it("rejects missing fields and unknown modes", () => {
    assert.equal(isHarnessConfig({ ...ok, mode: "hack" }), false);
    assert.equal(isHarnessConfig({ ...ok, sessionId: 1 }), false);
    const { startedAt: _, ...noStarted } = ok;
    assert.equal(isHarnessConfig(noStarted), false);
  });
  it("rejects empty and whitespace-only sessionId, prompt and startedAt", () => {
    for (const field of ["sessionId", "prompt", "startedAt"] as const) {
      assert.equal(isHarnessConfig({ ...ok, [field]: "" }), false, `${field} empty`);
      assert.equal(isHarnessConfig({ ...ok, [field]: "   " }), false, `${field} spaces`);
      assert.equal(isHarnessConfig({ ...ok, [field]: "\n\t" }), false, `${field} newline/tab`);
    }
  });
  it("still accepts a required string that has surrounding whitespace but also text", () => {
    assert.equal(isHarnessConfig({ ...ok, prompt: "  all  " }), true);
    assert.equal(isHarnessConfig({ ...ok, sessionId: " s " }), true);
    assert.equal(isHarnessConfig({ ...ok, startedAt: " t " }), true);
  });
});

describe("parseCount", () => {
  it("accepts a positive integer token", () => {
    assert.equal(parseCount("1"), 1);
    assert.equal(parseCount("15"), 15);
  });
  it("rejects zero, signs, decimals and trailing junk that parseInt would truncate", () => {
    for (const bad of ["0", "-2", "+3", "08", "15.5", "7abc", "1e2", "abc", ""]) {
      assert.equal(Number.isNaN(parseCount(bad)), true, bad);
    }
  });
});

describe("parseFocusAreas", () => {
  it("expands all", () => assert.deepEqual(parseFocusAreas("all"), ALL_FOCUS_AREAS));
  it("expands a padded all token", () => assert.deepEqual(parseFocusAreas(" all "), ALL_FOCUS_AREAS));
  it("expands all even when mixed with other tokens", () => {
    assert.deepEqual(parseFocusAreas("all,ui"), ALL_FOCUS_AREAS);
    assert.deepEqual(parseFocusAreas("ui, all,bogus"), ALL_FOCUS_AREAS);
  });
  it("trims, keeps order, drops unknowns", () =>
    assert.deepEqual(parseFocusAreas(" perf ,ui,xyz"), ["perf", "ui"]));
  it("dedupes repeated areas, first-seen order", () =>
    assert.deepEqual(parseFocusAreas("ui, ui,auth,ui"), ["ui", "auth"]));
  it("is case-sensitive like the original CLI", () => assert.deepEqual(parseFocusAreas("UI"), []));
  it("returns [] for empty input", () => assert.deepEqual(parseFocusAreas(""), []));
});

describe("config builders", () => {
  it("design accepts a whole-string positive integer for --iterations", () => {
    assert.equal(buildDesignConfig(ctx, "p", { iterations: "7" }).maxIterations, 7);
  });
  it("builders reject empty or whitespace-only sessionId, prompt and startedAt", () => {
    assert.throws(
      () => buildDesignConfig({ ...ctx, sessionId: "" }, "p", { iterations: "1" }),
      /sessionId must be a non-empty string/,
    );
    assert.throws(
      () => buildDesignConfig({ ...ctx, startedAt: "  " }, "p", { iterations: "1" }),
      /startedAt must be a non-empty string/,
    );
    assert.throws(() => buildDesignConfig(ctx, "\n", { iterations: "1" }), /prompt must be a non-empty string/);
  });
  it("bugfinder carries focus areas, url and browser", () => {
    const cfg = buildBugfinderConfig(ctx, {
      focus: "ui",
      targetDir: "/p",
      focusAreas: ["ui"],
      appUrl: "http://x",
      browser: "webkit",
    });
    assert.equal(cfg.mode, "bugfinder");
    assert.deepEqual(cfg.focusAreas, ["ui"]);
    assert.equal(cfg.browser, "webkit");
    assert.equal(cfg.targetScore, 8);
  });
});
