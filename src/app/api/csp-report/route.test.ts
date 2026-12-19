import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const post = (body: string) => POST(new Request("http://x/api/csp-report", { method: "POST", body }));

describe("POST /api/csp-report", () => {
  it("accepts the legacy format and redacts query strings", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post(
      JSON.stringify({ "csp-report": { "violated-directive": "script-src", "blocked-uri": "https://evil.example/a?token=abc" } }),
    );
    expect(res.status).toBe(204);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("token=abc");
    warn.mockRestore();
  });

  it("accepts Reporting API bodies", async () => {
    expect((await post(JSON.stringify([{ type: "csp-violation", body: { effectiveDirective: "img-src" } }]))).status).toBe(204);
  });

  it("returns 400 and warns for malformed JSON without logging the body", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post("{nope?token=secret");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid-json" });
    expect(warn).toHaveBeenCalledWith("CSP report rejected: invalid JSON");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    warn.mockRestore();
  });

  it("returns 400 and warns when the legacy report key is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post(JSON.stringify({ "document-uri": "https://example.test/?token=secret" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "missing-csp-report" });
    expect(warn).toHaveBeenCalledWith("CSP report rejected: missing csp-report object");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    warn.mockRestore();
  });

  it("returns 204 for oversized bodies", async () => {
    expect((await post("x".repeat(100_000))).status).toBe(204);
  });
});
