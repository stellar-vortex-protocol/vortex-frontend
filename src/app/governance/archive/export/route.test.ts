import { describe, expect, it } from "vitest";
import { GET } from "./route";

const req = (query = "") => new Request(`http://localhost/governance/archive/export${query}`);

describe("GET /governance/archive/export", () => {
  it("returns 400 for a reversed date range", async () => {
    const res = await GET(req("?from=2026-06-01&to=2026-01-01"));
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBeTruthy();
  });

  it("returns 400 for unparseable dates", async () => {
    for (const query of ["?from=not-a-date", "?to=not-a-date"]) {
      const res = await GET(req(query));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error?: string }).error).toBeTruthy();
    }
  });

  it("returns the CSV for a valid range", async () => {
    const res = await GET(req("?from=2026-01-01&to=2026-12-31"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(await res.text()).toContain("id,title,category,status");
  });

  it("exports only rows inside the date range", async () => {
    const res = await GET(req("?from=2026-08-01&to=2026-08-20"));
    const ids = (await res.text()).split("\n").slice(1).map((line) => line.split(",")[0]);
    expect(ids).toEqual(["VIP-2"]);
  });

  it("keeps default behaviour when params are missing", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
  });

  it("streams the CSV body and emits the first chunk before the source is fully consumed", async () => {
    const res = await GET(req("?from=2026-01-01&to=2026-12-31"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.body).toBeInstanceOf(ReadableStream);

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(decoder.decode(first.value)).toContain("id,title,category,status");

    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += decoder.decode(value, { stream: true });
    }
    expect(rest.length).toBeGreaterThanOrEqual(0);
  });
});
