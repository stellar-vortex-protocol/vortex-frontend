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

export interface BondValidationErrors {
  amount?: string;
  duration?: string;
  maturity?: string;
}

export interface BondValidationParams {
  amount: number;
  duration: number;
  maturity: number;
}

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
  if (trimmed.length === 0) {
    return { ok: false, error: "Amount is required." };
  }

if (trimmed === "") {
    return { ok: false, error: "Enter an amount." };
  }
  if (!AMOUNT_PATTERN.test(trimmed)) {
    return { ok: false, error: "Amount must be a decimal number with at most 7 decimal places." };
  }

export function validateBondParams(
  params: BondValidationParams,
  now: number = Date.now(),
): BondValidationErrors {
  const errors: BondValidationErrors = {};

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    errors.amount = "Amount must be a positive number";
  }

  if (!Number.isFinite(params.duration) || params.duration <= 0) {
    errors.duration = "Duration must be a positive number";
  }

if (!Number.isFinite(params.maturity) || params.maturity <= 0) {
    errors.maturity = "Maturity must be a positive timestamp";
  } else if (params.maturity <= now) {
    errors.maturity = "Maturity date must be in the future";
  }

  return errors;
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
