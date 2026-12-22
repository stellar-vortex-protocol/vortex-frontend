import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { FeedItem } from "@/lib/types";

const { matchSpy, intents } = vi.hoisted(() => ({
  matchSpy: vi.fn(),
  intents: [
    { id: "1", srcChain: "ethereum", srcToken: "USDC", srcAmount: "500", dstToken: "USDC", solver: "Alpha", status: "filled", createdAt: "2026-07-14T00:00:00Z" },
    { id: "2", srcChain: "base", srcToken: "WETH", srcAmount: "0.14", dstToken: "USDC", solver: "Beta", status: "pending", createdAt: "2026-07-14T00:05:00Z" },
  ] as FeedItem[],
}));

vi.mock("@/hooks/useLiveIntents", () => ({
  useLiveIntents: () => ({ intents, isLoading: false, error: undefined, isLive: true }),
}));
vi.mock("@/lib/searchQuery", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/searchQuery")>();
  return {
    ...actual,
    parseSearch: (raw: string) => {
      matchSpy(raw);
      return actual.parseSearch(raw);
    },
  };
});
// Page chrome and shared data this suite does not exercise.
vi.mock("@/components/Nav", () => ({ Nav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/components/Skeleton", () => ({ SkeletonCard: () => null }));
vi.mock("@/components/IntentComparePanel", () => ({ IntentComparePanel: () => null, MAX_COMPARE_INTENTS: 3 }));
vi.mock("@/lib/time", () => ({ timeAgo: () => "now" }));
vi.mock("@/lib/textSafety", () => ({ sanitizeDisplayText: (value: unknown) => String(value ?? "") }));
vi.mock("@/lib/marketData", () => ({
  CHAINS: [{ id: "ethereum" }, { id: "base" }],
  SRC_TOKENS: { ethereum: [{ symbol: "USDC" }], base: [{ symbol: "WETH" }] },
  DST_TOKENS: [{ symbol: "USDC" }],
}));

import ExplorePageClient, { SEARCH_DEBOUNCE_MS } from "./ExplorePageClient";

const USDC_ROW = "500 USDC → USDC";
const WETH_ROW = "0.14 WETH → USDC";
const searchBox = () => screen.getByRole("combobox", { name: "Search intents" });
const type = (value: string) => fireEvent.change(searchBox(), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("Explore search", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, "", "/explore");
    fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("applies rapid typing once, with the settled query, and sends no requests", () => {
    render(<ExplorePageClient />);
    matchSpy.mockClear();
    const replaceState = vi.spyOn(window.history, "replaceState");

    for (const value of ["b", "be", "bet", "beta"]) {
      type(value);
      wait(SEARCH_DEBOUNCE_MS - 1);
    }
    expect(searchBox()).toHaveValue("beta");
    expect(matchSpy).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
    expect(screen.getByText(USDC_ROW)).toBeInTheDocument();

    wait(1);
    expect(matchSpy.mock.calls).toEqual([["beta"]]);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?q=beta");
    expect(screen.queryByText(USDC_ROW)).not.toBeInTheDocument();
    expect(screen.getByText(WETH_ROW)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resets immediately when cleared, and a pending query cannot come back", () => {
    window.history.replaceState(null, "", "/explore?q=beta");
    render(<ExplorePageClient />);
    expect(screen.queryByText(USDC_ROW)).not.toBeInTheDocument();

    type("beta x");
    type("");
    expect(screen.getByText(USDC_ROW)).toBeInTheDocument();
    expect(window.location.search).toBe("");

    wait(SEARCH_DEBOUNCE_MS * 2);
    expect(screen.getByText(USDC_ROW)).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("keeps filters changed while a search is pending", () => {
    render(<ExplorePageClient />);
    type("usdc");
    fireEvent.change(screen.getByLabelText("Filter by chain"), { target: { value: "base" } });
    wait(SEARCH_DEBOUNCE_MS);
    expect(window.location.search).toBe("?chain=base&q=usdc");
    expect(screen.getByText(WETH_ROW)).toBeInTheDocument();
    expect(screen.queryByText(USDC_ROW)).not.toBeInTheDocument();
  });

  it("drops a pending search on unmount", () => {
    const { unmount } = render(<ExplorePageClient />);
    type("beta");
    unmount();
    wait(SEARCH_DEBOUNCE_MS);
    expect(window.location.search).toBe("");
  });
});
