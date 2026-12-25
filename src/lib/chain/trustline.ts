import { Account, Asset, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Token } from "@/lib/types";

const HORIZON_URL = (process.env.NEXT_PUBLIC_HORIZON_URL ?? "https://horizon-testnet.stellar.org").replace(/\/$/, "");
const ACCOUNT_CACHE_TTL_MS = 5_000;

interface CachedAccount { expiresAt: number; account: unknown }
const accountCache = new Map<string, CachedAccount>();

/** Clears the short-lived Horizon account cache (used by tests). */
export function clearTrustlineAccountCache(): void {
  accountCache.clear();
}

async function fetchAccount(address: string, fetchImpl: typeof fetch): Promise<unknown> {
  const cached = accountCache.get(address);
  if (cached && cached.expiresAt > Date.now()) return cached.account;
  const response = await fetchImpl(`${HORIZON_URL}/accounts/${encodeURIComponent(address)}`);
  if (!response.ok) throw new Error(`Horizon account lookup failed with status ${response.status}`);
  const account = await response.json();
  accountCache.set(address, { expiresAt: Date.now() + ACCOUNT_CACHE_TTL_MS, account });
  return account;
}

export type TrustlineState = "exists" | "missing" | "unknown";

interface HorizonBalance { asset_type?: string; asset_code?: string; asset_issuer?: string; balance?: string; limit?: string }

/** A zero limit means the account cannot hold the asset. Missing or non-numeric limits are not treated as zero. */
function hasZeroLimit(line: HorizonBalance): boolean {
  return typeof line.limit === "string" && line.limit.trim() !== "" && Number(line.limit) === 0;
}

/** Whether a Horizon balance line is a usable trustline for the asset. */
function isUsableTrustline(line: HorizonBalance, asset: Token): boolean {
  return line.asset_code === asset.symbol && (!asset.issuer || line.asset_issuer === asset.issuer) && !hasZeroLimit(line);
}

export async function getTrustline(address: string, asset: Token, fetchImpl: typeof fetch = fetch): Promise<TrustlineState> {
  if (asset.symbol === "XLM" || asset.contract === "native") return "exists";
  try {
    const account = (await fetchAccount(address, fetchImpl)) as { balances?: HorizonBalance[] };
    return (account.balances ?? []).some((line) => isUsableTrustline(line, asset)) ? "exists" : "missing";
  } catch { return "unknown"; }
}

export interface TrustlineSnapshot { state: TrustlineState; balance: string | null }

interface HorizonAccountLine {
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  balance?: string;
}

export interface ParsedTrustline {
  assetType: string;
  assetCode: string;
  assetIssuer: string | null;
  balance: number;
}

/**
 * Parses Horizon account lines, skipping any line missing a required field
 * (`balance`, `asset_code`, `asset_type`) or whose balance is not a finite number.
 */
export function parseTrustlines(lines: unknown): ParsedTrustline[] {
  if (!Array.isArray(lines)) return [];
  const parsed: ParsedTrustline[] = [];
  for (const raw of lines) {
    if (!raw || typeof raw !== "object") continue;
    const line = raw as HorizonAccountLine;
    if (typeof line.balance !== "string" || line.balance.trim() === "") continue;
    if (typeof line.asset_code !== "string" || line.asset_code === "") continue;
    if (typeof line.asset_type !== "string" || line.asset_type === "") continue;
    const balance = Number(line.balance);
    if (!Number.isFinite(balance)) continue;
    parsed.push({
      assetType: line.asset_type,
      assetCode: line.asset_code,
      assetIssuer: line.asset_issuer ?? null,
      balance,
    });
  }
  return parsed;
}

/** Trustline state plus the account's current balance (Horizon decimal string) for one asset. */
export async function getTrustlineSnapshot(address: string, asset: Token, fetchImpl: typeof fetch = fetch): Promise<TrustlineSnapshot> {
  const isNative = asset.symbol === "XLM" || asset.contract === "native";
  try {
const account = (await fetchAccount(address, fetchImpl)) as { balances?: HorizonBalance[] };
    const lines = parseTrustlines(account.balances);
    const entry = lines.find((line) => isNative
      ? line.assetType === "native"
      : line.assetCode === asset.symbol && (!asset.issuer || line.assetIssuer === asset.issuer));
    return entry ? { state: "exists", balance: String(entry.balance) } : { state: "missing", balance: null };
  } catch { return { state: "unknown", balance: null }; }
}

export interface ParsedTrustlineLine { asset: string; balance: string; limit: string }

/**
 * Parses Horizon trustline lines into structured entries.
 * Lines with a missing balance or a negative limit are treated as malformed and skipped.
 */
export function parseTrustlineLines(lines: string[]): ParsedTrustlineLine[] {
  const parsed: ParsedTrustlineLine[] = [];
  for (const line of lines) {
    const [asset, balance, limit] = line.split(",").map((part) => part.trim());
    if (!asset || !balance) continue;
    const limitValue = Number(limit);
    if (limit !== undefined && limit !== "" && (!Number.isFinite(limitValue) || limitValue < 0)) continue;
    parsed.push({ asset, balance, limit: limit ?? "" });
  }
  return parsed;
}

export function buildChangeTrustXdr(sourceAddress: string, asset: Token, network: "testnet" | "mainnet" = "testnet", fee = "100") {
  if (!asset.issuer) throw new Error("Asset issuer is required to add a trustline");
  const source = new Account(sourceAddress, "0");
  const passphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
  return new TransactionBuilder(source, { fee, networkPassphrase: passphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(asset.symbol, asset.issuer) }))
    .setTimeout(300)
    .build()
    .toXDR();
}
