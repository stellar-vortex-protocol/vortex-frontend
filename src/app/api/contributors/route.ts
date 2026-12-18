import { NextResponse } from "next/server";
import {
  CONTRIBUTORS_REVALIDATE_SECONDS,
  getContributors,
  type ContributorsResponse,
} from "@/lib/contributors";

// Node runtime: the in-memory last-good cache in getContributors() is only
// meaningful on a long-lived server process.
export const runtime = "nodejs";
export const revalidate = 3600; // keep in sync with CONTRIBUTORS_REVALIDATE_SECONDS

const CACHE_TTL_MS = CONTRIBUTORS_REVALIDATE_SECONDS * 1000;

type CacheEntry = { data: ContributorsResponse; expiresAt: number };
let cache: CacheEntry | null = null;

/** Test helper. */
export function __resetContributorsRouteCache(): void {
  cache = null;
}

export async function GET() {
  if (cache && cache.expiresAt > Date.now()) {
    return NextResponse.json(cache.data, {
      headers: {
        "Cache-Control": `public, s-maxage=${CONTRIBUTORS_REVALIDATE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`,
        "X-Contributors-Cache": "hit",
      },
    });
  }

  const data = await getContributors();
  // Cache only successful upstream results; do not cache fallback/error responses.
  if (data.source === "live") {
    cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
  }

  return NextResponse.json(data, {
    headers: {
      "Cache-Control": `public, s-maxage=${CONTRIBUTORS_REVALIDATE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`,
      "X-Contributors-Cache": "miss",
    },
  });
}
