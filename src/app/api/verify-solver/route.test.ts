import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A plain function (not a spy) in the module mock: a vi.fn that rejects is
// reported by vitest as a test error even when the route handles it.
const { safeFetchMock, state } = vi.hoisted(() => {
  const state: { fail: boolean; failKind: "transport" | "http-status" } = {
    fail: false,
    failKind: "transport",
  };
  return { state, safeFetchMock: vi.fn() };
});
vi.mock("@/lib/server/safeFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/safeFetch")>();
  return {
    ...actual,
    safeFetch: async (url: string) => {
      const result = await safeFetchMock(url);
      if (state.fail) {
        if (state.failKind === "http-status") {
          throw new actual.SafeFetchError("Upstream returned 404", "http-status");
        }
        throw new actual.SafeFetchError("blocked", "blocked-address");
      }
      return result;
    },
  };
});

const A = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

async function load() {
  vi.resetModules();
  return (await import("./route")).GET;
}

const req = (domain: string | null, ip = "1.1.1.1") =>
  new NextRequest(`http://localhost/api/verify-solver${domain === null ? "" : `?domain=${encodeURIComponent(domain)}`}`, {
    headers: { "x-forwarded-for": ip },
  });

const addrReq = (address: string | null, ip = "1.1.1.1") =>
  new NextRequest(
    `http://localhost/api/verify-solver${address === null ? "" : `?address=${encodeURIComponent(address)}`}`,
    { headers: { "x-forwarded-for": ip } },
  );

describe("GET /api/verify-solver", () => {
  beforeEach(() => {
    safeFetchMock.mockReset();
    state.fail = false;
    state.failKind = "transport";
  });

  it("rejects missing or unsafe domains without fetching", async () => {
    const GET = await load();
    for (const d of [null, "127.0.0.1", "localhost", "evil.example/path"]) {
      expect((await GET(req(d))).status).toBe(400);
    }
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it("rejects a missing address with 400 and an error body", async () => {
    const GET = await load();
    const res = await GET(addrReq(null));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toHaveProperty("error");
    expect(body).not.toHaveProperty("verdict");
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed address with 400 and an error body", async () => {
    const GET = await load();
    for (const bad of ["", "not-an-address", "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2", "0BRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H"]) {
      const res = await GET(addrReq(bad));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toHaveProperty("error");
      expect(body).not.toHaveProperty("verdict");
    }
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it("fetches the well-known stellar.toml and returns normalised, cached JSON", async () => {
    safeFetchMock.mockResolvedValue({ status: 200, body: `ACCOUNTS=["${A}"]\n[DOCUMENTATION]\nORG_NAME="Acme"`, finalUrl: "" });
    const GET = await load();
    const res = await GET(req("Acmé.Example"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=3600");
    expect(await res.json()).toEqual({
      domain: "xn--acm-dma.example",
      domainUnicode: "acmé.example",
      accounts: [A],
      orgName: "Acme",
      orgUrl: null,
    });
    expect(safeFetchMock).toHaveBeenCalledWith("https://xn--acm-dma.example/.well-known/stellar.toml");

    await GET(req("acmé.example"));
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 200 with an empty account list when the domain has no registered accounts", async () => {
    safeFetchMock.mockResolvedValue({ status: 200, body: 'ACCOUNTS = []', finalUrl: "" });
    const GET = await load();
    const res = await GET(req("empty.example"));

    expect(res.status).toBe(200);
    expect((await res.json()).accounts).toEqual([]);
  });

  it("returns the safe failure kind and logs the domain and cause", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    state.fail = true;
    const GET = await load();
    const res = await GET(req("acme.example"));

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "blocked-address" });
    expect(error).toHaveBeenCalledWith("verify-solver: stellar.toml fetch failed", {
      domain: "acme.example",
      code: "blocked-address",
      message: "blocked",
    });

    const cached = await GET(req("acme.example"));
    expect(cached.status).toBe(502);
    expect(await cached.json()).toEqual({ error: "blocked-address" });
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("returns 200 { valid: false } when the upstream returns an HTTP error (unregistered solver)", async () => {
    state.fail = true;
    state.failKind = "http-status";
    const GET = await load();
    const res = await GET(req("unregistered.example"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ valid: false });
  });

  it("logs console.error with solver address on transport failure", async () => {
    state.fail = true;
    state.failKind = "transport";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const GET = await load();
    await GET(req("fail.example"));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("transport failure"));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("fail.example"));
    errorSpy.mockRestore();
  });

  it("logs console.error on upstream HTTP error", async () => {
    state.fail = true;
    state.failKind = "http-status";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const GET = await load();
    await GET(req("notfound.example"));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("upstream HTTP error"));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("notfound.example"));
    errorSpy.mockRestore();
  });

  it("includes solver address in error log when address param is provided", async () => {
    state.fail = true;
    state.failKind = "transport";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const GET = await load();
    await GET(
      new NextRequest(
        `http://localhost/api/verify-solver?domain=fail.example&address=${encodeURIComponent(A)}`,
        { headers: { "x-forwarded-for": "1.1.1.1" } },
      ),
    );
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(A));
    errorSpy.mockRestore();
  });

  it("rate-limits uncached lookups per client IP", async () => {
    safeFetchMock.mockResolvedValue({ status: 200, body: "", finalUrl: "" });
    const GET = await load();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await GET(req(`d${i}.example`, "9.9.9.9"))).status);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
    expect((await GET(req("fresh.example", "8.8.8.8"))).status).toBe(200);
  });
});
