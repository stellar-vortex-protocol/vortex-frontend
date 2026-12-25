import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  __resetContributorsCache,
  getContributors,
  normalizeContributors,
  paginateContributors,
} from "@/lib/contributors";

function response(body: unknown, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

const good = [
  { login: "alice", contributions: 3, type: "User", avatar_url: "https://evil.test/x.png" },
  { login: "dependabot[bot]", contributions: 9, type: "Bot" },
  { login: "<script>", contributions: 1, type: "User" },
];

describe("contributors fetcher", () => {
  beforeEach(() => __resetContributorsCache());

  it("normalises, drops bots/invalid logins and ignores upstream URLs", () => {
    const out = normalizeContributors(good);
    expect(out).toEqual([
      {
        login: "alice",
        contributions: 3,
        avatarUrl: "https://avatars.githubusercontent.com/alice?s=160",
        profileUrl: "https://github.com/alice",
      },
    ]);
  });

  it("sends the optional server-side token", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(good));
    const res = await getContributors(fetchImpl, "tkn");
    expect(res.source).toBe("live");
    const init = fetchImpl.mock.calls[0]![1] as RequestInit & { headers: Record<string, string> };
    expect(init.headers["Authorization"]).toBe("Bearer tkn");
  });

  it("omits Authorization when no token is configured", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(good));
    await getContributors(fetchImpl, null);
    const init = fetchImpl.mock.calls[0]![1] as RequestInit & { headers: Record<string, string> };
    expect(init.headers["Authorization"]).toBeUndefined();
  });

  it("falls back to the bundled snapshot on a 403 rate limit", async () => {
    const res = await getContributors(vi.fn().mockResolvedValue(response({ message: "rate limit" }, 403)), null);
    expect(res.source).toBe("fallback");
    expect(res.contributors.length).toBeGreaterThan(0);
  });

  it("serves the last good list when a later fetch returns a malformed body", async () => {
    await getContributors(vi.fn().mockResolvedValue(response(good)), null);
    const res = await getContributors(vi.fn().mockResolvedValue(response("{not json")), null);
    expect(res.source).toBe("cache");
    expect(res.contributors[0]!.login).toBe("alice");
  });

  it("route GET returns only the requested page with pagination metadata", async () => {
    const users = Array.from({ length: 5 }, (_, i) => ({ login: `user${i + 1}`, contributions: 1, type: "User" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(users)));
    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost/api/contributors?page=2&per_page=2"));
    const body = await res.json();
    expect(body.contributors.map((c: { login: string }) => c.login)).toEqual(["user3", "user4"]);
    expect(body.pagination).toEqual({ page: 2, perPage: 2, total: 5, totalPages: 3 });
    vi.unstubAllGlobals();
  });

  it("clamps pages past the end and ignores invalid pagination values", () => {
    const contributors = normalizeContributors(
      Array.from({ length: 3 }, (_, i) => ({ login: `user${i + 1}`, contributions: 1 })),
    );
    const data = { contributors, source: "live" as const };
    expect(paginateContributors(data, "9", "2")).toMatchObject({
      contributors: [{ login: "user3" }],
      pagination: { page: 2, totalPages: 2 },
    });
    for (const bad of [null, "", "0", "-1", "1.5", "abc"]) {
      const out = paginateContributors(data, bad, bad);
      expect(out.contributors).toHaveLength(3);
      expect(out.pagination).toEqual({ page: 1, perPage: 100, total: 3, totalPages: 1 });
    }
    expect(paginateContributors(data, "1", "5000").pagination.perPage).toBe(100);
    expect(paginateContributors({ contributors: [], source: "live" }, "3", "2").pagination).toMatchObject({
      page: 1,
      totalPages: 1,
    });
  });

  it("route GET returns JSON with cache headers", async () => {
__resetContributorsCache();
    const fetchImpl = vi.fn().mockResolvedValue(response(good));
    vi.stubGlobal("fetch", fetchImpl);
    const { GET, __resetContributorsRouteCache } = await import("./route");
    __resetContributorsRouteCache();
    const res = await GET(new Request("http://localhost/api/contributors"));
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=3600");
    expect((await res.json()).contributors[0].login).toBe("alice");
    vi.unstubAllGlobals();
  });
it("caches the contributors response within TTL and refetches after expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    __resetContributorsCache();
    const fetchImpl = vi.fn().mockResolvedValue(response(good));
    vi.stubGlobal("fetch", fetchImpl);

    const { GET, __resetContributorsRouteCache } = await import("./route");
    __resetContributorsRouteCache();

    const res1 = await GET();
    expect((await res1.json()).source).toBe("live");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const res2 = await GET();
    expect((await res2.json()).source).toBe("live");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date("2026-01-01T02:00:01Z"));
    const res3 = await GET();
    expect((await res3.json()).source).toBe("live");
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("returns an empty list when GitHub successfully returns no contributors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([])));
    const { GET } = await import("./route");
    const res = await GET();

    expect(res.status).toBe(200);
    expect((await res.json()).contributors).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("returns 502 and logs the upstream status when GitHub rejects the request", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ message: "rate limit" }, 403)));
    const { GET } = await import("./route");
    const res = await GET();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(error).toHaveBeenCalledWith("GitHub contributors request failed", {
      status: 403,
      message: "rate limit",
    });
    error.mockRestore();
    vi.unstubAllGlobals();
  });
});
