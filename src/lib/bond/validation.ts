/**
 * Validation helpers for solver bond operations.
 * Amounts are decimal strings in USDC with up to 7 decimal places.
 */
import { parseAmountToStroops, ZERO } from "@/lib/decimal";
import type { BondOperationKind, BondState } from "./types";

/** Upper bound for a single top-up, guarding against fat-finger inputs. */
export const MAX_TOP_UP = "1000000";

const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;

import { parseAmountToStroops, ZERO } from "@/lib/decimal";
import type { BondOperationKind, BondState } from "./types";

/** Upper bound for a single top-up, guarding against fat-finger inputs. */
export const MAX_TOP_UP = "1000000";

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

export type BondAmountCheck = {
  error: BondAmountError | null;
  /** Withdrawal would leave the bond under the minimum (solver becomes inactive). */
  dropsBelowMinimum: boolean;
};

function pendingTotal(state: BondState): bigint {
  return state.pendingWithdrawals.reduce((sum, w) => sum + (parseAmountToStroops(w.amount) ?? ZERO), ZERO);
}

/**
 * Validates a bond top-up or withdrawal amount.
 * Rejects malformed, non-finite and zero amounts.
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
const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;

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

export type BondMaturityValidationResult =
  | { ok: true; maturity: number }
  | { ok: false; error: string };

/**
 * Validates a bond maturity timestamp. The maturity must be strictly in the
 * future: a maturity equal to `now` is already expired on submission.
 */
export function validateBondMaturity(
  maturity: number,
  now: number = Date.now(),
): BondMaturityValidationResult {
  if (!Number.isFinite(maturity)) {
    return { ok: false, error: "Maturity must be a finite timestamp." };
  }

  if (maturity <= now) {
    return { ok: false, error: "Maturity must be in the future." };
  }

  return { ok: true, maturity };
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
