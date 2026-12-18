import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

const { useLiveIntentsMock, buildAnalyticsCsvBundleMock } = vi.hoisted(() => ({
  useLiveIntentsMock: vi.fn(),
  buildAnalyticsCsvBundleMock: vi.fn(() => "csv-bundle"),
}));

vi.mock("@/hooks/useLiveIntents", () => ({
  useLiveIntents: useLiveIntentsMock,
}));

vi.mock("@/lib/export/analyticsExport", async () => {
  const actual = await vi.importActual<typeof import("@/lib/export/analyticsExport")>(
    "@/lib/export/analyticsExport",
  );
  return {
    ...actual,
    buildAnalyticsCsvBundle: buildAnalyticsCsvBundleMock,
  };
});

import AnalyticsPage from "./page";

describe("AnalyticsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buildAnalyticsCsvBundleMock.mockReturnValue("csv-bundle");
  });

  it("renders the loading state while analytics are fetching", () => {
    useLiveIntentsMock.mockReturnValue({ intents: [], isLoading: true, error: undefined, isLive: false });

    render(<AnalyticsPage />);

    expect(screen.getByText("Loading analytics…")).toBeInTheDocument();
  });

  it("renders the empty state when there are no intents", () => {
    useLiveIntentsMock.mockReturnValue({ intents: [], isLoading: false, error: undefined, isLive: false });

    render(<AnalyticsPage />);

    expect(screen.getByText("No tracked intents yet")).toBeInTheDocument();
  });

  it("renders the protocol analytics when data is available", () => {
    useLiveIntentsMock.mockReturnValue({
      intents: [
        {
          id: "1",
          srcChain: "ethereum",
          srcToken: "USDC",
          srcAmount: "1000",
          dstToken: "XLM",
          solver: "solver-a",
          status: "filled",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ],
      isLoading: false,
      error: undefined,
      isLive: true,
    });

    render(<AnalyticsPage />);

    expect(screen.getByRole("heading", { name: /protocol analytics/i })).toBeInTheDocument();
    expect(screen.getByText(/Based on the last 200 tracked intents/i)).toBeInTheDocument();
    expect(screen.getByText("Filled")).toBeInTheDocument();
  });
});

  it("does not rebuild the CSV export bundle on unrelated state changes", () => {
    useLiveIntentsMock.mockReturnValue({
      intents: [
        {
          id: "1",
          srcChain: "ethereum",
          srcToken: "USDC",
          srcAmount: "1000",
          dstToken: "XLM",
          solver: "solver-a",
          status: "filled",
          createdAt: "2025-01-01T00:00:00Z",
        },
      ],
      isLoading: false,
      error: undefined,
      isLive: true,
    });

    render(<AnalyticsPage />);

    const callsAfterRender = buildAnalyticsCsvBundleMock.mock.calls.length;
    expect(callsAfterRender).toBeGreaterThan(0);

    // Unrelated UI state change: open the export menu.
    fireEvent.click(screen.getByRole("button", { name: /export analytics snapshot/i }));

    expect(buildAnalyticsCsvBundleMock.mock.calls.length).toBe(callsAfterRender);
  });

