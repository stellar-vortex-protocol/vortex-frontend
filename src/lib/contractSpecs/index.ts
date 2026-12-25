export type ContractSpec = { contractId: string; functions: Record<string, string[]> };
/** Specs are shared by every caller, so they are frozen all the way down. */
function freezeSpec(spec: ContractSpec): ContractSpec {
  Object.values(spec.functions).forEach((params) => Object.freeze(params));
  Object.freeze(spec.functions);
  return Object.freeze(spec);
}

export const settlementSpec: ContractSpec = freezeSpec({ contractId: process.env.NEXT_PUBLIC_SETTLEMENT_CONTRACT ?? "", functions: { create_intent: ["source", "amount", "destination"], settle: ["intent_id"] } });
export const solverRegistrySpec: ContractSpec = freezeSpec({ contractId: process.env.NEXT_PUBLIC_SOLVER_REGISTRY_CONTRACT ?? "", functions: { register: ["solver", "bond"], unregister: ["solver"] } });
export const governanceSpec: ContractSpec = freezeSpec({ contractId: process.env.NEXT_PUBLIC_GOVERNANCE_CONTRACT ?? "", functions: { create_proposal: ["title", "description"] } });
export const PROPOSAL_TITLE_MAX_LENGTH = 120;
export const contractSpecs = [settlementSpec, solverRegistrySpec, governanceSpec];

let specsById: Map<string, ContractSpec> | null = null;

/**
 * Spec for a contract id, or `undefined` when the contract is unknown. The
 * index is built on first use and kept for the lifetime of the process, so
 * repeated lookups return the same object. Specs with no configured contract
 * id are left out and can never match.
 */
export function getContractSpec(contractId: string): ContractSpec | undefined {
  if (!specsById) {
    specsById = new Map();
    for (const spec of contractSpecs) {
      // First match wins, as with a scan of `contractSpecs`.
      if (spec.contractId && !specsById.has(spec.contractId)) specsById.set(spec.contractId, spec);
    }
  }
  return specsById.get(contractId);
}
