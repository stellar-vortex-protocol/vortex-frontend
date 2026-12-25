const HORIZON_URL = (process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org").replace(/\/$/, "");

export type { TrustlineState, TrustlineSnapshot } from "@/lib/chain/trustline";
export { clearTrustlineAccountCache, getTrustline, getTrustlineSnapshot } from "@/lib/chain/trustline";

export type ChainStatus = { state: "confirmed" | "failed" | "not-found" | "unknown"; ledger?: number; resultCode?: string };
export interface ChainStatusProvider { getTransaction(hash: string, signal?: AbortSignal): Promise<ChainStatus>; }
const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 250;

export class HorizonRequestError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string, url: string) {
    super(`Horizon request failed with status ${status} for ${url}: ${body}`);
    this.name = "HorizonRequestError";
    this.status = status;
    this.body = body;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function horizonFetch(url: string, init?: RequestInit): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      // Network-level failures are treated as transient.
      lastError = error;
      if (attempt < MAX_ATTEMPTS) {
        await sleep(BASE_BACKOFF_MS * 2 ** (attempt - 1));
        continue;
      }
      throw error;
    }

    if (response.ok) return response;

    if (!isRetryableStatus(response.status)) {
      const body = await response.text().catch(() => "");
      throw new HorizonRequestError(response.status, body, url);
    }

    lastError = new HorizonRequestError(response.status, await response.text().catch(() => ""), url);
    if (attempt < MAX_ATTEMPTS) {
      await sleep(BASE_BACKOFF_MS * 2 ** (attempt - 1));
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Horizon request failed for ${url}`);
}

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

export const horizonProvider: ChainStatusProvider = {
  async getTransaction(hash, signal) {
    if (!/^[a-f0-9]{64}$/i.test(hash)) return { state: "unknown" };
    const url = `${HORIZON_URL}/transactions/${hash}`;
    let response: Response;
    try {
      response = await horizonFetch(url, { signal });
    } catch (error) {
      if (error instanceof HorizonRequestError && error.status === 404) return { state: "not-found" };
      return { state: "unknown" };
    }
    const data = await parseHorizonJson<{ successful?: boolean; ledger?: number; result_codes?: { transaction?: string } }>(response, url);
    return { state: data.successful ? "confirmed" : "failed", ledger: data.ledger, resultCode: data.result_codes?.transaction };
  },
};
