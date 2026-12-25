import { formatAmount, parseAmountToStroops, ZERO } from "@/lib/decimal";
import type { BondLookupResult, BondOperationKind, BondState } from "./types";

export type BondReadResult =
  | { ok: true; bond: BondState }
  | { ok: false; account: string; error: string };

export function isBondReadFailure(
  result: BondReadResult,
): result is { ok: false; account: string; error: string } {
  return result.ok === false;
}

export type BondStatus = "active" | "inactive" | "invalid";

export type BondStatusReason = "zero-balance" | "invalid-balance" | null;

export type BondStatusResult = {
  status: BondStatus;
  reason: BondStatusReason;
};

/**
 * Derives the solver's bond status from the posted bond amount.
 * Zero maps to the existing inactive state; negative or non-finite amounts are invalid.
 */
export function deriveBondStatus(bond: string): BondStatusResult {
  const amount = parseAmountToStroops(bond);
  if (amount === null) return { status: "invalid", reason: "invalid-balance" };
  if (amount === ZERO) return { status: "inactive", reason: "zero-balance" };
  return { status: "active", reason: null };
}

/** The bond from a lookup, or null when there is none or it could not be read. */
export function bondFromLookup(result: BondLookupResult | undefined): BondState | null {
  return result?.status === "found" ? result.bond : null;
}

/**
 * Throws on an `error` lookup. SWR fetchers use this so a failed poll is
 * retried and the last good bond stays on screen.
 */
export function assertBondLookup(result: BondLookupResult): Exclude<BondLookupResult, { status: "error" }> {
  if (result.status === "error") throw new Error(result.reason);
  return result;
}

/** Expected state after an operation; used for optimistic updates and the mock adapter. */
export function applyBondOperation(state: BondState, kind: BondOperationKind, amount: string): BondState {
  const delta = parseAmountToStroops(amount) ?? ZERO;
  const available = parseAmountToStroops(state.available) ?? ZERO;
  if (kind === "top-up") {
    return {
      ...state,
      bond: formatAmount((parseAmountToStroops(state.bond) ?? ZERO) + delta),
      available: formatAmount(available + delta),
    };
  }
  if (delta > available) throw new Error("Withdrawal exceeds available bond.");
  const now = Date.now();
  return {
    ...state,
    available: formatAmount(available - delta),
    pendingWithdrawals: [
      ...state.pendingWithdrawals,
      {
        id: `wd-${now}`,
        amount,
        requestedAt: new Date(now).toISOString(),
        availableAt: new Date(now + state.cooldownSeconds * 1000).toISOString(),
      },
    ],
  };
}
