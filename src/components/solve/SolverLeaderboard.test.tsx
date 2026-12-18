import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useSolvers", () => ({
  useSolvers: () => ({
    solvers: [
      { name: "Bravo", address: "GB", bondUsd: 1, fills: 1, failed: 0, volumeUsd: 100, avgFillTimeSeconds: 2, successRatePct: 100, chains: ["ethereum"], status: "active" },
      { name: "Alpha", address: "GA", bondUsd: 1, fills: 1, failed: 0, volumeUsd: 100, avgFillTimeSeconds: 1, successRatePct: 100, chains: ["ethereum"], status: "active" },
      { name: "Charlie", address: "GC", bondUsd: 1, fills: 1, failed: 0, volumeUsd: 50, avgFillTimeSeconds: 1, successRatePct: 100, chains: ["ethereum"], status: "active" },
    ],
    isLoading: false,
    error: undefined,
  }),
}));
vi.mock("@/hooks/useSolverIdentity", () => ({ useSolverIdentity: () => null }));
vi.mock("@/hooks/useColumnVisibility", () => ({
  useColumnVisibility: () => ({
    visibility: { rank: true, name: true, fills: true, volumeUsd: true, successRate: true, avgFillTimeSeconds: true, bondUsd: true },
    toggle: vi.fn(),
    isToggleable: () => true,
  }),
}));
vi.mock("@/hooks/useQueryState", () => ({
  useQueryState: () => ({ params: new URLSearchParams(), update: vi.fn() }),
}));
vi.mock("@/lib/i18n/I18nProvider", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  useLocale: () => "en",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={href} {...(props as Record<string, unknown>)}>{children}</a>
  ),
}));

import { SolverLeaderboard } from "./SolverLeaderboard";

describe("SolverLeaderboard", () => {
  it("shows display ranks matching sorted order including ties", () => {
    render(<SolverLeaderboard />);
    const rows = screen.getAllByRole("row");
    // header + 3 data rows
    expect(rows).toHaveLength(4);
    // Tied volume/fills/success: avgFillTime breaks tie (GA 1s before GB 2s).
    expect(rows[1]).toHaveTextContent("01");
    expect(rows[1]).toHaveTextContent("Alpha");
    expect(rows[2]).toHaveTextContent("02");
    expect(rows[2]).toHaveTextContent("Bravo");
    expect(rows[3]).toHaveTextContent("03");
    expect(rows[3]).toHaveTextContent("Charlie");
  });
});
