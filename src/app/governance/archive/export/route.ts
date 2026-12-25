import { getGovernanceProposals } from "@/lib/governanceStore";
import {
  archiveProposalQuery,
  buildArchiveCsv,
  filterArchiveProposals,
  type ArchiveSearchParams,
} from "@/lib/governanceArchive";
import { DEFAULT_LOCALE, translate } from "@/lib/i18n";

const CSV_HEADER = 'id,title,status,category,votesFor,votesAgainst,votesAbstain,createdAt';

function csvEscape(value: unknown): string {
  const str = value == null ? '' : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function toCsvRow(p: {
  id: string;
  title: string;
  status: string;
  category?: string;
  votesFor: number;
  votesAgainst: number;
  votesAbstain?: number;
  createdAt?: string;
}): string {
  return [
    p.id,
    p.title,
    p.status,
    p.category ?? '',
    p.votesFor,
    p.votesAgainst,
    p.votesAbstain ?? 0,
    p.createdAt ?? '',
  ]
    .map(csvEscape)
    .join(',');
}

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const sp = url.searchParams;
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
  const searchParams: ArchiveSearchParams = Object.fromEntries(url.searchParams.entries());

  const encoder = new TextEncoder();

const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`${CSV_HEADER}\n`));
    },
    async pull(controller) {
      // Read the archive source lazily and stream rows as they are produced
      // rather than concatenating the whole payload into one string.
      const proposals = filterArchiveProposals(
        getGovernanceProposals(archiveProposalQuery(params)),
        searchParams,
      );
      for (const p of proposals) {
        controller.enqueue(encoder.encode(`${toCsvRow(p)}\n`));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="governance-archive.csv"',
    },
  });
}
