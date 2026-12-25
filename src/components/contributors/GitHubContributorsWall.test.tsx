import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { normalizeContributors, paginateContributors } from "@/lib/contributors";
import { GitHubContributorsWall } from "./GitHubContributorsWall";

const contributors = normalizeContributors(
  Array.from({ length: 30 }, (_, i) => ({ login: `user${i + 1}`, contributions: 1 })),
);

const fetchMock = vi.fn(async (input: string) => {
  const params = new URL(input, "http://localhost").searchParams;
  return Response.json(
    paginateContributors({ contributors, source: "live" }, params.get("page"), params.get("per_page")),
  );
});

function renderWall() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <GitHubContributorsWall />
    </SWRConfig>,
  );
}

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

describe("GitHubContributorsWall pagination", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("requests one page at a time and renders controls from the metadata", async () => {
    const user = userEvent.setup();
    renderWall();

    expect(await screen.findByText("user1")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(24);
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("user25")).toBeInTheDocument();
    expect(screen.queryByText("user1")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/contributors?page=1&per_page=24",
      "/api/contributors?page=2&per_page=24",
    ]);
  });

  it("shows the error state for a failed page and lets the user go back", async () => {
    const user = userEvent.setup();
    renderWall();
    await screen.findByText("user1");

    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 502 }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText(/unavailable right now/)).toBeInTheDocument();
    expect(screen.queryByText("user1")).not.toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("user1")).toBeInTheDocument();
  });

  it("hides the controls when everything fits on one page", async () => {
    fetchMock.mockImplementationOnce(async () =>
      Response.json(paginateContributors({ contributors: contributors.slice(0, 3), source: "live" }, "1", "24")),
    );
    renderWall();
    expect(await screen.findByText("user3")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
