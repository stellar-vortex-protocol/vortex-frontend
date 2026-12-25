#!/usr/bin/env node
/**
 * `npm run prepare`: installs the Husky git hooks.
 *
 * Husky overwrites core.hooksPath unconditionally, so a value the contributor
 * set themselves is detected first and reported instead of being replaced.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Husky 9 points git at the wrappers it generates in `.husky/_`. */
const HUSKY_PATHS = [".husky", ".husky/_"];
const FIX_COMMAND = "git config core.hooksPath .husky";

export function isHuskyPath(hooksPath) {
  return HUSKY_PATHS.includes(hooksPath.replace(/\/+$/, ""));
}

function readHooksPath() {
  const { stdout } = spawnSync("git", ["config", "--get", "core.hooksPath"], { encoding: "utf8" });
  return (stdout ?? "").trim();
}

export function hint(hooksPath) {
  return [
    `[prepare] core.hooksPath is '${hooksPath}' but expected '.husky'. Hooks will not run.`,
    "[prepare] Fix: run the command below, then re-run `npm run prepare`.",
    `  ${FIX_COMMAND}`,
  ].join("\n");
}

async function main() {
  if (process.env.HUSKY === "0" || !existsSync(".git")) {
    console.log("[prepare] HUSKY=0 or not a git checkout; skipping git hooks.");
    return;
  }

  const current = readHooksPath();
  if (current && !isHuskyPath(current)) {
    console.error(hint(current));
    process.exitCode = 1;
    return;
  }

  const { default: husky } = await import("husky");
  const message = husky();
  const installed = readHooksPath();
  if (message || !isHuskyPath(installed)) {
    if (message) console.error(`[prepare] husky: ${message.trim()}`);
    console.error(hint(installed));
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
