import { afterEach, describe, expect, it, vi } from "vitest";
import { horizonProvider } from "./horizon";

const HASH = "a".repeat(64);

function stubFetch(response: Response) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
}

describe("horizonProvider.getTransaction", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects with the URL and parse error when a 200 body is not JSON", async () => {
    stubFetch(new Response("<html>oops</html>", { status: 200 }));
    const error = await horizonProvider.getTransaction(HASH).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(`/transactions/${HASH}`);
    expect((error as Error).message).toMatch(/malformed JSON.*Unexpected token/);
  });

  it("still reports a 404 as not-found", async () => {
    stubFetch(new Response("", { status: 404 }));
    await expect(horizonProvider.getTransaction(HASH)).resolves.toEqual({ state: "not-found" });
  });

  it("still parses a valid transaction", async () => {
    stubFetch(new Response(JSON.stringify({ successful: true, ledger: 7 }), { status: 200 }));
    await expect(horizonProvider.getTransaction(HASH)).resolves.toMatchObject({ state: "confirmed", ledger: 7 });
  });
});
