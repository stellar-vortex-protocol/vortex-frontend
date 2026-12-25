import { NextResponse, type NextRequest } from "next/server";
import { safeFetch, SafeFetchError } from "@/lib/server/safeFetch";
import { createTokenBucket } from "@/lib/server/rateLimit";
import { clientIp } from "@/lib/server/clientIp";
import { normalizeDomain } from "@/lib/server/domain";
import { parseStellarToml } from "@/lib/stellarToml";
import { secureLogger } from "@/lib/secureLogging";
import { isValidStellarPublicKey } from "@/lib/stellarAddress";
import type { VerifySolverResponse } from "@/lib/solverIdentity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1_000;

const SAFE_FETCH_FAILURE_CODES = [
  "invalid-url",
  "blocked-address",
  "redirect",
  "too-large",
  "timeout",
  "http-status",
  "network",
] as const;

type VerifySolverFailureCode = (typeof SAFE_FETCH_FAILURE_CODES)[number] | "invalid-response";
type CacheEntry =
  | { at: number; ok: true; data: VerifySolverResponse }
  | { at: number; ok: false; status: number; error: string };
const cache = new Map<string, CacheEntry>();
// 10 requests burst, refilling at 1 request / 6 s per client IP.
const takeToken = createTokenBucket(10, 1 / 6);

function remember(key: string, entry: CacheEntry) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, entry);
}

const unavailable = (error: VerifySolverFailureCode) =>
  NextResponse.json({ error }, { status: 502, headers: { "Cache-Control": "no-store" } });

const errorResponse = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

function failureCode(error: unknown): VerifySolverFailureCode {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return SAFE_FETCH_FAILURE_CODES.find((candidate) => candidate === code) ?? "invalid-response";
}

type ResolvedDomain = NonNullable<ReturnType<typeof normalizeDomain>>;

type LookupResult =
  | { ok: true; data: VerifySolverResponse }
  | { ok: false; status: number; error: string };

async function resolveDomain(rawDomain: string): Promise<LookupResult> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    return { ok: false, status: 400, error: "invalid-domain" };
  }

  const cached = cache.get(domain.ascii);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.ok
      ? { ok: true, data: cached.data }
      : { ok: false, status: cached.status, error: cached.error };
  }

  try {
    const res = await safeFetch(`https://${domain.ascii}/.well-known/stellar.toml`);
    const toml = parseStellarToml(res.body);
    const data: VerifySolverResponse = {
      domain: domain.ascii,
      domainUnicode: domain.unicode,
      accounts: toml.accounts,
      orgName: toml.orgName,
      orgUrl: toml.orgUrl,
    };
    remember(domain.ascii, { at: Date.now(), ok: true, data });
    return { ok: true, data };
  } catch (err) {
    secureLogger.warn("verify-solver: stellar.toml fetch failed", {
      domain: domain.ascii,
      code: (err as { code?: string }).code ?? "unknown",
    });
    remember(domain.ascii, { at: Date.now(), ok: false, status: 502, error: "unavailable" });
    return { ok: false, status: 502, error: "unavailable" };
  }
}

function parseBatchDomains(req: NextRequest): string[] | null {
  const params = req.nextUrl.searchParams;
  const repeated = params.getAll("domain");
  const commaSeparated = params
    .getAll("domains")
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => value !== "");

  const raw = [...repeated, ...commaSeparated].map((value) => value.trim()).filter((value) => value !== "");
  if (raw.length === 0) return null;

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of raw) {
    const normalized = normalizeDomain(value);
    const key = normalized ? normalized.ascii : value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(value);
  }
  return unique;
}

/**
* GET /api/verify-solver?domain=example.com
 * GET /api/verify-solver?domains=example.com,other.com
 * GET /api/verify-solver?domain=example.com&domain=other.com
 * GET /api/verify-solver?domain=example.com[&address=G...]
 *
 * Fetches https://<domain>/.well-known/stellar.toml through the SSRF-guarded
 * `safeFetch` and returns a minimal normalised identity. Results (including
 * failures) are cached for 1 h. The response is for DISPLAY ONLY and must
 * never be used for authorization.
*
 * When multiple domains are supplied, a single request is served and the
 * response is a map keyed by normalised domain, each value carrying the same
 * per-domain shape (or an `error` field when that domain could not be resolved).
 *
 * When `address` is provided it must be a valid Stellar public key; a missing
 * or malformed value is rejected with 400 before any upstream fetch occurs.
 *
 * Error handling:
 * - Transport / network failures → 502 `{ error: "unavailable" }` logged with
 *   `console.error` including the solver address and failure kind.
 * - Unregistered solver (address not listed in stellar.toml) → 200 with the
 *   normalised TOML data; the caller decides how to present the mismatch.
 */
