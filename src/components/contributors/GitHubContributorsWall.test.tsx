import { render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { GitHubContributorsWall } from "./GitHubContributorsWall";

describe("GitHubContributorsWall", () => {
  it("shows its error state when the contributors API returns a non-2xx response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "unavailable" }), { status: 502 }),
      ),
    );

    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <GitHubContributorsWall />
      </SWRConfig>,
    );

    expect(
      await screen.findByText("GitHub contributor data is unavailable right now. Please try again later."),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
