import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const { useLiveIntentsMock } = vi.hoisted(() => ({ useLiveIntentsMock: vi.fn() }));

vi.mock("@/hooks/useLiveIntents", () => ({ useLiveIntents: useLiveIntentsMock }));
vi.mock("@/components/Nav", () => ({ Nav: () => <nav /> }));
vi.mock("@/components/Footer", () => ({ Footer: () => <footer /> }));
vi.mock("@/lib/marketData", () => ({ CHAINS: [] }));
// The aggregation itself is covered by src/lib/analytics.test.ts.
vi.mock("@/lib/analytics", () => {
  const kpi = { value: 1, formatted: "1", formattedFull: "1", sparkline: [], state: "neutral" };
  return {
    SLA_THRESHOLDS: {},
    computeAnalytics: () => ({
      statusCounts: {},
      kpis: { totalVolume: kpi, rollingVolume: kpi, intentCount: kpi, averageSize: kpi },
      isCapped: false,
      datasetSize: 1,
      volumeOverTime: [{ date: "2026-01-01", totalVolumeUsd: 5 }],
      chainBreakdown: [],
      destinationTokenBreakdown: [],
      routeBreakdown: [],
      totalVolumeUsd: 1,
      sankeyData: { nodes: [], links: [], totalValue: 0 },
      slaPanel: { filledCount: 0 },
    }),
    getStatusDistributionEntries: () => [],
    computeShareSeries: () => ({ series: [], entities: [], colors: {} }),
    computeTopMovers: () => [],
    computeConcentration: () => ({ hhi: 0, top1SharePct: 0, top3SharePct: 0, level: "competitive", entities: [] }),
  };
});

import AnalyticsPageClient from "./AnalyticsPageClient";

describe("AnalyticsPageClient chart loading", () => {
  it("shows placeholders until the charts chunk arrives, then the charts", async () => {
    useLiveIntentsMock.mockReturnValue({ intents: [{ id: "1" }], isLoading: false, error: undefined });
    render(<AnalyticsPageClient />);
    expect(screen.getAllByText("Loading chart…")).toHaveLength(4);
    expect(document.querySelector("svg[role=img]")).toBeNull();

    await waitFor(() => expect(screen.queryByText("Loading chart…")).not.toBeInTheDocument());
    expect(document.querySelector("svg[role=img]")).not.toBeNull();
    expect(screen.getByText("No market share data available.")).toBeInTheDocument();
    expect(screen.getByText("No route data available.")).toBeInTheDocument();
    expect(screen.getByText(/No filled intents/)).toBeInTheDocument();
  });

  it("never imports the charts statically", () => {
    const source = readFileSync(path.join(process.cwd(), "src/app/analytics/AnalyticsPageClient.tsx"), "utf8");
    expect(source).not.toMatch(/from\s+["'](\.\/AnalyticsCharts|@\/components\/charts)["']/);
  });
});
