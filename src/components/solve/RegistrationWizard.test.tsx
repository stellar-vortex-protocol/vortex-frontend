import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RegistrationWizard } from "./RegistrationWizard";

const ADDRESS = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

const wallet = { isConnected: true, address: ADDRESS, networkMismatch: false, connect: vi.fn() };
vi.mock("@/store/wallet", () => ({
  useWalletStore: (select: (s: typeof wallet) => unknown) => select(wallet),
}));
vi.mock("@/hooks/useSolverVerification", () => ({
  useSolverVerification: () => ({
    isLoading: false,
    error: null,
    verifySolver: () => ({ isVerified: false }),
  }),
}));

const next = () => fireEvent.click(screen.getByRole("button", { name: "solve.wizard.next" }));

async function openVerifyStep() {
  render(<RegistrationWizard />);
  await waitFor(() => {
    next();
    expect(screen.getByLabelText("Stellar Address")).toBeInTheDocument();
  });
  return screen.getByLabelText("Stellar Address");
}

describe("RegistrationWizard field errors", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ funded: true }))));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("links the error to an empty address and clears it once fixed", async () => {
    const input = await openVerifyStep();
    expect(input).not.toHaveAttribute("aria-invalid");

    next();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid Stellar address (starts with G).");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/^Enter a valid Stellar address \(starts with G\)\./);

    fireEvent.change(input, { target: { value: ADDRESS } });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("links the minimum bond error to the bond field", async () => {
    fireEvent.change(await openVerifyStep(), { target: { value: ADDRESS } });
    next();
    const bond = screen.getByLabelText("Bond Amount (USDC)");
    fireEvent.change(bond, { target: { value: "10" } });
    next();

    expect(bond).toHaveAttribute("aria-invalid", "true");
    expect(bond).toHaveAccessibleDescription(/^Minimum bond is 50 USDC\./);
  });
});
