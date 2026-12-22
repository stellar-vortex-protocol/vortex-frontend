/**
 * Validation helpers for solver bond operations.
 * Amounts are decimal strings in USDC with up to 7 decimal places.
 */
import { parseAmountToStroops, ZERO } from "@/lib/decimal";
import type { BondOperationKind, BondState } from "./types";

/** Upper bound for a single top-up, guarding against fat-finger inputs. */
export const MAX_TOP_UP = "1000000";

const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;

export type BondValidationResult =
  | { ok: true; amount: string }
  | { ok: false; error: string };

export type BondAmountError = "invalid" | "notFinite" | "zero" | "tooLarge" | "exceedsAvailable";

export type BondAmountCheck = {
  error: BondAmountError | null;
  /** Withdrawal would leave the bond under the minimum (solver becomes inactive). */
  dropsBelowMinimum: boolean;
};

/**
 * Validates a bond top-up or withdrawal amount.
 * Rejects non-finite values as well as zero and negative amounts.
 */
export function validateBondAmount(raw: string): BondValidationResult {
  const trimmed = raw.trim();

  if (trimmed === "") {
    return { ok: false, error: "Enter an amount." };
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

export function checkBondAmount(kind: BondOperationKind, input: string, state: BondState): BondAmountCheck {
  // Also rejects NaN, Infinity, signs and exponents: only plain decimals parse.
  const amount = parseAmountToStroops(input);
  if (amount === null) return { error: "invalid", dropsBelowMinimum: false };
  if (amount === ZERO) return { error: "zero", dropsBelowMinimum: false };
  if (kind === "top-up") {
    return { error: amount > (parseAmountToStroops(MAX_TOP_UP) ?? ZERO) ? "tooLarge" : null, dropsBelowMinimum: false };
  }
  const available = parseAmountToStroops(state.available) ?? ZERO;
  if (amount > available) return { error: "exceedsAvailable", dropsBelowMinimum: false };
  const remaining = (parseAmountToStroops(state.bond) ?? ZERO) - pendingTotal(state) - amount;
  return { error: null, dropsBelowMinimum: remaining < (parseAmountToStroops(state.minimumBond) ?? ZERO) };
}

function pendingTotal(state: BondState): bigint {
  return state.pendingWithdrawals.reduce((sum, w) => sum + (parseAmountToStroops(w.amount) ?? ZERO), ZERO);
}

/** `ok` when the effective bond (bond − pending withdrawals) meets the minimum. */
export function thresholdStatus(state: BondState): "ok" | "below-min" {
  const effective = (parseAmountToStroops(state.bond) ?? ZERO) - pendingTotal(state);
  return effective >= (parseAmountToStroops(state.minimumBond) ?? ZERO) ? "ok" : "below-min";
}
