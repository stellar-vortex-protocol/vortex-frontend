import { NextResponse, type NextRequest } from "next/server";
import { safeFetch } from "@/lib/server/safeFetch";
import { createTokenBucket } from "@/lib/server/rateLimit";
import { clientIp } from "@/lib/server/clientIp";
import { normalizeDomain } from "@/lib/server/domain";
import { parseStellarToml } from "@/lib/stellarToml";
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
  | { at: number; ok: false; error: VerifySolverFailureCode };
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
      : { ok: false, status: 502, error: "unavailable" };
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
    remember(domain.ascii, { at: Date.now(), ok: false });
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
 *
 * Fetches https://<domain>/.well-known/stellar.toml through the SSRF-guarded
 * `safeFetch` and returns a minimal normalised identity. Results (including
 * failures) are cached for 1 h. The response is for DISPLAY ONLY and must
 * never be used for authorization.
 *
 * When multiple domains are supplied, a single request is served and the
 * response is a map keyed by normalised domain, each value carrying the same
 * per-domain shape (or an `error` field when that domain could not be resolved).
 */
export async function GET(req: NextRequest) {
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
    return NextResponse.json({ error: "missing-domain" }, { status: 400 });
  }

  const domain: ResolvedDomain | null = normalizeDomain(rawDomain);
  if (!domain) {
    return NextResponse.json({ error: "invalid-domain" }, { status: 400 });
  }

  const cached = cache.get(domain.ascii);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.ok
      ? NextResponse.json(cached.data, { headers: { "Cache-Control": "public, max-age=3600" } })
      : unavailable(cached.error);
  }

  if (!takeToken(clientIp(req))) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "Retry-After": "6" } });
  }

const result = await resolveDomain(rawDomain);
  if (!result.ok) {
    return result.status === 502 ? unavailable(502) : NextResponse.json({ error: result.error }, { status: result.status });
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
    const code = failureCode(err);
    const message = err instanceof Error ? err.message.slice(0, 200) : "Unknown verification failure";
    console.error("verify-solver: stellar.toml fetch failed", {
      domain: domain.ascii,
      code,
      message,
    });
    remember(domain.ascii, { at: Date.now(), ok: false, error: code });
    return unavailable(code);
  }
  return NextResponse.json(result.data, { headers: { "Cache-Control": "public, max-age=3600" } });
}
