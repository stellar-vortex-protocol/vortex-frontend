import { beforeEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS, storage } from "@/lib/storage";
import { getRecentCommandIds } from "./recents";
import { registerCommand } from "./registry";

describe("command recents", () => {
  beforeEach(() => {
    storage.removeItem(STORAGE_KEYS.commandRecents.key);
  });

  it("drops ids that are no longer in the registry", () => {
    const unregister = registerCommand({
      id: "known.command",
      title: "Known",
      group: "Navigation",
      run: () => {},
    });

    storage.setJSON(STORAGE_KEYS.commandRecents.key, ["known.command", "bogus.command"]);

    expect(getRecentCommandIds()).toEqual(["known.command"]);

    unregister();
  });
});
