import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "./api";
import { HttpGovernanceApi } from "./governanceApi";

describe("HttpGovernanceApi", () => {
  it("list fetch does not request the body field", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce([]);
    const api = new HttpGovernanceApi();

    await api.listProposals({ status: "active" });

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const url = String(vi.mocked(apiFetch).mock.calls[0]?.[0]);
    expect(url).toContain("/api/governance/proposals");
    expect(url).toContain("fields=");
    expect(url).toContain("status=active");

    const fields = new URL(`https://example.test${url}`).searchParams.get("fields") ?? "";
    const requested = fields.split(",").map((s) => s.trim()).filter(Boolean);
    expect(requested.length).toBeGreaterThan(0);
    expect(requested).not.toContain("body");
    expect(requested).toContain("title");
    expect(requested).toContain("status");
  });
});
