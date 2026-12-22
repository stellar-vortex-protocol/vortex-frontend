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

type RejectReason =
  | "unreadable-body"
  | "too-large"
  | "invalid-json"
  | "empty-report"
  | "invalid-shape"
  | "missing-field";

/** Records why a payload was dropped. Never pass the report body itself. */
function logRejected(reason: RejectReason, documentUri?: string) {
  secureLogger.warn("CSP report rejected", documentUri ? { reason, documentUri } : { reason });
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

function handleReports(text: string) {
  if (text.length > MAX_BODY_BYTES) return logRejected("too-large");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return logRejected("invalid-json");
  }

  const wrapped = (parsed as Record<string, unknown> | null)?.["csp-report"];
  // Legacy: { "csp-report": {...} }; Reporting API: array of reports.
  const reports = Array.isArray(parsed) ? parsed : [wrapped ?? parsed];
  if (reports.length === 0) return logRejected("empty-report");

  for (const report of reports.slice(0, 10)) {
    const fields = pick(report);
    if (!fields) logRejected("invalid-shape");
    else if (!fields.violatedDirective) logRejected("missing-field", fields.documentUri);
    else secureLogger.warn("CSP violation", fields);
  }
}

/** POST /api/csp-report — collects CSP violation reports. Always answers 204. */
export async function POST(request: Request) {
  let text: string | null = null;
  try {
    text = await request.text();
  } catch {
    logRejected("unreadable-body");
  }
  if (text !== null) handleReports(text);
  return new Response(null, { status: 204 });
}
