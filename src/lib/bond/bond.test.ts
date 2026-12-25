import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatAmount, parseAmountToStroops } from "@/lib/decimal";
import { httpBondAdapter, mockBondAdapter } from "./adapter";
import { applyBondOperation, assertBondLookup, bondFromLookup, isBondReadFailure } from "./state";
import { bondFeatureMode } from "./flag";
import { checkBondAmount, thresholdStatus } from "./validation";
import type { BondAdapter, BondState } from "./types";
import { getBondState } from "./adapter";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch }));

const state: BondState = {
  status: "active",
  address: "G",
  bond: "100",
  locked: "20",
  available: "80",
  minimumBond: "50",
  cooldownSeconds: 60,
  pendingWithdrawals: [],
};

describe("decimal", () => {
  it("parses and formats without float drift", () => {
    expect(formatAmount(parseAmountToStroops("0.1")! + parseAmountToStroops("0.2")!)).toBe("0.3");
    expect(parseAmountToStroops("1.12345678")).toBeNull();
    expect(parseAmountToStroops("-1")).toBeNull();
    expect(parseAmountToStroops("abc")).toBeNull();
  });
});

describe("getBond", () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  it("returns `found` with the bond", async () => {
    apiFetch.mockResolvedValue(state);
    const result = await httpBondAdapter.getBond("G/1");
    expect(apiFetch).toHaveBeenCalledWith("/solvers/G%2F1/bond");
    expect(result).toEqual({ status: "found", bond: state });
    expect(bondFromLookup(result)).toBe(state);
    expect(assertBondLookup(result)).toBe(result);
  });

  it("returns `none` when the API answers 404", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    const result = await httpBondAdapter.getBond("G");
    expect(result).toEqual({ status: "none" });
    expect(bondFromLookup(result)).toBeNull();
    expect(assertBondLookup(result)).toBe(result);
  });

  it.each([
    ["a server error", Object.assign(new Error("rpc unavailable"), { status: 503 }), "rpc unavailable"],
    ["a network error", new TypeError("Failed to fetch"), "Failed to fetch"],
    ["a non-Error rejection", "boom", "Bond lookup failed."],
  ])("returns `error` with a reason for %s", async (_name, rejection, reason) => {
    apiFetch.mockRejectedValue(rejection);
    const result = await httpBondAdapter.getBond("G");
    expect(result).toEqual({ status: "error", reason });
    expect(bondFromLookup(result)).toBeNull();
    expect(() => assertBondLookup(result)).toThrow(reason);
  });

  it("uses the same result type in the mock adapter", async () => {
    expect(await mockBondAdapter.getBond("G")).toMatchObject({ status: "found", bond: { address: "G" } });
  });
});

describe("checkBondAmount", () => {
  it("rejects malformed, zero and oversized amounts", () => {
    expect(checkBondAmount("top-up", "1e3", state).error).toBe("invalid");
    expect(checkBondAmount("top-up", "0", state).error).toBe("zero");
    expect(checkBondAmount("top-up", "1000001", state).error).toBe("tooLarge");
    expect(checkBondAmount("withdrawal", "80.0000001", state).error).toBe("exceedsAvailable");
  });

  it("rejects non-finite amounts with the out-of-range error kind", () => {
    for (const input of ["NaN", "Infinity", "-Infinity"]) {
      expect(checkBondAmount("top-up", input, state).error).toBe("invalid");
      expect(checkBondAmount("withdrawal", input, state).error).toBe("invalid");
    }
  });

  it("flags withdrawals that drop the bond below the minimum", () => {
    expect(checkBondAmount("withdrawal", "50", state).dropsBelowMinimum).toBe(false);
    expect(checkBondAmount("withdrawal", "50.0000001", state).dropsBelowMinimum).toBe(true);
  });
});

describe("bond state", () => {
  it("applies operations and derives threshold status", () => {
    const toppedUp = applyBondOperation(state, "top-up", "5");
    expect(toppedUp.bond).toBe("105");
    const withdrawn = applyBondOperation(state, "withdrawal", "60");
    expect(withdrawn.available).toBe("20");
    expect(withdrawn.pendingWithdrawals).toHaveLength(1);
    expect(thresholdStatus(withdrawn)).toBe("below-min");
    expect(thresholdStatus(state)).toBe("ok");
  });

  it("reads the feature flag", () => {
    expect(bondFeatureMode(undefined)).toBe("off");
    expect(bondFeatureMode("mock")).toBe("mock");
    expect(bondFeatureMode("1")).toBe("live");
  });
});

describe("getBondState", () => {
  it("distinguishes an adapter read failure from an empty bond", async () => {
    const adapter: BondAdapter = {
      requiresSignature: false,
      getBond: vi.fn().mockRejectedValue(new Error("rpc unavailable")),
      build: vi.fn(),
      submit: vi.fn(),
    };

    const result = await getBondState("GABC123", adapter);

    expect(result.ok).toBe(false);
    expect(isBondReadFailure(result)).toBe(true);
    if (!result.ok) {
      expect(result.account).toBe("GABC123");
      expect(result.error).toContain("rpc unavailable");
    }
    // A read failure must not be mistaken for an empty/no-bond state.
    expect(result).not.toMatchObject({ ok: true, bond: { bond: "0" } });
    expect("bond" in result).toBe(false);
  });
});
