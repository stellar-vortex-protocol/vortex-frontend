const HORIZON_URL = (process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org").replace(/\/$/, "");

export type { TrustlineState, TrustlineSnapshot } from "@/lib/chain/trustline";
export { clearTrustlineAccountCache, getTrustline, getTrustlineSnapshot } from "@/lib/chain/trustline";

export type ChainStatus ={ state: "confirmed" | "failed" | "not-found" | "unknown"; ledger?: number; resultCode?: string };
export interface ChainStatusProvider { getTransaction(hash: string, signal?: AbortSignal): Promise<ChainStatus>; }

/** Parses a Horizon response body; a malformed body throws with the URL so it is never mistaken for an empty result. */
async function parseHorizonJson<T>(response: Response, url: string): Promise<T> {
  // Read outside the try so an aborted request still rejects with its own AbortError.
  const body = await response.text();
  try {
    return JSON.parse(body) as T;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Horizon returned malformed JSON for ${url}: ${reason}`);
  }
}

export const horizonProvider: ChainStatusProvider = { async getTransaction(hash, signal) { if (!/^[a-f0-9]{64}$/i.test(hash)) return { state: "unknown" }; const url = `${HORIZON_URL}/transactions/${hash}`; const response = await fetch(url, { signal }); if (response.status === 404) return { state: "not-found" }; if (!response.ok) return { state: "unknown" }; const data = await parseHorizonJson<{ successful?: boolean; ledger?: number; result_codes?: { transaction?: string } }>(response, url); return { state: data.successful ? "confirmed" : "failed", ledger: data.ledger, resultCode: data.result_codes?.transaction }; } };
