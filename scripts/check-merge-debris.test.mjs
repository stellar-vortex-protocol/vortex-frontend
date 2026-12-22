import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve("scripts/check-merge-debris.mjs");
const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });

describe("check-merge-debris", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "merge-debris-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("passes the prose fixture", () => {
    const result = run(["scripts/fixtures/merge-debris/conflict-prose.md"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("no merge debris found");
  });

  it("fails and names a path that does not exist", () => {
    const missing = path.join(dir, "missing", "file.md");
    const result = run([missing]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${missing}: cannot read path (ENOENT)`);
  });

  it("fails and names a directory it cannot read as a file", () => {
    const result = run([dir]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${dir}: cannot read path (EISDIR)`);
  });

  it("ignores tracked files deleted from the working tree", () => {
    const git = (...args) => expect(spawnSync("git", args, { cwd: dir }).status).toBe(0);
    writeFileSync(path.join(dir, "gone.md"), "text\n");
    git("init", "-q");
    git("add", "gone.md");
    rmSync(path.join(dir, "gone.md"));
    expect(run([], dir).status).toBe(0);
  });
});