export async function GET(req: NextRequest) {
// Validate the optional `address` parameter before anything else.
  const rawAddress = req.nextUrl.searchParams.get("address");
  if (rawAddress !== null) {
    if (!rawAddress.trim()) {
      return NextResponse.json({ error: "invalid-address" }, { status: 400 });
    }
    if (!isValidStellarPublicKey(rawAddress.trim())) {
      return NextResponse.json({ error: "invalid-address" }, { status: 400 });
    }
  }

  const batch = parseBatchDomains(req);

  if (batch && batch.length > 1) {
    if (!takeToken(clientIp(req))) {
      return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "6" } });
    }

    const entries = await Promise.all(
      batch.map(async (rawDomain) => {
        const result = await resolveDomain(rawDomain);
        const normalized = normalizeDomain(rawDomain);
        const key = normalized ? normalized.ascii : rawDomain;
        return [key, result] as const;
      }),
    );

    const results: Record<string, VerifySolverResponse | { error: string }> = {};
    for (const [key, result] of entries) {
      results[key] = result.ok ? result.data : { error: result.error };
    }

    return NextResponse.json({ results }, { headers: { "Cache-Control": "public, max-age=3600" } });
  }

  const rawDomain = batch ? batch[0] : req.nextUrl.searchParams.get("domain");
  if (!rawDomain || rawDomain.trim() === "") {
    return errorResponse(400, "missing-domain");
  }

  const domain: ResolvedDomain | null = normalizeDomain(rawDomain);
  if (!domain) {
    return errorResponse(400, "invalid-domain");
  }

  const cached = cache.get(domain.ascii);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.ok
      ? NextResponse.json(cached.data, { headers: { "Cache-Control": "public, max-age=3600" } })
: errorResponse(cached.status, cached.error);
  }

  if (!takeToken(clientIp(req))) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "6" } });
  }

const result = await resolveDomain(rawDomain);
  if (!result.ok) {
    return result.status === 502 ? unavailable(502) : NextResponse.json({ error: result.error }, { status: result.status });
  }

  let body: string;
  try {
    const res = await safeFetch(`https://${domain.ascii}/.well-known/stellar.toml`);
    body = res.body;
  } catch (err) {
    secureLogger.warn("verify-solver: upstream RPC fetch failed", {
      domain: domain.ascii,
      code: (err as { code?: string }).code ?? "unknown",
    });
    remember(domain.ascii, { at: Date.now(), ok: false, status: 502, error: "upstream-rpc-error" });
    return errorResponse(502, "upstream-rpc-error");
  }

  try {
    const toml = parseStellarToml(body);
    const data: VerifySolverResponse = {
      domain: domain.ascii,
      domainUnicode: domain.unicode,
      accounts: toml.accounts,
      orgName: toml.orgName,
      orgUrl: toml.orgUrl,
    };
    remember(domain.ascii, { at: Date.now(), ok: true, data });
    return NextResponse.json(data, { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch (err) {
const solverAddress = rawAddress ?? "(no address)";
    const isTransportFailure =
      !(err instanceof SafeFetchError) ||
      (err.code !== "http-status");

    if (isTransportFailure) {
      // Network, timeout, DNS, SSRF-block, redirect, or body-too-large: the
      // upstream is unreachable or misbehaving — not an unregistered solver.
      const failureKind = err instanceof SafeFetchError ? err.code : "unknown";
      console.error(
        `verify-solver: transport failure for solver ${solverAddress} on domain ${domain.ascii} — ${failureKind}: ${err instanceof Error ? err.message : String(err)}`,
      );
      secureLogger.warn("verify-solver: stellar.toml fetch failed", {
        domain: domain.ascii,
        code: failureKind,
      });
      remember(domain.ascii, { at: Date.now(), ok: false, status: 502, error: "unavailable" });
      return unavailable(502);
    }

    // HTTP-level error from the upstream (e.g. 404, 403): the domain is
    // reachable but does not have a valid stellar.toml — treat as unregistered.
    console.error(
      `verify-solver: upstream HTTP error for solver ${solverAddress} on domain ${domain.ascii} — ${err.message}`,
    );
    secureLogger.warn("verify-solver: upstream returned non-2xx", {
      code: err.code,
    });
    secureLogger.warn("verify-solver: verification failed", {
      domain: domain.ascii,
code: err.code,
    });
remember(domain.ascii, { at: Date.now(), ok: false, status: 422, error: "verification-failed" });
    return errorResponse(422, "verification-failed");
  }
  return NextResponse.json(result.data, { headers: { "Cache-Control": "public, max-age=3600" } });
}
