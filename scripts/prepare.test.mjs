import { describe, expect, it } from "vitest";
import { hint, isHuskyPath } from "./prepare.mjs";

describe("prepare", () => {
  it.each([".husky", ".husky/", ".husky/_"])("accepts %s", (value) => {
    expect(isHuskyPath(value)).toBe(true);
  });

  it.each(["", "/tmp/elsewhere", ".githooks", ".husky-old"])("rejects '%s'", (value) => {
    expect(isHuskyPath(value)).toBe(false);
  });

  it("names the current value and a copy-pasteable fix", () => {
    const message = hint("/tmp/elsewhere");
    expect(message).toContain("'/tmp/elsewhere'");
    expect(message).toMatch(/^\s*git config core\.hooksPath \.husky$/m);
    expect(message).toContain("re-run `npm run prepare`");
  });
});
