import path from "node:path";
import { describe, expect, it } from "vitest";
import { expectedSourcePath, findOrphanTests } from "./check-orphan-tests.mjs";

describe("check-orphan-tests", () => {
  it("returns only test-like files Vitest will not discover", () => {
    expect(findOrphanTests(["src/a.ts", "src/a.test.ts", "src/a.tests.ts"])).toEqual(["src/a.tests.ts"]);
  });

  it.each([
    ["src/lib/foo.tests.ts", "src/lib/foo.ts"],
    ["src/lib/foo_test.ts", "src/lib/foo.ts"],
    ["src/lib/foo-spec.tsx", "src/lib/foo.tsx"],
    ["src/lib/test-foo.ts", "src/lib/foo.ts"],
    ["src/lib/foo.test.helpers.ts", "src/lib/foo.helpers.ts"],
  ])("maps %s to %s", (file, source) => {
    expect(expectedSourcePath(file)).toBe(path.normalize(source));
  });
});
