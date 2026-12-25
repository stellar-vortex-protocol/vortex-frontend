/**
 * Server-side GitHub contributors fetcher used by `/contributors` and
 * `/api/contributors`.
 *
 * The browser never talks to api.github.com: the strict CSP blocks it, the
 * unauthenticated rate limit is 60 req/h per visitor IP, and it would leak
 * visitors' IPs to a third party. Instead the route handler fetches once per
 * revalidation window (optionally authenticated with the server-only
 * `GITHUB_TOKEN`) and validates and normalises the payload. The page helper
 * falls back to the last good response or a bundled snapshot; the API helper
 * preserves upstream failures for its callers.
 */

import fallbackSnapshot from "./contributors.fallback.json";

export interface Contributor {
  login: string;
  avatarUrl: string;
  profileUrl: string;
  contributions: number;
}

export type ContributorsSource = "live" | "cache" | "fallback";

export interface ContributorsResponse {
  contributors: Contributor[];
  source: ContributorsSource;
}

export class ContributorsUpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "ContributorsUpstreamError";
  }
}

export interface ContributorsPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface ContributorsPageResponse extends ContributorsResponse {
  pagination: ContributorsPagination;
}
export const REPO_OWNER = "stellar-vortex-protocol";
export const REPO_NAME = "vortex-frontend";
export const GITHUB_CONTRIBUTORS_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contributors?per_page=100`;

/** Cache window for the route (seconds). */
export const CONTRIBUTORS_REVALIDATE_SECONDS = 3600;

const FETCH_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_CONTRIBUTORS = 100;

// GitHub login rules: alphanumerics and single hyphens, max 39 chars.
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** Avatars are always derived from the login, never from the upstream URL. */
export function avatarUrlFor(login: string): string {
  return `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=160`;
}

function toContributor(login: string, contributions: number): Contributor {
  return {
    login,
    avatarUrl: avatarUrlFor(login),
    profileUrl: `https://github.com/${encodeURIComponent(login)}`,
    contributions,
  };
}

/** Validates an untrusted GitHub payload; drops bots and malformed entries. */
export function normalizeContributors(payload: unknown): Contributor[] {
  if (!Array.isArray(payload)) throw new Error("Malformed contributors payload");
  const out: Contributor[] = [];
  for (const item of payload.slice(0, MAX_CONTRIBUTORS)) {
    if (!item || typeof item !== "object") continue;
    const { login, contributions, type } = item as Record<string, unknown>;
    if (typeof login !== "string" || !LOGIN_RE.test(login)) continue;
    if (typeof contributions !== "number" || !Number.isFinite(contributions) || contributions < 0) continue;
    if (type !== undefined && type !== "User") continue;
    out.push(toContributor(login, Math.floor(contributions)));
  }
  return out;
}

export function fallbackContributors(): Contributor[] {
  return normalizeContributors(fallbackSnapshot);
}

function positiveInt(value: string | null, fallback: number): number {
  return value !== null && /^[1-9]\d*$/.test(value) ? Number(value) : fallback;
}

/**
 * One page of `data`, from raw `page` / `per_page` query values. Missing or
 * invalid values fall back to page 1 and the maximum page size (the whole
 * list); a page past the end is clamped to the last one.
 */
export function paginateContributors(
  data: ContributorsResponse,
  rawPage: string | null,
  rawPerPage: string | null,
): ContributorsPageResponse {
  const perPage = Math.min(positiveInt(rawPerPage, MAX_CONTRIBUTORS), MAX_CONTRIBUTORS);
  const total = data.contributors.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(positiveInt(rawPage, 1), totalPages);
  const start = (page - 1) * perPage;
  return {
    contributors: data.contributors.slice(start, start + perPage),
    source: data.source,
    pagination: { page, perPage, total, totalPages },
  };
}

let lastGood: Contributor[] | null = null;

/** Test helper. */
export function __resetContributorsCache(): void {
  lastGood = null;
}

export async function fetchContributorsFromGitHub(
  fetchImpl: typeof fetch = fetch,
  token: string | null = process.env["GITHUB_TOKEN"] ?? null,
): Promise<ContributorsResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": `${REPO_OWNER}-${REPO_NAME}`,
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetchImpl(GITHUB_CONTRIBUTORS_URL, {
        headers,
        signal: controller.signal,
        next: { revalidate: CONTRIBUTORS_REVALIDATE_SECONDS },
      } as RequestInit);
    } catch (error) {
      const message = error instanceof Error ? error.message : "GitHub request failed";
      throw new ContributorsUpstreamError(
        token ? message.replaceAll(token, "[redacted]").slice(0, 200) : message.slice(0, 200),
        null,
      );
    }
    if (!res.ok) {
      let message = `GitHub returned HTTP ${res.status}`;
      try {
        const payload: unknown = await res.json();
        if (
          typeof payload === "object" &&
          payload !== null &&
          "message" in payload &&
          typeof payload.message === "string"
        ) {
          message = payload.message;
        }
      } catch {
        // Keep the status-only message when GitHub's error body is not JSON.
      }
      throw new ContributorsUpstreamError(
        token ? message.replaceAll(token, "[redacted]").slice(0, 200) : message.slice(0, 200),
        res.status,
      );
    }

    let body: string;
    try {
      body = await res.text();
    } catch {
      throw new ContributorsUpstreamError("Unable to read GitHub response", res.status);
    }
    if (body.length > MAX_BODY_BYTES) {
      throw new ContributorsUpstreamError("GitHub response too large", res.status);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new ContributorsUpstreamError("GitHub returned invalid JSON", res.status);
    }
    let contributors: Contributor[];
    try {
      contributors = normalizeContributors(payload);
    } catch {
      throw new ContributorsUpstreamError("GitHub returned an invalid contributors payload", res.status);
    }
    lastGood = contributors;
    return { contributors, source: "live" };
  } finally {
    clearTimeout(timer);
  }
}

export async function getContributors(
  fetchImpl: typeof fetch = fetch,
  token: string | null = process.env["GITHUB_TOKEN"] ?? null,
): Promise<ContributorsResponse> {
  try {
    return await fetchContributorsFromGitHub(fetchImpl, token);
  } catch {
    // Stale-while-error: serve the last good list, else the bundled snapshot.
    if (lastGood) return { contributors: lastGood, source: "cache" };
    return { contributors: fallbackContributors(), source: "fallback" };
  }
}
