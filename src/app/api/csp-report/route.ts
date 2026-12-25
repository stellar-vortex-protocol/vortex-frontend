import { secureLogger } from "@/lib/secureLogging";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8 * 1024;
const FIELD_MAX = 200;

/** Drop query string / fragment (may carry sensitive data) and cap length. */
function redact(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.split(/[?#]/)[0]!.slice(0, FIELD_MAX);
}

function pick(report: unknown) {
  if (typeof report !== "object" || report === null) return null;
  const r = report as Record<string, unknown>;
  // Reporting API wraps the report as { type: "csp-violation", body: {...} }.
  const body = (typeof r.body === "object" && r.body !== null ? r.body : r) as Record<string, unknown>;
  return {
    violatedDirective: redact(body["violated-directive"] ?? body.violatedDirective ?? body.effectiveDirective),
    blockedUri: redact(body["blocked-uri"] ?? body.blockedURL),
    documentUri: redact(body["document-uri"] ?? body.documentURL),
  };
}

/** POST /api/csp-report — collects CSP violation reports. */
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 204 });

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    console.warn("CSP report rejected: invalid JSON");
    return Response.json({ error: "invalid-json" }, { status: 400 });
  }

  const wrapped =
    typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)["csp-report"]
      : undefined;
  if (!Array.isArray(parsed) && (typeof wrapped !== "object" || wrapped === null || Array.isArray(wrapped))) {
    console.warn("CSP report rejected: missing csp-report object");
    return Response.json({ error: "missing-csp-report" }, { status: 400 });
  }

  // Legacy: { "csp-report": {...} }; Reporting API: array of reports.
  const reports = Array.isArray(parsed) ? parsed : [wrapped];
  for (const report of reports.slice(0, 10)) {
    const fields = pick(report);
    if (fields) secureLogger.warn("CSP violation", fields);
  }

  return new Response(null, { status: 204 });
}
