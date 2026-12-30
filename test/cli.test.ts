import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CommanderError } from "commander";
import { ExitError, runCli } from "./helpers.js";
import { ALL_FOCUS_AREAS } from "../src/types.js";
import { launchArgs, launchInstruction } from "../src/runtime.js";

const PROJECT = { "/proj": "" };

describe("CLI → config wiring (no Claude launch)", () => {
  for (const cmd of ["design", "build"] as const) {
    for (const prompt of ["", "   "]) {
      it(`${cmd}: ${JSON.stringify(prompt)} prompt exits 1 before touching the workspace`, async () => {
        const { state, error } = await runCli([cmd, prompt]);
        assert.ok(error instanceof ExitError && error.code === 1);
        assert.match(state.errors[0]!, /prompt must be a non-empty string/);
        assert.equal(state.ensured, 0);
        assert.equal(state.launched.length, 0);
      });
    }
  }

  it("design: defaults, target 32/40, launches once", async () => {
    const { state, error } = await runCli(["design", "a dashboard"]);
    assert.equal(error, undefined);
    assert.equal(state.ensured, 1);
    assert.equal(state.launched.length, 1);
    const cfg = state.launched[0]!;
    assert.deepEqual(cfg, {
      sessionId: "sess0001",
      mode: "design",
      prompt: "a dashboard",
      startedAt: "2026-01-01T00:00:00.000Z",
      harnessDir: "/h",
      workspaceDir: "/h/workspace",
      targetScore: 32,
      maxIterations: 15,
      existingFile: undefined,
    });
    assert.deepEqual(state.written, state.launched, "config is written before launch and is the same object");
  });

  it("design --existing copies the file into the workspace", async () => {
    const { state } = await runCli(["design", "x", "--existing", "/in/page.html", "--iterations", "4"], {
      "/in/page.html": "<html>",
    });
    assert.deepEqual(state.copies, [["/in/page.html", "/h/workspace/existing.html"]]);
    assert.equal(state.launched[0]!.existingFile, "/h/workspace/existing.html");
    assert.equal(state.launched[0]!.maxIterations, 4);
  });

  it("design --existing with a missing file exits 1 and never launches", async () => {
    const { state, error } = await runCli(["design", "x", "--existing", "/nope.html"]);
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.equal(state.ensured, 0);
    assert.equal(state.launched.length, 0);
    assert.match(state.errors[0]!, /File not found: \/nope\.html/);
  });

  it("design --existing with a directory exits 1 before copying", async () => {
    const { state, error } = await runCli(["design", "x", "--existing", "/in/dir"], { "/in/dir": "" });
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.match(state.errors[0]!, /Not a file: \/in\/dir/);
    assert.equal(state.ensured, 0);
    assert.equal(state.copies.length, 0);
    assert.equal(state.launched.length, 0);
  });

  it("build: sprints and optional project", async () => {
    const { state } = await runCli(["build", "todo app", "--sprints", "3", "--project", "/proj"], PROJECT);
    const cfg = state.launched[0]!;
    assert.equal(cfg.mode, "build");
    assert.equal(cfg.maxIterations, 3);
    assert.equal(cfg.targetScore, 8);
    assert.equal(cfg.targetDir, "/proj");
  });

  it("build without --project targets workspace/app", async () => {
    const { state } = await runCli(["build", "todo app"]);
    assert.equal(state.launched[0]!.targetDir, undefined);
    assert.ok(state.logs.some((l) => l.includes("App dir: /h/workspace/app")));
  });

  it("build: --project pointing at a file exits 1", async () => {
    const { state, error } = await runCli(["build", "x", "--project", "/readme.md"], { "/readme.md": "# hi" });
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.match(state.errors[0]!, /Not a directory: \/readme\.md/);
    assert.equal(state.ensured, 0);
    assert.equal(state.launched.length, 0);
  });

  it("review: fixed 3 iterations, focus becomes the prompt", async () => {
    const { state } = await runCli(["review", "--project", "/proj", "--focus", "performance"], PROJECT);
    const cfg = state.launched[0]!;
    assert.equal(cfg.mode, "review");
    assert.equal(cfg.prompt, "performance");
    assert.equal(cfg.maxIterations, 3);
    assert.equal(cfg.targetScore, 0);
  });

  for (const focus of ["bug", "performance", "maintainability", "style", "all"]) {
    it(`review: --focus ${focus} is accepted`, async () => {
      const { state, error } = await runCli(["review", "--project", "/proj", "--focus", focus], PROJECT);
      assert.equal(error, undefined);
      assert.equal(state.launched[0]!.prompt, focus);
    });
  }

  for (const focus of ["security", "BUG", "ui"]) {
    it(`review: --focus "${focus}" exits 1 before touching the workspace`, async () => {
      const { state, error } = await runCli(["review", "--project", "/proj", "--focus", focus], PROJECT);
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /Unknown focus .*Choose from: bug, performance, maintainability, style, all/);
      assert.equal(state.ensured, 0);
      assert.equal(state.launched.length, 0);
    });
  }

  it("security: severity becomes the prompt, risk target 3", async () => {
    const { state } = await runCli(["security", "--project", "/proj", "--severity", "critical"], PROJECT);
    const cfg = state.launched[0]!;
    assert.equal(cfg.mode, "security");
    assert.equal(cfg.prompt, "critical");
    assert.equal(cfg.targetScore, 3);
  });

  for (const mode of ["review", "security", "bugfinder"]) {
    it(`${mode}: --project is required`, async () => {
      const { state, error } = await runCli([mode]);
      assert.ok(error instanceof CommanderError);
      assert.equal(error.code, "commander.missingMandatoryOptionValue");
      assert.equal(state.launched.length, 0);
    });

    it(`${mode}: missing project directory exits 1`, async () => {
      const { state, error } = await runCli([mode, "--project", "/missing"]);
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /Directory not found: \/missing/);
      assert.equal(state.ensured, 0);
      assert.equal(state.launched.length, 0);
    });

    it(`${mode}: --project pointing at a file exits 1`, async () => {
      const { state, error } = await runCli([mode, "--project", "/readme.md"], { "/readme.md": "# hi" });
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /Not a directory: \/readme\.md/);
      assert.equal(state.ensured, 0);
      assert.equal(state.launched.length, 0);
    });
  }

  it("bugfinder: all areas by default, chromium, one parallel agent per area", async () => {
    const { state } = await runCli(["bugfinder", "--project", "/proj"], PROJECT);
    const cfg = state.launched[0]!;
    assert.deepEqual(cfg.focusAreas, ALL_FOCUS_AREAS);
    assert.equal(cfg.browser, "chromium");
    assert.equal(cfg.maxIterations, 1);
    assert.equal(cfg.appUrl, undefined);
    assert.ok(state.logs.some((l) => l.includes("(6 parallel agents)")));
  });

  it("bugfinder: focus subset, url and browser=all", async () => {
    const { state } = await runCli(
      ["bugfinder", "--project", "/proj", "--focus", "auth, api,bogus", "--url", "http://localhost:3000", "--browser", "all"],
      PROJECT,
    );
    const cfg = state.launched[0]!;
    assert.deepEqual(cfg.focusAreas, ["auth", "api"]);
    assert.equal(cfg.prompt, "auth, api,bogus", "raw --focus is kept as the prompt");
    assert.equal(cfg.appUrl, "http://localhost:3000");
    assert.ok(state.logs.some((l) => l.includes("chromium + firefox + webkit")));
  });

  it("bugfinder: repeated --focus areas spawn one agent each", async () => {
    const { state } = await runCli(["bugfinder", "--project", "/proj", "--focus", "ui,ui,auth,ui"], PROJECT);
    const cfg = state.launched[0]!;
    assert.deepEqual(cfg.focusAreas, ["ui", "auth"]);
    assert.ok(state.logs.some((l) => l.includes("(2 parallel agents)")));
  });

  it("bugfinder: no valid focus area exits 1", async () => {
    const { state, error } = await runCli(["bugfinder", "--project", "/proj", "--focus", "nope"], PROJECT);
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.equal(state.ensured, 0);
    assert.equal(state.launched.length, 0);
  });

  it("bugfinder: --focus all,ui expands to every area instead of only ui", async () => {
    const { state, error } = await runCli(["bugfinder", "--project", "/proj", "--focus", "all,ui"], PROJECT);
    assert.equal(error, undefined);
    assert.deepEqual(state.launched[0]!.focusAreas, ALL_FOCUS_AREAS);
    assert.ok(state.logs.some((l) => l.includes("(6 parallel agents)")));
  });

  for (const [cmd, flag] of [
    ["design", "--iterations"],
    ["build", "--sprints"],
  ] as const) {
    for (const bad of ["0", "-2", "abc", "15.5", "7abc", "1e2"]) {
      it(`${cmd}: ${flag} ${bad} exits 1 before touching the workspace`, async () => {
        const { state, error } = await runCli([cmd, "x", flag, bad]);
        assert.ok(error instanceof ExitError && error.code === 1);
        assert.match(state.errors[0]!, new RegExp(`${flag} must be a positive integer, got "${bad}"`));
        assert.equal(state.ensured, 0);
        assert.equal(state.launched.length, 0);
      });
    }
  }

  it("bugfinder: unknown --browser exits 1 instead of reaching the testers", async () => {
    const { state, error } = await runCli(["bugfinder", "--project", "/proj", "--browser", "safari"], PROJECT);
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.match(state.errors[0]!, /Unknown browser "safari"\. Choose from: chromium, firefox, webkit, all/);
    assert.equal(state.ensured, 0);
    assert.equal(state.launched.length, 0);
  });

  it("status: no session", async () => {
    const { state } = await runCli(["status"]);
    assert.deepEqual(state.logs, ["No active session found."]);
  });

  it("status: corrupt config exits 1 with the path instead of a stack trace", async () => {
    const { state, error } = await runCli(["status"], { "/h/workspace/gauntlet-config.json": '{"sessionId":' });
    assert.ok(error instanceof ExitError && error.code === 1);
    assert.match(state.errors[0]!, /Cannot read session config \/h\/workspace\/gauntlet-config\.json: /);
    assert.deepEqual(state.logs, []);
  });

  for (const [label, body] of [
    ["null", "null"],
    ["array", "[]"],
    ["missing fields", "{}"],
    ["unknown mode", '{"sessionId":"s","mode":"hack","prompt":"p","startedAt":"t"}'],
    ["empty sessionId", '{"sessionId":"","mode":"review","prompt":"p","startedAt":"t"}'],
    ["whitespace prompt", '{"sessionId":"s","mode":"review","prompt":"   ","startedAt":"t"}'],
    ["whitespace startedAt", '{"sessionId":"s","mode":"review","prompt":"p","startedAt":"\\n"}'],
  ] as const) {
    it(`status: ${label} JSON exits 1 instead of crashing or printing undefined`, async () => {
      const { state, error } = await runCli(["status"], { "/h/workspace/gauntlet-config.json": body });
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /Session config \/h\/workspace\/gauntlet-config\.json is not a valid gauntlet session/);
      assert.deepEqual(state.logs, []);
    });
  }

  it("status: prints config and state.md without launching", async () => {
    const { state: first } = await runCli(["review", "--project", "/proj"], PROJECT);
    const cfgJson = first.files["/h/workspace/gauntlet-config.json"]!;
    const { state } = await runCli(["status"], {
      "/h/workspace/gauntlet-config.json": cfgJson,
      "/h/workspace/state.md": "# Harness State",
    });
    assert.equal(state.launched.length, 0);
    assert.ok(state.logs.includes("Mode    : review"));
    assert.ok(state.logs.includes("Project : /proj"));
    assert.equal(state.logs.at(-1), "# Harness State");
  });
});

