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

type CacheEntry = { at: number; ok: true; data: VerifySolverResponse } | { at: number; ok: false };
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

const unavailable = (status: number) =>
  NextResponse.json({ error: "unavailable" }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/verify-solver?domain=example.com[&address=G...]
 *
 * Fetches https://<domain>/.well-known/stellar.toml through the SSRF-guarded
 * `safeFetch` and returns a minimal normalised identity. Results (including
 * failures) are cached for 1 h. The response is for DISPLAY ONLY and must
 * never be used for authorization.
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

  const rawDomain = req.nextUrl.searchParams.get("domain");
  if (!rawDomain || rawDomain.trim() === "") {
    return NextResponse.json({ error: "missing-domain" }, { status: 400 });
  }

  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    return NextResponse.json({ error: "invalid-domain" }, { status: 400 });
  }

  const cached = cache.get(domain.ascii);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.ok
      ? NextResponse.json(cached.data, { headers: { "Cache-Control": "public, max-age=3600" } })
      : unavailable(502);
  }

  if (!takeToken(clientIp(req))) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "6" } });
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
      remember(domain.ascii, { at: Date.now(), ok: false });
      return unavailable(502);
    }

    // HTTP-level error from the upstream (e.g. 404, 403): the domain is
    // reachable but does not have a valid stellar.toml — treat as unregistered.
    console.error(
      `verify-solver: upstream HTTP error for solver ${solverAddress} on domain ${domain.ascii} — ${err.message}`,
    );
    secureLogger.warn("verify-solver: upstream returned non-2xx", {
      domain: domain.ascii,
      code: err.code,
    });
    return NextResponse.json({ valid: false }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
