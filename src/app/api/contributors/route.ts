import { NextResponse } from "next/server";
import {
  CONTRIBUTORS_REVALIDATE_SECONDS,
  ContributorsUpstreamError,
  fetchContributorsFromGitHub,
} from "@/lib/contributors";

export const runtime = "nodejs";
export const revalidate = 3600; // keep in sync with CONTRIBUTORS_REVALIDATE_SECONDS

export async function GET() {
  try {
    const data = await fetchContributorsFromGitHub();
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": `public, s-maxage=${CONTRIBUTORS_REVALIDATE_SECONDS}, stale-while-revalidate=86400, stale-if-error=86400`,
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
