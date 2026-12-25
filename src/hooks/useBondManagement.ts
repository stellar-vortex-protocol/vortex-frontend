import { useCallback, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { walletAdapter } from "@/lib/wallet";
import { checkOriginTrusted } from "@/lib/wallet/assertWalletReady";
import { decodeXdr, XdrMismatchError } from "@/lib/xdrReview";
import { getBondAdapter } from "@/lib/bond/adapter";
import { applyBondOperation, assertBondLookup, bondFromLookup } from "@/lib/bond/state";
import type { BondAdapter, BondLookupResult, BondOperationKind } from "@/lib/bond/types";
import { useWalletStore } from "@/store/wallet";
import { useToastStore } from "@/store/toast";
import { swrRetryConfig } from "@/hooks/useRetry";

export type BondFlowStatus = "idle" | "building" | "reviewing" | "awaiting-signature" | "submitting" | "success" | "error";

/**
 * Solver bond state plus top-up / withdrawal-request actions. Each action
 * runs build → review (decode XDR) → sign → submit, applying the expected
 * result optimistically and reconciling with the server's response.
 */
export function useBondManagement(address: string | null, adapter?: BondAdapter) {
  const fallbackAdapter = useMemo(() => getBondAdapter(), []);
  const resolvedAdapter = adapter ?? fallbackAdapter;
  // Keyed by address only so the bond is fetched once per address change (not on state updates).
  const key = address ? ["solver-bond", address] : null;
  const { data, error, isLoading, mutate } = useSWR<BondLookupResult>(
    key,
async () => assertBondLookup(await adapter.getBond(address as string)),
    // Poll so concurrent tabs and partial fills (locked amount changes) reconcile.
    { refreshInterval: 30_000, ...swrRetryConfig },
  );
  const bond = bondFromLookup(data);
  const [status, setStatus] = useState<BondFlowStatus>("idle");
  const [flowError, setFlowError] = useState<string | null>(null);
  const busy = useRef(false);

  const run = useCallback(
    async (kind: BondOperationKind, amount: string) => {
      if (!address || !bond || busy.current) return false;
      busy.current = true;
      setFlowError(null);
      try {
        const wallet = useWalletStore.getState();
        if (wallet.address !== address) throw new Error("Connected wallet does not match this solver address.");
        if (wallet.networkMismatch) throw new Error("Switch Freighter to the expected network first.");

        setStatus("building");
        const { operationId, unsignedXdr } = await resolvedAdapter.build(address, kind, amount);

        let signedXdr = "";
        if (resolvedAdapter.requiresSignature) {
          setStatus("reviewing");
          const decoded = decodeXdr(unsignedXdr, wallet.network);
          if (decoded.operationCount === 0) {
            throw new XdrMismatchError("Bond transaction contains no operations — refusing to sign.");
          }
          setStatus("awaiting-signature");
          checkOriginTrusted();
          signedXdr = await walletAdapter.signTransaction(unsignedXdr, { network: wallet.network ?? undefined });
        }

        setStatus("submitting");
const submitted = adapter
          .submit(address, operationId, signedXdr)
          .then((next): BondLookupResult => ({ status: "found", bond: next }));
        await mutate(submitted, {
          optimisticData: (current) => ({
            status: "found",
            bond: applyBondOperation(bondFromLookup(current) ?? bond, kind, amount),
          }),
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        });
        setStatus("success");
        useToastStore
          .getState()
          .addToast(kind === "top-up" ? "Bond topped up." : "Withdrawal requested.", "success");
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Bond operation failed.";
        setFlowError(message);
        setStatus("error");
        useToastStore.getState().addToast(message, "error");
        return false;
      } finally {
        busy.current = false;
      }
    },
[adapter, address, bond, mutate],
  );

  const refresh = useCallback(() => mutate(), [mutate]);

  return useMemo(
    () => ({
      /** Latest successful lookup; `null` until the first one completes. */
      lookup: data ?? null,
      bond,
      isLoading,
      loadError: error as Error | undefined,
      status,
      error: flowError,
      refresh,
      refresh: () => mutate(),
      topUp: (amount: string) => run("top-up", amount),
      requestWithdrawal: (amount: string) => run("withdrawal", amount),
    }),
[bond, data, error, flowError, isLoading, mutate, run, status],
  );
}
