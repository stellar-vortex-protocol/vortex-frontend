import { NextResponse } from "next/server";
import {
  CONTRIBUTORS_REVALIDATE_SECONDS,
  ContributorsUpstreamError,
  fetchContributorsFromGitHub,
  getContributors,
  paginateContributors,
  type ContributorsResponse,
} from "@/lib/contributors";

export const runtime = "nodejs";
export const revalidate = 3600; // keep in sync with CONTRIBUTORS_REVALIDATE_SECONDS

const CACHE_TTL_MS = CONTRIBUTORS_REVALIDATE_SECONDS * 1000;

type CacheEntry = { data: ContributorsResponse; expiresAt: number };
let cache: CacheEntry | null = null;

/** Test helper. */
export function __resetContributorsRouteCache(): void {
  cache = null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (cache && cache.expiresAt > Date.now()) {
    const data = paginateContributors(
      cache.data,
      searchParams.get("page"),
      searchParams.get("per_page"),
    );
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": `public, s-maxage=${CONTRIBUTORS_REVALIDATE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`,
        "X-Contributors-Cache": "hit",
      },
    });
  }

  try {
    const data = await fetchContributorsFromGitHub();
    // Cache only successful upstream results; do not cache fallback/error responses.
    if (data.source === "live") {
      cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
    }

    const paginated = paginateContributors(
      data,
      searchParams.get("page"),
      searchParams.get("per_page"),
    );
    return NextResponse.json(paginated, {
      headers: {
        "Cache-Control": `public, s-maxage=${CONTRIBUTORS_REVALIDATE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`,
        "X-Contributors-Cache": "miss",
      },
    });
  } catch (error) {
    const status = error instanceof ContributorsUpstreamError ? error.status : null;
    const message =
      error instanceof ContributorsUpstreamError ? error.message : "Unexpected contributors request failure";
    console.error("GitHub contributors request failed", { status, message });
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
}
