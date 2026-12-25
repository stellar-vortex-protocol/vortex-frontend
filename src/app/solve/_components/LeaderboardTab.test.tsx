import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "@/lib/i18n/I18nProvider";

vi.mock("@/hooks/useSolvers", () => ({ useSolvers: () => ({ solvers: [], isLoading: false, error: undefined }) }));

import { LeaderboardTab } from "./LeaderboardTab";

describe("LeaderboardTab sort buttons", () => {
  it("names each button after its action and exposes the current direction", async () => {
    const user = userEvent.setup();
    render(<LeaderboardTab />);
    expect(screen.getByRole("group", { name: "Sort solvers" })).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Sort by Name",
      "Sort by Volume, currently descending",
      "Sort by Fills",
      "Sort by Success %",
    ]);

    await user.click(screen.getByRole("button", { name: "Sort by Volume, currently descending" }));
    expect(screen.getByRole("button", { name: "Sort by Volume, currently ascending" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("localises the names", () => {
    render(
      <I18nProvider locale="es">
        <LeaderboardTab />
      </I18nProvider>,
    );
    expect(screen.getByRole("button", { name: "Ordenar por Nombre" })).toBeInTheDocument();
  });
});
