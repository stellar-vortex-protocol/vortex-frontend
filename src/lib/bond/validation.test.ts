import { describe, expect, it } from "vitest";
import { validateBondAmount, validateBondParams, validateBondMaturity } from "./validation";

describe("validateBondAmount", () => {
  it("accepts a positive amount", () => {
    expect(validateBondAmount("5")).toEqual({ ok: true, amount: "5" });
  });

  it("accepts a positive decimal string amount", () => {
    expect(validateBondAmount("5")).toEqual({ ok: true, amount: 5 });
    expect(validateBondAmount("0.5")).toEqual({ ok: true, amount: 0.5 });
  });

  it("rejects non-finite amounts", () => {
    expect(validateBondAmount("NaN").ok).toBe(false);
    expect(validateBondAmount("Infinity").ok).toBe(false);
    expect(validateBondAmount("-Infinity").ok).toBe(false);
  });

  it("rejects zero", () => {
expect(validateBondAmount(0).ok).toBe(false);
    expect(validateBondAmount("0").ok).toBe(false);
    expect(validateBondAmount("0.00").ok).toBe(false);
  });

  it("rejects negative amounts", () => {
expect(validateBondAmount(-1).ok).toBe(false);
    expect(validateBondAmount(-5).ok).toBe(false);
    expect(validateBondAmount("-1").ok).toBe(false);
    expect(validateBondAmount("-0.5").ok).toBe(false);
    expect(validateBondAmount("-5").ok).toBe(false);
  });

  it("rejects empty amounts", () => {
    expect(validateBondAmount("").ok).toBe(false);
  });

  it("rejects malformed amounts", () => {
    expect(validateBondAmount("abc").ok).toBe(false);
    expect(validateBondAmount("1.2.3").ok).toBe(false);
  });
});

describe("validateBondParams", () => {
  const now = 1_700_000_000_000;

  it("rejects a maturity date in the past", () => {
    const result = validateBondParams(
      { amount: 100, duration: 30, maturity: now - 1 },
      now,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("maturity");
    }
  });

  it("rejects a maturity date equal to the current timestamp", () => {
    const result = validateBondParams(
      { amount: 100, duration: 30, maturity: now },
      now,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("maturity");
    }
  });

  it("accepts a maturity date in the future", () => {
    const result = validateBondParams(
      { amount: 100, duration: 30, maturity: now + 1 },
      now,
    );
    expect(result.ok).toBe(true);
  });
});

describe("validateBondMaturity", () => {
  const now = 1_700_000_000_000;

  it("rejects a maturity equal to the current time", () => {
    const result = validateBondMaturity(now, now);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Maturity must be in the future.");
  });

  it("rejects a maturity in the past", () => {
    expect(validateBondMaturity(now - 1, now).ok).toBe(false);
  });

  it("accepts a maturity strictly in the future", () => {
    expect(validateBondMaturity(now + 1, now)).toEqual({ ok: true, maturity: now + 1 });
  });

  it("rejects non-finite maturities", () => {
    expect(validateBondMaturity(NaN, now).ok).toBe(false);
    expect(validateBondMaturity(Infinity, now).ok).toBe(false);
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