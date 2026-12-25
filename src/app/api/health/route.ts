import { NextResponse } from "next/server";
import { buildInfo } from "@/lib/buildInfo";

// Node runtime: process.uptime() is only meaningful on a long-lived server process.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let totalChecks = 0;
let failedChecks = 0;

// Public build metadata and process uptime only. Never add env values, hostnames
// or dependency details here; this endpoint is unauthenticated.
export function GET() {
  totalChecks += 1;

  const status = "ok" as const;
  // This endpoint currently reports process liveness only; no dependency probes.
  const healthy = status === "ok";
  if (!healthy) failedChecks += 1;

  return NextResponse.json(
    {
      status,
      version: buildInfo.version,
      commit: buildInfo.commit,
      uptime: Math.floor(process.uptime()),
      checks: {
        total: totalChecks,
        failed: failedChecks,
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
