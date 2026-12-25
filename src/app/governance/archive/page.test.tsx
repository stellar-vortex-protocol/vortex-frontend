import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import * as store from "@/lib/governanceStore";
import GovernanceArchivePage from "./page";

afterEach(() => vi.restoreAllMocks());

describe("GovernanceArchivePage", () => {
  it("shows every proposal when no filter is selected", async () => {
    const fetchSpy = vi.spyOn(store, "getGovernanceProposals");
    render(await GovernanceArchivePage({ searchParams: {} }));
    expect(screen.getByRole("heading", { name: "Governance Archive" })).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith({});
    for (const proposal of store.getGovernanceProposals()) {
      expect(screen.getByRole("link", { name: proposal.title })).toBeInTheDocument();
    }
  });

  it("requests only the filtered set from the data source", async () => {
    const fetchSpy = vi.spyOn(store, "getGovernanceProposals");
    render(await GovernanceArchivePage({ searchParams: { status: "passed", from: "2026-08-01", to: "2026-08-20" } }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith({
      status: "passed",
      from: "2026-08-01",
      to: "2026-08-20T23:59:59.999Z",
    });
    expect(screen.getByText("No proposals match the selected filters.")).toBeInTheDocument();
  });

  it("renders only proposals inside the date range", async () => {
    render(await GovernanceArchivePage({ searchParams: { from: "2026-08-01", to: "2026-08-20" } }));
    expect(screen.getByRole("link", { name: "Add Direct Soroban Pool Liquidity Routing" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Automated Solver Uptime Penalties/ })).not.toBeInTheDocument();
  });
});
