import { getGovernanceProposals } from "@/lib/governanceStore";
import { archiveProposalQuery, buildArchiveCsv, type ArchiveSearchParams } from "@/lib/governanceArchive";
import { DEFAULT_LOCALE, translate } from "@/lib/i18n";

// `page.tsx` cannot set response headers, so the CSV download lives in a
// sibling route handler that shares the page's filter logic.
export const dynamic = "force-dynamic";

function parseDateParam(value: string | null): number | null | undefined {
  if (value === null || value.trim() === "") return undefined;
  const ts = Date.parse(value);
  return Number.isNaN(ts) ? null : ts;
}

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

export function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const from = parseDateParam(sp.get("from"));
  const to = parseDateParam(sp.get("to"));
  if (from === null || to === null) {
    return badRequest(translate(DEFAULT_LOCALE, "governance.archive.export.invalidDate"));
  }
  if (from !== undefined && to !== undefined && from > to) {
    return badRequest(translate(DEFAULT_LOCALE, "governance.archive.export.invertedRange"));
  }
  const params: ArchiveSearchParams = {};
  for (const key of ["status", "category", "from", "to", "q", "sort"] as const) {
    const value = sp.get(key);
    if (value !== null) params[key] = value;
  }

  return new Response(buildArchiveCsv(getGovernanceProposals(archiveProposalQuery(params)), params), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="governance-archive.csv"',
      "Cache-Control": "no-store",
    },
  });
}
