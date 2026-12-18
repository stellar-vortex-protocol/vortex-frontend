/**
 * Validation helpers for solver bond operations.
 * Amounts are decimal strings in USDC with up to 7 decimal places.
 */

export type BondValidationResult =
  | { ok: true; amount: string }
  | { ok: false; error: string };

export type BondAmountError = "invalid" | "notFinite" | "zero" | "tooLarge" | "exceedsAvailable";

/**
 * Validates a bond top-up or withdrawal amount.
 * Rejects non-finite values as well as zero and negative amounts.
 */
export function validateBondAmount(raw: string): BondValidationResult {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return { ok: false, error: "Amount is required." };
  }

  if (!AMOUNT_PATTERN.test(trimmed)) {
    return { ok: false, error: "Amount must be a decimal number with at most 7 decimal places." };
  }

  const value = Number(trimmed);

  if (!Number.isFinite(value)) {
    return { ok: false, error: "Amount must be a finite number." };
  }

  if (value <= 0) {
    return { ok: false, error: "Amount must be greater than zero." };
  }

  return { ok: true, amount: trimmed };
}

export function checkBondAmount(kind: BondOperationKind, input: string, state: BondState): BondAmountCheck {
  const amount = parseAmount(input);
  if (amount === null) return { error: "invalid", dropsBelowMinimum: false };
  // Reject NaN, Infinity and -Infinity before any range comparison.
  if (!Number.isFinite(Number(amount))) return { error: "invalid", dropsBelowMinimum: false };
  if (amount === ZERO) return { error: "zero", dropsBelowMinimum: false };
  if (amount < ZERO) return { error: "invalid", dropsBelowMinimum: false };
  if (kind === "top-up") {
    return { error: amount > (parseAmount(MAX_TOP_UP) ?? ZERO) ? "tooLarge" : null, dropsBelowMinimum: false };
  }
}
