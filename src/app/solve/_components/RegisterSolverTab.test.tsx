import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegisterSolverTab } from "./RegisterSolverTab";

const { registerMock } = vi.hoisted(() => ({ registerMock: vi.fn() }));

vi.mock("@/hooks/useSolvers", () => ({ useSolvers: () => ({ solvers: [] }) }));
vi.mock("@/hooks/useSolverRegistration", () => ({
  useSolverRegistration: () => ({
    status: "idle",
    error: null,
    errorStep: null,
    register: registerMock,
    reset: vi.fn(),
  }),
}));
vi.mock("@/store/wallet", () => ({
  useWalletStore: (selector: (state: { address: string | null; networkMismatch: boolean }) => unknown) =>
    selector({ address: null, networkMismatch: false }),
}));
vi.mock("./SolverOnboardingChecklist", () => ({ SolverOnboardingChecklist: () => null }));

describe("RegisterSolverTab", () => {
  it("does not register a whitespace-only address and shows the required error", async () => {
    const user = userEvent.setup();
    render(<RegisterSolverTab />);

    const addressInput = screen.getByLabelText("solve.register.addressLabel");
    await user.type(addressInput, " ");
    await user.click(screen.getByRole("button"));

    expect(await screen.findByText("solve.register.validation.invalidAddress")).toBeInTheDocument();
    expect(addressInput).toHaveAttribute("aria-invalid", "true");
    expect(registerMock).not.toHaveBeenCalled();
  });
});
