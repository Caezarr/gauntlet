/**
 * Side-effecting runtime: workspace on disk and the Claude Code launch.
 * Kept apart from the CLI wiring so tests can swap it for an in-memory fake.
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import type { HarnessConfig } from "./types.js";

export interface Runtime {
  harnessDir: string;
  workspaceDir: string;
  configPath: string;
  /** Create workspace/ and workspace/iterations/ if missing. */
  ensureWorkspace(): void;
  exists(p: string): boolean;
  /** True only for directories; files that exist still fail this check. */
  isDirectory(p: string): boolean;
  copyFile(src: string, dest: string): void;
  readFile(p: string): string;
  writeConfig(config: HarnessConfig): void;
  /** Hand control to the Lead Orchestrator (a Claude Code session). */
  launch(config: HarnessConfig): void;
  log(line: string): void;
  error(line: string): void;
  /** Exit the process; tests replace this with a throwing stub. */
  exit(code: number): never;
}

/** gauntlet/ — resolved from this file so the CLI works from any cwd. */
export const HARNESS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function createNodeRuntime(harnessDir: string = HARNESS_DIR): Runtime {
  const workspaceDir = path.join(harnessDir, "workspace");
  const configPath = path.join(workspaceDir, "gauntlet-config.json");
  return {
    harnessDir,
    workspaceDir,
    configPath,
    ensureWorkspace() {
      fs.mkdirSync(path.join(workspaceDir, "iterations"), { recursive: true });
    },
    exists: (p) => fs.existsSync(p),
    isDirectory(p) {
      try {
        return fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
    copyFile: (src, dest) => fs.copyFileSync(src, dest),
    readFile: (p) => fs.readFileSync(p, "utf8"),
    writeConfig(config) {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    },
    launch(config) {
      // argv, not a shell string: the harness path ends up in the instruction,
      // and a "$", backtick or double quote in it must reach Claude verbatim.
      execFileSync("claude", launchArgs(config, configPath, harnessDir), {
        env: { ...process.env, CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" },
        stdio: "inherit",
        cwd: harnessDir,
      });
    },
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    exit: (code) => process.exit(code),
  };
}

/** Arguments passed to the `claude` binary: the instruction as one argv entry. */
export function launchArgs(config: HarnessConfig, configPath: string, harnessDir: string): string[] {
  return [launchInstruction(config, configPath, harnessDir)];
}

/** The single instruction the orchestrator session starts from. */
export function launchInstruction(config: HarnessConfig, configPath: string, harnessDir: string): string {
  // JSON.stringify quotes spaces, quotes and backslashes so Claude sees one path.
  const protocol = path.join(harnessDir, "CLAUDE.md");
  return (
    `Read ${JSON.stringify(configPath)} then run the ${config.mode} harness ` +
    `as described in ${JSON.stringify(protocol)}. Session: ${config.sessionId}.`
  );
}
