import { describe, expect, it, vi } from "vitest";
import { secureLogger } from "@/lib/secureLogging";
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

  it("returns 204 for garbage and oversized bodies", async () => {
    expect((await post("{nope")).status).toBe(204);
    expect((await post("x".repeat(100_000))).status).toBe(204);
  });

  describe("rejection logging", () => {
    const warnings = async (body: string) => {
      const warn = vi.spyOn(secureLogger, "warn").mockImplementation(() => {});
      const res = await post(body);
      const calls = warn.mock.calls.map((args) => [...args]);
      warn.mockRestore();
      expect(res.status).toBe(204);
      return calls;
    };

    it.each([
      ["too-large", "x".repeat(100_000)],
      ["invalid-json", "{nope"],
      ["empty-report", "[]"],
      ["invalid-shape", "null"],
      ["invalid-shape", '"text"'],
      ["missing-field", "{}"],
    ])("logs %s once", async (reason, body) => {
      expect(await warnings(body)).toEqual([["CSP report rejected", { reason }]]);
    });

    it("logs only the reason and redacted document URI for a missing field", async () => {
      const body = JSON.stringify({
        "csp-report": { "document-uri": "https://app.example/p?token=abc", "blocked-uri": "https://evil.example" },
      });
      expect(await warnings(body)).toEqual([
        ["CSP report rejected", { reason: "missing-field", documentUri: "https://app.example/p" }],
      ]);
    });

    it("logs an unreadable body", async () => {
      const warn = vi.spyOn(secureLogger, "warn").mockImplementation(() => {});
      const request = { text: () => Promise.reject(new Error("aborted")) } as unknown as Request;
      expect((await POST(request)).status).toBe(204);
      expect(warn.mock.calls).toEqual([["CSP report rejected", { reason: "unreadable-body" }]]);
      warn.mockRestore();
    });

    it("does not log a rejection for a valid report", async () => {
      const calls = await warnings(JSON.stringify({ "csp-report": { "violated-directive": "script-src" } }));
      expect(calls.map(([message]) => message)).toEqual(["CSP violation"]);
    });
  });
});
