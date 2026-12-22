import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { SolverOnboardingChecklist } from "./SolverOnboardingChecklist";

describe("SolverOnboardingChecklist", () => {
  beforeEach(() => localStorage.clear());

  it("shows the reason next to the step whose check failed", () => {
    render(
      <SolverOnboardingChecklist alreadyRegistered={false} stepErrors={{ bond: new Error("Relay returned 503") }} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Could not check this step: Relay returned 503");
    expect(alert.parentElement).toHaveTextContent("solve.onboarding.bondTitle");
  });

  it("shows no error when every check succeeded", () => {
    render(<SolverOnboardingChecklist alreadyRegistered={false} stepErrors={{ bond: undefined }} />);
    expect(screen.getAllByRole("heading", { level: 4 })).toHaveLength(3);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
