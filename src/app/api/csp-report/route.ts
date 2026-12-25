import { NextResponse } from "next/server";

const MAX_BODY_BYTES = 64 * 1024;
const TRUNCATE_LENGTH = 200;

function truncate(body: string): string {
  return body.length > TRUNCATE_LENGTH ? `${body.slice(0, TRUNCATE_LENGTH)}…` : body;
}

function safeWarn(message: string, context: Record<string, unknown>): void {
  try {
    console.warn(message, context);
  } catch {
    // Logging must never turn a bad report into a 500.
  }
}

function redactQueryStrings(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/\?[^\s"']*/g, "?[redacted]");
  }
  if (Array.isArray(value)) {
    return value.map(redactQueryStrings);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactQueryStrings(val);
    }
    return out;
  }
  return value;
}

function validateLegacyReport(report: unknown): string | null {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    return "csp-report";
  }
  const record = report as Record<string, unknown>;
  if (typeof record["violated-directive"] !== "string" && typeof record["effective-directive"] !== "string") {
    return "violated-directive";
  }
  if (typeof record["blocked-uri"] !== "string") {
    return "blocked-uri";
  }
  return null;
}

function validateReportingApiReport(report: unknown): string | null {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    return "body";
  }
  const record = report as Record<string, unknown>;
  if (typeof record.type !== "string") {
    return "type";
  }
  if (!record.body || typeof record.body !== "object" || Array.isArray(record.body)) {
    return "body";
  }
  const body = record.body as Record<string, unknown>;
  if (typeof body.effectiveDirective !== "string" && typeof body["effective-directive"] !== "string") {
    return "effectiveDirective";
  }
  return null;
}

/** POST /api/csp-report — collects CSP violation reports. */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch (error) {
    safeWarn("[csp-report] failed to read request body", {
      error: error instanceof Error ? error.message : String(error),
    });
    return new NextResponse(null, { status: 204 });
  }

  if (rawBody.length > MAX_BODY_BYTES) {
    safeWarn("[csp-report] rejected oversized report body", {
      length: rawBody.length,
      body: truncate(rawBody),
    });
    return new NextResponse(null, { status: 204 });
  }

  let parsed: unknown;
  try {
parsed = JSON.parse(rawBody);
  } catch (error) {
    safeWarn("[csp-report] failed to parse report JSON", {
      error: error instanceof Error ? error.message : String(error),
      body: truncate(rawBody),
    });
    return new NextResponse(null, { status: 204 });
  }

  if (Array.isArray(parsed)) {
    for (const report of parsed) {
      const missing = validateReportingApiReport(report);
      if (missing) {
        safeWarn("[csp-report] rejected malformed Reporting API report", {
          missingField: missing,
          body: truncate(rawBody),
        });
        return new NextResponse(null, { status: 204 });
      }
    }
  } else if (parsed && typeof parsed === "object" && "csp-report" in (parsed as Record<string, unknown>)) {
    const missing = validateLegacyReport((parsed as Record<string, unknown>)["csp-report"]);
    if (missing) {
      safeWarn("[csp-report] rejected malformed legacy report", {
        missingField: missing,
        body: truncate(rawBody),
      });
      return new NextResponse(null, { status: 204 });
    }
  } else {
    safeWarn("[csp-report] rejected report with unrecognized shape", {
      missingField: "csp-report",
      body: truncate(rawBody),
    });
    return new NextResponse(null, { status: 204 });
  }

  try {
    console.info("[csp-report] received report", redactQueryStrings(parsed));
  } catch {
// Logging must never turn a bad report into a 500.
  }
// Legacy: { "csp-report": {...} }; Reporting API: array of reports.
  const reports = Array.isArray(parsed) ? parsed : [wrapped];
  for (const report of reports.slice(0, 10)) {
    const fields = pick(report);
    if (fields) secureLogger.warn("CSP violation", fields);
  }

  return new NextResponse(null, { status: 204 });
}
