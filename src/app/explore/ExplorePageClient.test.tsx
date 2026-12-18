import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useLiveIntents", () => ({
  useLiveIntents: () => ({
    intents: [
      { id: "1", srcChain: "ethereum", srcToken: "USDC", srcAmount: "10", dstToken: "XLM", solver: "s1", status: "filled", createdAt: "2025-01-01T00:00:00Z" },
      { id: "2", srcChain: "base", srcToken: "ETH", srcAmount: "20", dstToken: "USDC", solver: "s2", status: "pending", createdAt: "2025-01-02T00:00:00Z" },
    ],
    isLoading: false,
    error: undefined,
    isLive: true,
  }),
}));
vi.mock("@/hooks/useColumnVisibility", () => ({
  useColumnVisibility: () => ({
    visibility: { amount: true, chain: true, solver: true, status: true, time: true },
    toggle: vi.fn(),
    isToggleable: () => true,
  }),
}));
vi.mock("@/hooks/useLiveRelativeTime", () => ({ useLiveRelativeTime: () => 0 }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/Nav", () => ({ Nav: () => <div /> }));
vi.mock("@/components/Footer", () => ({ Footer: () => <div /> }));
vi.mock("@/components/DataTable", () => ({
  DataTable: ({ rows }: { rows: unknown[] }) => <div data-testid="rows">{rows.length}</div>,
}));
vi.mock("@/components/EmptyState", () => ({ EmptyState: ({ message }: { message: string }) => <div>{message}</div> }));
vi.mock("@/components/IntentComparePanel", () => ({ IntentComparePanel: () => null, MAX_COMPARE_INTENTS: 3 }));
vi.mock("@/components/Skeleton", () => ({ SkeletonCard: () => <div /> }));

import ExplorePageClient from "./ExplorePageClient";

describe("ExplorePageClient search debounce", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces the search query before sorting intents", () => {
    const sortSpy = vi.spyOn(Array.prototype, "sort");
    render(<ExplorePageClient />);

    const baselineSortCalls = sortSpy.mock.calls.length;
    const input = screen.getByRole("searchbox", { name: /search intents/i });

    fireEvent.change(input, { target: { value: "e" } });
    fireEvent.change(input, { target: { value: "et" } });
    fireEvent.change(input, { target: { value: "eth" } });

    // No extra sort should run before the debounce window elapses.
    expect(sortSpy.mock.calls.length).toBe(baselineSortCalls);

    act(() => {
      vi.advanceTimersByTime(250);
    });

    // The settled query triggers a single sort pass.
    expect(sortSpy.mock.calls.length).toBe(baselineSortCalls + 1);
    sortSpy.mockRestore();
  });
});
