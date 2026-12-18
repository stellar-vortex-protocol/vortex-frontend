import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BondManagePageClient from "./BondManagePageClient";

const getBond = vi.fn();
const mockAdapter = {
  requiresSignature: false,
  getBond,
  build: vi.fn(),
  submit: vi.fn(),
};

vi.mock("@/lib/bond/adapter", () => ({
  getBondAdapter: () => mockAdapter,
}));

vi.mock("@/store/wallet", () => ({
  useWalletStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      address: "GABC123",
      connect: vi.fn(),
      networkMismatch: false,
    }),
}));

describe("BondManagePageClient", () => {
  beforeEach(() => {
    getBond.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("shows an error panel with a retry action when the adapter read rejects", async () => {
    getBond.mockRejectedValueOnce(new Error("rpc unavailable"));

    render(<BondManagePageClient />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    // No bond stats / forms should be rendered when the read failed.
    expect(screen.queryByText("bond.stat.bond")).not.toBeInTheDocument();
  });

  it("retries the adapter read and renders the bond state on success", async () => {
    getBond
      .mockRejectedValueOnce(new Error("rpc unavailable"))
      .mockResolvedValueOnce({
        status: "active",
        address: "GABC123",
        bond: "250",
        locked: "40",
        available: "210",
        minimumBond: "50",
        cooldownSeconds: 900,
        pendingWithdrawals: [],
      });

    render(<BondManagePageClient />);

    const retry = await screen.findByRole("button", { name: /retry/i });
    await userEvent.click(retry);

    await waitFor(() => {
      expect(getBond).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await screen.findByText("250 USDC")).toBeInTheDocument();
  });
});
