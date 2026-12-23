import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/analytics", () => ({ SLA_THRESHOLDS: {} }));

import { LineChart, StackedAreaChart } from "./AnalyticsCharts";

const day = (date: string, a: number, b: number) => ({
  date,
  volumes: { a, b },
  shares: { a: (a / (a + b)) * 100, b: (b / (a + b)) * 100 },
});
const props = { entities: ["a", "b"], colors: { a: "#111111", b: "#222222" } };
const paths = () => [...document.querySelectorAll("svg path")].map((p) => p.getAttribute("d"));

describe("StackedAreaChart", () => {
  it("stacks shares to the full height when normalised", () => {
    render(<StackedAreaChart {...props} normalized seriesData={[day("2026-01-01", 1, 1), day("2026-01-02", 1, 3)]} />);
    expect(paths()).toEqual([
      "M0.0 90.0 L640.0 135.0 L640.0 180.0 L0.0 180.0 Z",
      "M0.0 0.0 L640.0 0.0 L640.0 135.0 L0.0 90.0 Z",
    ]);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["a", "b"]);
  });

  it("scales raw volumes to the largest day", () => {
    render(<StackedAreaChart {...props} normalized={false} seriesData={[day("2026-01-01", 1, 1), day("2026-01-02", 1, 3)]} />);
    expect(paths()[0]).toBe("M0.0 135.0 L640.0 135.0 L640.0 180.0 L0.0 180.0 Z");
  });

  it("draws a single day without dividing by zero", () => {
    render(<StackedAreaChart {...props} normalized seriesData={[day("2026-01-01", 1, 1)]} />);
    expect(paths().join()).not.toContain("NaN");
  });
});

it("LineChart draws an svg the PNG export can find", () => {
  const { container } = render(<LineChart points={[{ date: "2026-01-01", totalVolumeUsd: 5 }]} />);
  expect(container.querySelector("svg path")).not.toBeNull();
});
