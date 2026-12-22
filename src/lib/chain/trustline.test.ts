import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Token } from "@/lib/types";
import { clearTrustlineAccountCache, getTrustline, getTrustlineSnapshot } from "./trustline";

const usdc = { symbol: "USDC", issuer: "GISSUER", contract: "CUSDC" } as Token;

function horizonWith(limit: string | undefined): typeof fetch {
  const line = { asset_code: "USDC", asset_issuer: "GISSUER", balance: "5.0000000", ...(limit === undefined ? {} : { limit }) };
  return vi.fn(async () => new Response(JSON.stringify({ balances: [line] }))) as unknown as typeof fetch;
}

describe("trustline limit", () => {
  beforeEach(() => clearTrustlineAccountCache());

  it.each(["0", "0.0000000"])("treats a limit of %s as a missing trustline", async (limit) => {
    const fetchImpl = horizonWith(limit);
    expect(await getTrustline("GACCOUNT", usdc, fetchImpl)).toBe("missing");
    expect(await getTrustlineSnapshot("GACCOUNT", usdc, fetchImpl)).toEqual({ state: "missing", balance: null });
  });

  it.each(["100.0000000", "0.0000001", "", "abc", undefined])("keeps accepting a limit of %s", async (limit) => {
    const fetchImpl = horizonWith(limit);
    expect(await getTrustline("GACCOUNT", usdc, fetchImpl)).toBe("exists");
    expect(await getTrustlineSnapshot("GACCOUNT", usdc, fetchImpl)).toEqual({ state: "exists", balance: "5.0000000" });
  });
});
