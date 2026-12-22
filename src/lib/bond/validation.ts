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

export function checkBondAmount(kind: BondOperationKind, input: string, state: BondState): BondAmountCheck {
  const amount = parseAmount(input);
  if (amount === null) return { error: "invalid", dropsBelowMinimum: false };
  // Reject NaN, Infinity and -Infinity before any range comparison.
  if (!Number.isFinite(Number(amount))) return { error: "invalid", dropsBelowMinimum: false };
  if (amount === ZERO) return { error: "zero", dropsBelowMinimum: false };
  if (kind === "top-up") {
    return { error: amount > (parseAmount(MAX_TOP_UP) ?? ZERO) ? "tooLarge" : null, dropsBelowMinimum: false };
  }

  const value = Number(trimmed);

  if (!Number.isFinite(value)) {
    return { ok: false, error: "Amount must be a finite number." };
  }

  if (value <= 0) {
    return { ok: false, error: "Amount must be greater than zero." };
  }

  if (!AMOUNT_PATTERN.test(trimmed)) {
    return { ok: false, error: "Amount must have at most 7 decimal places." };
  }

  return { ok: true, amount: trimmed };
}

export type BondMaturityDateResult =
  | { ok: true; date: string }
  | { ok: false; error: string };

const MATURITY_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates a bond maturity date (YYYY-MM-DD).
 * Rejects unparseable dates, past dates, and dates that fall on a weekend,
 * since the bond adapter only settles on business days.
 */
export function validateBondMaturityDate(raw: string, now: Date = new Date()): BondMaturityDateResult {
  const trimmed = raw.trim();

  if (!MATURITY_DATE_PATTERN.test(trimmed)) {
    return { ok: false, error: "Maturity date must be in YYYY-MM-DD format." };
  }

  const [year, month, day] = trimmed.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  // Reject dates that roll over (e.g. 2025-02-30) or are otherwise invalid.
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { ok: false, error: `Maturity date ${trimmed} is not a valid date.` };
  }

  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (date.getTime() < today.getTime()) {
    return { ok: false, error: `Maturity date ${trimmed} must not be in the past.` };
  }

  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) {
    return { ok: false, error: `Maturity date ${trimmed} must be a business day (not a weekend).` };
  }

  return { ok: true, date: trimmed };
}
