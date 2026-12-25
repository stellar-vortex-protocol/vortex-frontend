import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BondLookupResult, BondState } from "@/lib/bond/types";

import BondManagePageClient from "./BondManagePageClient";

const { adapter, wallet } = vi.hoisted(() => ({
  adapter: { requiresSignature: false, getBond: vi.fn(), build: vi.fn(), submit: vi.fn() },
  wallet: { address: "GSOLVER", networkMismatch: false, network: "TESTNET", connect: vi.fn() },
}));

vi.mock("@/lib/bond/adapter", () => ({ getBondAdapter: () => adapter }));
vi.mock("@/lib/wallet", () => ({ walletAdapter: { signTransaction: vi.fn() } }));
vi.mock("@/lib/wallet/assertWalletReady", () => ({ checkOriginTrusted: vi.fn() }));
vi.mock("@/store/wallet", () => ({
  useWalletStore: Object.assign((select: (s: typeof wallet) => unknown) => select(wallet), {
    getState: () => wallet,
  }),
}));
}));
vi.mock("@/store/toast", () => ({ useToastStore: { getState: () => ({ addToast: vi.fn() }) } }));
vi.mock("@/components/Nav", () => ({ Nav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));

import BondManagePageClient from "./BondManagePageClient";

const bond: BondState = {
  status: "active",
  address: "GSOLVER",
  bond: "250",
  locked: "40",
  available: "210",
  minimumBond: "50",
  cooldownSeconds: 900,
  pendingWithdrawals: [],
};
const found: BondLookupResult = { status: "found", bond };

function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <BondManagePageClient />
    </SWRConfig>,
  );
}

describe("BondManagePageClient", () => {
  beforeEach(() => {
adapter.getBond.mockReset();
    adapter.build.mockReset();
    adapter.submit.mockReset();
  });

  it("renders the bond when the lookup finds one", async () => {
    adapter.getBond.mockResolvedValue(found);
    renderPage();
    expect(await screen.findByText("250 USDC")).toBeInTheDocument();
  });

it("says there is no bond, without an error, when the lookup finds none", async () => {
    adapter.getBond.mockResolvedValue({ status: "none" });
    renderPage();
    expect(await screen.findByText(/no solver bond yet/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows an error panel with a retry action when the adapter read rejects", async () => {
    adapter.getBond.mockRejectedValueOnce(new Error("rpc unavailable"));

  it("shows an error panel on a failed lookup and recovers on retry", async () => {
    adapter.getBond.mockResolvedValueOnce({ status: "error", reason: "rpc unavailable" }).mockResolvedValue(found);
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your bond");
    expect(screen.queryByText(/no solver bond yet/)).not.toBeInTheDocument();

expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
    // No bond stats / forms should be rendered when the read failed.
    expect(screen.queryByText("bond.stat.bond")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

it("retries the adapter read and renders the bond state on success", async () => {
    adapter.getBond
      .mockRejectedValueOnce(new Error("rpc unavailable"))
      .mockResolvedValueOnce({
        status: "found",
        bond: {
          status: "active",
          address: "GABC123",
          bond: "250",
          locked: "40",
          available: "210",
          minimumBond: "50",
          cooldownSeconds: 900,
          pendingWithdrawals: [],
        },
      });
    expect(await screen.findByText("250 USDC")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the updated bond after a top-up", async () => {
    adapter.getBond.mockResolvedValueOnce(found).mockResolvedValue({ status: "found", bond: { ...bond, bond: "260" } });
    adapter.build.mockResolvedValue({ operationId: "op-1", unsignedXdr: "" });
    adapter.submit.mockResolvedValue({ ...bond, bond: "260" });
    renderPage();
    await screen.findByText("250 USDC");

    await userEvent.type(screen.getAllByRole("textbox")[0]!, "10{Enter}");

await waitFor(() => {
      expect(adapter.getBond).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await screen.findByText("250 USDC")).toBeInTheDocument();
    expect(await screen.findByText("260 USDC")).toBeInTheDocument();
    expect(adapter.build).toHaveBeenCalledWith("GSOLVER", "top-up", "10");
  });
});