describe("launch instruction", () => {
  it("points the orchestrator at the config and CLAUDE.md", () => {
    const text = launchInstruction(
      { sessionId: "abc", mode: "security" } as never,
      "/h/workspace/gauntlet-config.json",
      "/h",
    );
    assert.equal(
      text,
      'Read "/h/workspace/gauntlet-config.json" then run the security harness as described in "/h/CLAUDE.md". Session: abc.',
    );
  });

  it("quotes harness paths so spaces are one path, not two tokens", () => {
    const harnessDir = "/Users/me/my tools/gauntlet";
    const configPath = `${harnessDir}/workspace/gauntlet-config.json`;
    const text = launchInstruction({ sessionId: "abc", mode: "review" } as never, configPath, harnessDir);
    assert.equal(
      text,
      'Read "/Users/me/my tools/gauntlet/workspace/gauntlet-config.json" then run the review harness as described in "/Users/me/my tools/gauntlet/CLAUDE.md". Session: abc.',
    );
    assert.ok(text.includes('"/Users/me/my tools/gauntlet/CLAUDE.md"'));
    assert.doesNotMatch(text, /Read \/Users\/me\/my tools\//);
  });
});

describe("launch arguments", () => {
  it("passes the instruction as one argv entry, untouched by any shell", () => {
    const harnessDir = '/Users/me/my "tools"/$HOME/`id`';
    const configPath = `${harnessDir}/workspace/gauntlet-config.json`;
    const args = launchArgs({ sessionId: "abc", mode: "review" } as never, configPath, harnessDir);
    assert.equal(args.length, 1);
    assert.equal(args[0], launchInstruction({ sessionId: "abc", mode: "review" } as never, configPath, harnessDir));
    assert.ok(args[0]!.includes(JSON.stringify(`${harnessDir}/CLAUDE.md`)));
  });
});

describe("option validation", () => {
  for (const severity of ["critical", "high", "all"]) {
    it(`security: --severity ${severity} is accepted`, async () => {
      const { state, error } = await runCli(["security", "--project", "/proj", "--severity", severity], PROJECT);
      assert.equal(error, undefined);
      assert.equal(state.launched[0]!.prompt, severity);
    });
  }

  for (const severity of ["medium", "CRITICAL", ""]) {
    it(`security: --severity "${severity}" exits 1 before touching the workspace`, async () => {
      const { state, error } = await runCli(["security", "--project", "/proj", "--severity", severity], PROJECT);
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /Unknown severity .*Choose from: critical, high, all/);
      assert.equal(state.ensured, 0);
      assert.equal(state.launched.length, 0);
    });
  }

  for (const url of ["http://localhost:3000", "https://staging.example.com/app"]) {
    it(`bugfinder: --url ${url} is accepted`, async () => {
      const { state, error } = await runCli(["bugfinder", "--project", "/proj", "--url", url], PROJECT);
      assert.equal(error, undefined);
      assert.equal(state.launched[0]!.appUrl, url);
    });
  }

  for (const url of ["localhost:3000", "ftp://host/app", "not a url", "file:///etc/passwd"]) {
    it(`bugfinder: --url "${url}" exits 1 before touching the workspace`, async () => {
      const { state, error } = await runCli(["bugfinder", "--project", "/proj", "--url", url], PROJECT);
      assert.ok(error instanceof ExitError && error.code === 1);
      assert.match(state.errors[0]!, /--url must be an http:\/\/ or https:\/\/ URL/);
      assert.equal(state.ensured, 0);
      assert.equal(state.launched.length, 0);
    });
  }
});
