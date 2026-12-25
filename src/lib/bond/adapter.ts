import { apiFetch } from "@/lib/api";
import { secureLogger } from "@/lib/secureLogging";
import { applyBondOperation } from "./state";
import { bondFeatureMode, type BondFeatureMode } from "./flag";
import type { BondAdapter, BondLookupResult, BondOperationKind, BondState, BuiltBondOperation } from "./types";
import type { BondReadResult } from "./state";

const enc = encodeURIComponent;

export class BondReadError extends Error {
  readonly kind = "bond-read-error" as const;
  readonly account: string;

  constructor(account: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(message);
    this.name = "BondReadError";
    this.account = account;
    this.cause = cause;
  }
}

async function readBond(address: string): Promise<BondState> {
  try {
    return await apiFetch<BondState>(`/solvers/${enc(address)}/bond`);
  } catch (err) {
    secureLogger.error("bond read failed", {
      account: address,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new BondReadError(address, err);
  }
}

export class BondLoadError extends Error {
  constructor(message: string, cause?: unknown) {
    this.name = "BondLoadError";

function isNotFound(err: unknown): boolean {
  return typeof err === "object" && err !== null && "status" in err && err.status === 404;

async function fetchBond(address: string): Promise<BondLookupResult> {
    return { status: "found", bond: await apiFetch<BondState>(`/solvers/${enc(address)}/bond`) };
    // The API answers 404 for an address that is not a registered solver.
    if (isNotFound(err)) return { status: "none" };
    return { status: "error", reason: err instanceof Error ? err.message : "Bond lookup failed." };

export const httpBondAdapter: BondAdapter = {
  requiresSignature: true,
getBond: fetchBond,
  build: (address, kind, amount) =>
    apiFetch<BuiltBondOperation>(`/solvers/${enc(address)}/bond/${kind === "top-up" ? "top-ups" : "withdrawals"}`, {
      method: "POST",
      body: JSON.stringify({ amount }),
    }),
  submit: (address, operationId, signedXdr) =>
    apiFetch<BondState>(`/solvers/${enc(address)}/bond/operations/${enc(operationId)}/submit`, {
      method: "POST",
      body: JSON.stringify({ signedXdr }),
    }),
};

// ── In-memory mock (NEXT_PUBLIC_FEATURE_BOND_MGMT=mock) ─────────────────────

const MOCK_COOLDOWN_SECONDS = 15 * 60;
const mockStates = new Map<string, BondState>();
const mockOps = new Map<string, { kind: BondOperationKind; amount: string }>();

function mockState(address: string): BondState {
  let state = mockStates.get(address);
  if (!state) {
    state = {
      status: "active",
      address,
      bond: "250",
      locked: "40",
      available: "210",
      minimumBond: "50",
      cooldownSeconds: MOCK_COOLDOWN_SECONDS,
      pendingWithdrawals: [],
    };
    mockStates.set(address, state);
  }
  return state;
}

export const mockBondAdapter: BondAdapter = {
  requiresSignature: false,
  getBond: async (address) => ({ status: "found", bond: mockState(address) }),
  build: async (_address, kind, amount) => {
    const operationId = `op-${mockOps.size + 1}`;
    mockOps.set(operationId, { kind, amount });
    return { operationId, unsignedXdr: "" };
  },
  submit: async (address, operationId) => {
    const op = mockOps.get(operationId);
    if (!op) throw new Error("Unknown bond operation.");
    mockOps.delete(operationId);
    const next = applyBondOperation(mockState(address), op.kind, op.amount);
    mockStates.set(address, next);
    return next;
  },
};

export function getBondAdapter(mode: BondFeatureMode = bondFeatureMode()): BondAdapter {
  return mode === "mock" ? mockBondAdapter : httpBondAdapter;
}

/**
 * Reads bond state and returns a discriminated result so callers can distinguish
 * a read failure from a genuine empty/inactive bond.
 */
export async function getBondState(
  address: string,
  adapter: BondAdapter = getBondAdapter(),
): Promise<BondReadResult> {
  try {
    const bond = await adapter.getBond(address);
    return { ok: true, bond };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // readBond() already logs for the HTTP adapter; log here too for other adapters.
    if (!(err instanceof BondReadError)) {
      secureLogger.error("bond read failed", { account: address, error: message });
    }
    return { ok: false, account: address, error: message };
  }
}
