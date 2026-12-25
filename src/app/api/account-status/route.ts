import { NextResponse, type NextRequest } from "next/server";
import { fetchHorizonAccount, HorizonError } from "@/lib/chain/horizon";
import { clientIp } from "@/lib/server/clientIp";
import { createTokenBucket } from "@/lib/server/rateLimit";
import { secureLogger } from "@/lib/secureLogging";
import { isValidStellarPublicKey } from "@/lib/stellarAddress";

function newErrorId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

const KEY_LIKE_PATTERNS: RegExp[] = [
  /(?:key|secret|token|password|passwd|pwd|auth|signature|sig)\s*[=:]\s*[^\s&,;]+/gi,
  /\b[A-Za-z0-9+/_-]{32,}={0,2}\b/g,
  /\b[0-9a-fA-F]{32,}\b/g,
];

/**
 * Redact anything that looks like a credential before it reaches the log.
 * Keeps the message useful for operators while never emitting key material.
 */
function redactErrorMessage(message: string): string {
  let out = message;
  for (const pattern of KEY_LIKE_PATTERNS) {
    out = out.replace(pattern, "[redacted]");
  }
  return out;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HORIZON_BY_NETWORK: Record<string, string> = {
  testnet: "https://horizon-testnet.stellar.org",
  futurenet: "https://horizon-futurenet.stellar.org",
  mainnet: "https://horizon.stellar.org",
  public: "https://horizon.stellar.org",
};

// 30 burst, 1 request / 2 s per IP: one cheap upstream call, UI polls while funding.
const takeToken = createTokenBucket(30, 1 / 2);

/**
 * GET /api/account-status?address=G...
 *
 * Same-origin proxy to the (fixed, trusted) Horizon instance for the
 * configured network, so the browser CSP `connect-src` stays unchanged.
 * Returns `{ funded: boolean }` — an account that does not exist on the
 * ledger (Horizon 404) is unfunded. Horizon 5xx/timeout yields 502 with a
 * distinct error code; the raw upstream body is logged server-side only.
 */
export async function GET(req: NextRequest) {
  if (!takeToken(clientIp(req))) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "2" } });
  }
  const address = req.nextUrl.searchParams.get("address") ?? "";
  if (!isValidStellarPublicKey(address)) {
    return NextResponse.json({ error: "invalid-address" }, { status: 400 });
  }
  const network = (process.env["NEXT_PUBLIC_NETWORK"] ?? "testnet").toLowerCase();
  const horizon = HORIZON_BY_NETWORK[network] ?? "https://horizon-testnet.stellar.org";

  try {
    const res = await fetch(`${horizon}/accounts/${address}`, {
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.status === 404) return NextResponse.json({ funded: false }, { status: 200 });
    if (!res.ok) {
      const errorId = newErrorId();
      secureLogger.error("account-status upstream error", {
        errorId,
        address,
        status: res.status,
        network,
      });
      return NextResponse.json({ error: "unavailable", errorId }, { status: 502 });
    }
    return NextResponse.json({ funded: true }, { status: 200 });
} catch (err) {
    const errorId = newErrorId();
    const message = err instanceof Error ? err.message : String(err);
    secureLogger.error("account-status request failed", {
      errorId,
      address,
      network,
      error: redactErrorMessage(message),
    });
    return NextResponse.json({ error: "unavailable", errorId }, { status: 502 });
  }
}
