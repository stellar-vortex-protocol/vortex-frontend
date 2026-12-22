import { describe, expect, it } from "vitest";
import { validateBondAmount, validateBondMaturity } from "./validation";

describe("validateBondAmount", () => {
  it("accepts a positive amount", () => {
    expect(validateBondAmount(5)).toEqual({ ok: true, amount: 5 });
  });

  it("rejects non-finite amounts", () => {
    expect(validateBondAmount(NaN).ok).toBe(false);
    expect(validateBondAmount(Infinity).ok).toBe(false);
    expect(validateBondAmount(-Infinity).ok).toBe(false);
  });

  it("rejects zero", () => {
    expect(validateBondAmount(0).ok).toBe(false);
  });

  it("rejects negative amounts", () => {
    expect(validateBondAmount(-1).ok).toBe(false);
    expect(validateBondAmount(-5).ok).toBe(false);
  });
});

describe("validateBondMaturity", () => {
  it("rejects a Saturday maturity date", () => {
    // 2030-06-01 is a Saturday
    const result = validateBondMaturity("2030-06-01");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("2030-06-01");
      expect(result.error.toLowerCase()).toContain("business day");
    }
  });

  it("rejects a Sunday maturity date", () => {
    // 2030-06-02 is a Sunday
    const result = validateBondMaturity("2030-06-02");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("2030-06-02");
      expect(result.error.toLowerCase()).toContain("business day");
    }
  });

  it("accepts a weekday maturity date", () => {
    // 2030-06-03 is a Monday
    expect(validateBondMaturity("2030-06-03").ok).toBe(true);
  });
});