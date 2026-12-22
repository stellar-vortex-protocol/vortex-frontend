import { describe, expect, it } from "vitest";
import { validateBondAmount, validateBondMaturity } from "./validation";

describe("validateBondAmount", () => {
  it("accepts a positive amount", () => {
    expect(validateBondAmount("5")).toEqual({ ok: true, amount: "5" });
  });

  it("rejects non-finite amounts", () => {
    expect(validateBondAmount("NaN").ok).toBe(false);
    expect(validateBondAmount("Infinity").ok).toBe(false);
    expect(validateBondAmount("-Infinity").ok).toBe(false);
  });

  it("rejects zero", () => {
    expect(validateBondAmount("0").ok).toBe(false);
  });

  it("rejects negative amounts", () => {
    expect(validateBondAmount("-1").ok).toBe(false);
    expect(validateBondAmount("-5").ok).toBe(false);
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
