import { afterEach, describe, expect, it, vi } from "vitest";
import { debounce } from "./debounce";
import { fuzzyMatch, rankByQuery } from "./fuzzy";
import { registerCommand, useCommandRegistry } from "./registry";
import { MAX_RECENT_INTENTS, pushRecentIntent, readRecentIntents } from "./recents";

describe("fuzzyMatch", () => {
  it("matches subsequences and reports indices", () => {
    expect(fuzzyMatch("cw", "Connect wallet")?.indices).toEqual([0, 8]);
    expect(fuzzyMatch("xyz", "Connect wallet")).toBeNull();
  });

  it("scores prefixes above scattered matches", () => {
    expect(fuzzyMatch("con", "Connect")!.score).toBeGreaterThan(fuzzyMatch("con", "Reconnect")!.score);
  });

  it("ranks an exact prefix above a scattered subsequence for the same query", () => {
    const query = "gov";
    const prefix = fuzzyMatch(query, "Governance")!;
    const scattered = fuzzyMatch(query, "Go vote")!;
    expect(prefix).not.toBeNull();
    expect(scattered).not.toBeNull();
    expect(prefix.score).toBeGreaterThan(scattered.score);

    const commands = [{ title: "Go vote" }, { title: "Governance" }];
    const ranked = rankByQuery(commands, query, (i) => i.title);
    expect(ranked.map((r) => r.item.title)).toEqual(["Governance", "Go vote"]);
  });

  it("returns no match for empty or whitespace-only queries", () => {
    expect(fuzzyMatch("", "Connect wallet")).toBeNull();
    expect(fuzzyMatch("   ", "Connect wallet")).toBeNull();
  });
});

describe("rankByQuery", () => {
  const items = [
    { title: "Disconnect wallet", keywords: [] },
    { title: "Connect wallet", keywords: [] },
    { title: "Switch language", keywords: ["idioma"] },
  ];

  it("ranks the best match first and keeps ties stable", () => {
    const ranked = rankByQuery(items, "conn", (i) => i.title, (i) => i.keywords);
    expect(ranked.map((r) => r.item.title)).toEqual(["Connect wallet", "Disconnect wallet"]);
  });

  it("ranks an exact prefix above a scattered subsequence for the same query", () => {
    const commands = [{ title: "Clear order notes" }, { title: "Connect wallet" }];
    // Both match "con"; the scattered match is listed first and hits a word start on every character.
    expect(fuzzyMatch("con", "Clear order notes")?.indices).toEqual([0, 6, 12]);
    const ranked = rankByQuery(commands, "con", (i) => i.title);
    expect(ranked.map((r) => r.item.title)).toEqual(["Connect wallet", "Clear order notes"]);
  });

  it("matches keywords without highlighting the title", () => {
    const [hit] = rankByQuery(items, "idioma", (i) => i.title, (i) => i.keywords);
    expect(hit?.item.title).toBe("Switch language");
    expect(hit?.indices).toEqual([]);
  });

  it("returns no matches for empty or whitespace-only queries", () => {
    expect(rankByQuery(items, "", (i) => i.title, (i) => i.keywords)).toEqual([]);
    expect(rankByQuery(items, " ", (i) => i.title, (i) => i.keywords)).toEqual([]);
    expect(rankByQuery(items, "  ", (i) => i.title, (i) => i.keywords)).toEqual([]);
  });

  it("ranks the expected command first for a real query", () => {
    const ranked = rankByQuery(items, "connect", (i) => i.title, (i) => i.keywords);
    expect(ranked[0]?.item.title).toBe("Connect wallet");
  });

  it("still ranks governance commands for a non-empty query", () => {
    const commands = [
      { title: "Open governance" },
      { title: "Connect wallet" },
      { title: "Governance archive" },
    ];
    const ranked = rankByQuery(commands, "gov", (i) => i.title);
    expect(ranked.map((r) => r.item.title)).toEqual(["Open governance", "Governance archive"]);
  });
});

describe("debounce", () => {
  afterEach(() => vi.useRealTimers());

  it("runs the matcher once for several rapid query changes", () => {
    vi.useFakeTimers();
    const matcher = vi.fn();
    const debounced = debounce(matcher, 100);

    for (const query of ["c", "co", "con", "conn"]) debounced.schedule(query);
    expect(matcher).not.toHaveBeenCalled();

    vi.advanceTimersByTime(99);
    expect(matcher).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(matcher).toHaveBeenCalledTimes(1);
    expect(matcher).toHaveBeenCalledWith("conn");
  });

  it("drops a pending run when cancelled", () => {
    vi.useFakeTimers();
    const matcher = vi.fn();
    const debounced = debounce(matcher, 100);

    debounced.schedule("conn");
    debounced.cancel();
    vi.advanceTimersByTime(200);

    expect(matcher).not.toHaveBeenCalled();
  });
});

describe("command registry", () => {
  afterEach(() => useCommandRegistry.setState({ commands: {} }));

  it("registers and unregisters commands", () => {
    const run = vi.fn();
    const unregister = registerCommand({ id: "x", title: "X", group: "Navigation", run });
    expect(useCommandRegistry.getState().commands["x"]?.title).toBe("X");
    unregister();
    expect(useCommandRegistry.getState().commands["x"]).toBeUndefined();
  });

  it("does not remove a newer registration with the same id", () => {
    const first = registerCommand({ id: "x", title: "Old", group: "Navigation", run: vi.fn() });
    registerCommand({ id: "x", title: "New", group: "Navigation", run: vi.fn() });
    first();
    expect(useCommandRegistry.getState().commands["x"]?.title).toBe("New");
  });
});

describe("recent intents", () => {
  afterEach(() => window.localStorage.clear());

  it("keeps the most recent unique ids, capped", () => {
    for (let i = 0; i < MAX_RECENT_INTENTS + 2; i++) pushRecentIntent(`i-${i}`);
    pushRecentIntent("i-5");
    const recents = readRecentIntents();
    expect(recents).toHaveLength(MAX_RECENT_INTENTS);
    expect(recents[0]).toBe("i-5");
    expect(new Set(recents).size).toBe(recents.length);
  });

  it("tolerates corrupt storage", () => {
    window.localStorage.setItem("vortex-recent-intents", "{");
    expect(readRecentIntents()).toEqual([]);
  });
});
