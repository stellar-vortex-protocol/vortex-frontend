import { describe, expect, it } from "vitest";
import { validateBondAmount } from "./validation";

describe("validateBondAmount", () => {
  it("accepts a positive amount", () => {
    expect(validateBondAmount(5)).toEqual({ ok: true, amount: 5 });
  });

  it("accepts a positive decimal string amount", () => {
    expect(validateBondAmount("5")).toEqual({ ok: true, amount: 5 });
    expect(validateBondAmount("0.5")).toEqual({ ok: true, amount: 0.5 });
  });

  it("rejects non-finite amounts", () => {
    expect(validateBondAmount(NaN).ok).toBe(false);
    expect(validateBondAmount(Infinity).ok).toBe(false);
    expect(validateBondAmount(-Infinity).ok).toBe(false);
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
  });

  it("rejects empty amounts", () => {
    expect(validateBondAmount("").ok).toBe(false);
  });

  it("rejects malformed amounts", () => {
    expect(validateBondAmount("abc").ok).toBe(false);
    expect(validateBondAmount("1.2.3").ok).toBe(false);
  });
});