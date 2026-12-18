import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getBond = vi.fn();

vi.mock("@/lib/bond/adapter", () => ({
  getBondAdapter: () => ({
    requiresSignature: false,
    getBond,
    build: vi.fn(),
    submit: vi.fn(),
  }),
}));

vi.mock("@/lib/wallet", () => ({
  walletAdapter: { signTransaction: vi.fn() },
}));

vi.mock("@/store/wallet", () => ({
  useWalletStore: (selector: (s: any) => unknown) =>
    selector({
      address: "GADDRTESTADDRESS000000000000000000000000000000000000",
      connect: vi.fn(),
      networkMismatch: false,
      network: "TESTNET",
    }),
}));

vi.mock("@/hooks/useLiveRelativeTime", () => ({
  useLiveRelativeTime: () => 1_700_000_000_000,
}));

vi.mock("@/lib/i18n/I18nProvider", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/components/Nav", () => ({ Nav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/store/toast", () => ({
  useToastStore: { getState: () => ({ addToast: vi.fn() }) },
}));

import BondManagePageClient from "./BondManagePageClient";

describe("BondManagePageClient", () => {
  beforeEach(() => {
    getBond.mockReset();
  });

  it("fetches the bond once per address mount", async () => {
    getBond.mockResolvedValue({
      status: "active",
      address: "GADDRTESTADDRESS000000000000000000000000000000000000",
      bond: "250",
      locked: "40",
      available: "210",
      minimumBond: "50",
      cooldownSeconds: 900,
      pendingWithdrawals: [],
    });

    render(<BondManagePageClient />);

    await waitFor(() => expect(getBond).toHaveBeenCalledTimes(1));
    // Give any state-update-driven refetch a chance to surface.
    await new Promise((r) => setTimeout(r, 50));

    expect(getBond).toHaveBeenCalledTimes(1);
    expect(getBond).toHaveBeenCalledWith("GADDRTESTADDRESS000000000000000000000000000000000000");
  });
});
