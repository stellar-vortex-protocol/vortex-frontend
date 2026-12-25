/**
 * Assumed solver bond API contract (see docs/bond-management.md).
 * All amounts are decimal strings in USDC with up to 7 decimal places.
 */
export type PendingWithdrawal = {
  id: string;
  amount: string;
  requestedAt: string;
  /** ISO time the cooldown ends and funds can be claimed. */
  availableAt: string;
};

export type BondState = {
  /** Discriminant: whether the bond currently meets the minimum requirement. */
  status: "active" | "inactive";
  address: string;
  /** Total bond posted. */
  bond: string;
  /** Portion backing accepted-but-unsettled intents. */
  locked: string;
  /** bond − locked − pending withdrawals. */
  available: string;
  minimumBond: string;
  cooldownSeconds: number;
  pendingWithdrawals: PendingWithdrawal[];
};

/**
 * Outcome of reading a solver's bond. Separates "this solver has no bond" from
 * "the bond could not be read", so callers never mistake an outage for a
 * missing bond.
 */
export type BondLookupResult =
  | { status: "found"; bond: BondState }
  | { status: "none" }
  | { status: "error"; reason: string };

export type BondOperationKind = "top-up" | "withdrawal";

export type BuiltBondOperation = {
  operationId: string;
  unsignedXdr: string;
};

export type BondReadError = {
  kind: "bond-read-error";
  account: string;
  message: string;
  cause?: unknown;
};

export type BondAdapter = {
  /** False for the local mock, which has no real transaction to sign. */
  requiresSignature: boolean;
/** Never rejects: failures resolve to `{ status: "error" }`. */
  getBond: (address: string) => Promise<BondLookupResult>;
  build: (address: string, kind: BondOperationKind, amount: string) => Promise<BuiltBondOperation>;
  submit: (address: string, operationId: string, signedXdr: string) => Promise<BondState>;
};
