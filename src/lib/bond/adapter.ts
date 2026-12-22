import { apiFetch } from "@/lib/api";
import { applyBondOperation } from "./state";
import { bondFeatureMode, type BondFeatureMode } from "./flag";
import type { BondAdapter, BondLookupResult, BondOperationKind, BondState, BuiltBondOperation } from "./types";

const enc = encodeURIComponent;

function isNotFound(err: unknown): boolean {
  return typeof err === "object" && err !== null && "status" in err && err.status === 404;
}

async function fetchBond(address: string): Promise<BondLookupResult> {
  try {
    return { status: "found", bond: await apiFetch<BondState>(`/solvers/${enc(address)}/bond`) };
  } catch (err) {
    // The API answers 404 for an address that is not a registered solver.
    if (isNotFound(err)) return { status: "none" };
    return { status: "error", reason: err instanceof Error ? err.message : "Bond lookup failed." };
  }
}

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
