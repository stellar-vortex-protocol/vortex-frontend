import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("getContractSpec", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SETTLEMENT_CONTRACT", "CSETTLEMENT");
    vi.stubEnv("NEXT_PUBLIC_SOLVER_REGISTRY_CONTRACT", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns the same object on repeated calls without rescanning the specs", async () => {
    const { contractSpecs, getContractSpec, settlementSpec } = await import("./index");
    const first = getContractSpec("CSETTLEMENT");
    expect(first).toBe(settlementSpec);

    const scan = vi.spyOn(contractSpecs, Symbol.iterator);
    expect(getContractSpec("CSETTLEMENT")).toBe(first);
    expect(scan).not.toHaveBeenCalled();
  });

  it("returns undefined for unknown ids and never matches an unconfigured contract", async () => {
    const { getContractSpec } = await import("./index");
    expect(getContractSpec("CUNKNOWN")).toBeUndefined();
    expect(getContractSpec("")).toBeUndefined();
  });

  it("freezes the shared spec so callers cannot mutate it", async () => {
    const { settlementSpec } = await import("./index");
    expect(Object.isFrozen(settlementSpec)).toBe(true);
    expect(() => settlementSpec.functions["settle"]!.push("extra")).toThrow(TypeError);
    expect(() => Object.assign(settlementSpec.functions, { evil: [] })).toThrow(TypeError);
  });
});
