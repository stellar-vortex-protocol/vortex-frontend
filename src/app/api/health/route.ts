import { NextResponse } from "next/server";
import { buildInfo } from "@/lib/buildInfo";

// Node runtime: process.uptime() is only meaningful on a long-lived server process.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let totalChecks = 0;
let failedChecks = 0;

// Module-scoped counters for the health route itself. These reset on process
// restart, which is expected for a long-lived server process.
let healthRequestCount = 0;
let healthErrorCount = 0;

// Public build metadata and process uptime only. Never add env values, hostnames
// or dependency details here; this endpoint is unauthenticated.
export function GET(request?: Request) {
  totalChecks += 1;
  healthRequestCount += 1;

  const status = "ok" as const;
  // This endpoint currently reports process liveness only; no dependency probes.
  const healthy = status === "ok";
  const httpStatus = healthy ? 200 : 503;

  if (!healthy) {
    failedChecks += 1;
    healthErrorCount += 1;
  }

  // Content negotiation: return Prometheus text format when the client asks
  // for it (e.g. `Accept: text/plain` or `?format=prometheus`).
  const accept = request?.headers.get("accept") ?? "";
  const url = request ? new URL(request.url) : null;
  const wantsMetrics =
    accept.includes("text/plain") ||
    url?.searchParams.get("format") === "prometheus";

  if (wantsMetrics) {
    const lines = [
      "# HELP health_requests_total Total number of requests to the health endpoint.",
      "# TYPE health_requests_total counter",
      `health_requests_total ${healthRequestCount}`,
      "# HELP health_errors_total Total number of unhealthy responses from the health endpoint.",
      "# TYPE health_errors_total counter",
      `health_errors_total ${healthErrorCount}`,
      "# HELP health_status Current health status (1 = ok, 0 = unhealthy).",
      "# TYPE health_status gauge",
      `health_status ${healthy ? 1 : 0}`,
      "# HELP health_uptime_seconds Process uptime in seconds.",
      "# TYPE health_uptime_seconds gauge",
      `health_uptime_seconds ${Math.floor(process.uptime())}`,
    ];

    return new NextResponse(`${lines.join("\n")}\n`, {
      status: httpStatus,
      headers: {
        "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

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
      ...(healthy ? {} : { failedDependencies: [] }),
    },
    {
      status: httpStatus,
      headers: { "Cache-Control": "no-store" },
    },
  );
}