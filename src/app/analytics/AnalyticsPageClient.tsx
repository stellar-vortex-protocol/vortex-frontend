"use client";

import dynamic from "next/dynamic";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Footer } from "@/components/Footer";
import { Nav } from "@/components/Nav";
import { useLiveIntents } from "@/hooks/useLiveIntents";
import {
  computeAnalytics,
  getStatusDistributionEntries,
  computeShareSeries,
  computeConcentration,
  computeTopMovers,
  type ShareDimension,
  type TopMover,
  type ConcentrationResult,
  type AnalyticsResult,
  type KpiCard,
  type KpiDeltaState,
} from "@/lib/analytics";
import { CHAINS } from "@/lib/marketData";
import { buildAnalyticsCsvBundle, buildShareUrl } from "@/lib/export/analyticsExport";
import { downloadBlob, svgToPng } from "@/lib/export/svgToPng";
import { startExport } from "@/lib/export/runner";
import { secureLogger } from "@/lib/secureLogging";
import { useTranslation } from "@/lib/i18n/I18nProvider";
import { Tooltip } from "@/components/Tooltip";
import { formatUsd } from "./formatUsd";

// ─── Lazy charts (issue #994) ─────────────────────────────────────────────────

function ChartLoading() {
  const { t } = useTranslation();
  return (
    <div role="status" className="h-48 w-full animate-pulse rounded-lg bg-vx-surface/40">
      <span className="sr-only">{t("analytics.chart.loading")}</span>
    </div>
  );
}

// The charts only render once intents have loaded, so they share one chunk that
// stays out of the route's initial bundle. Import AnalyticsCharts nowhere else.
const LineChart = dynamic(() => import("./AnalyticsCharts").then((m) => m.LineChart), {
  ssr: false,
  loading: ChartLoading,
});
const StackedAreaChart = dynamic(() => import("./AnalyticsCharts").then((m) => m.StackedAreaChart), {
  ssr: false,
  loading: ChartLoading,
});
const RouteFlowPanel = dynamic(() => import("./AnalyticsCharts").then((m) => m.RouteFlowPanel), {
  ssr: false,
  loading: ChartLoading,
});
const SlaPanel = dynamic(() => import("./AnalyticsCharts").then((m) => m.SlaPanel), {
  ssr: false,
  loading: ChartLoading,
});

// ─── Sparkline (issue #467) ───────────────────────────────────────────────────

function Sparkline({ data, color = "#4CEBA8" }: { data: number[]; color?: string }) {
  if (data.length < 2) return null;
  const width = 80;
  const height = 28;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = Math.max(max - min, 1);
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - ((v - min) / range) * height;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ─── KPI card (issue #467) ────────────────────────────────────────────────────

const DELTA_COLORS: Record<KpiDeltaState, string> = {
  up: "text-emerald-400",
  down: "text-red-400",
  neutral: "text-vx-muted",
  new: "text-sky-400",
  "no-data": "text-vx-dim",
};

const DELTA_ARROWS: Record<KpiDeltaState, string> = {
  up: "▲",
  down: "▼",
  neutral: "—",
  new: "★",
  "no-data": "",
};

function KpiCardComponent({
  label,
  tooltip,
  card,
}: {
  label: string;
  tooltip: string;
  card: KpiCard;
}) {
  const deltaPercent =
    card.delta !== undefined && card.value !== 0
      ? Math.abs((card.delta / (card.value - card.delta)) * 100)
      : undefined;

  const deltaLabel = buildDeltaAriaLabel(card.state, deltaPercent);

  return (
    <div className="card p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="eyebrow">{label}</div>
        <Tooltip content={tooltip}>
          <button
            type="button"
            className="rounded text-vx-dim hover:text-vx-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent text-xs"
            aria-label={`${label} definition`}
          >
            ⓘ
          </button>
        </Tooltip>
      </div>

      <div className="flex items-end justify-between gap-2">
        <Tooltip content={card.formattedFull}>
          <span className="text-2xl font-semibold text-vx-text num cursor-default">
            {card.formatted}
          </span>
        </Tooltip>
        <Sparkline data={card.sparkline} />
      </div>

      {card.state !== "no-data" && (
        <div
          className={`text-xs ${DELTA_COLORS[card.state]}`}
          aria-label={deltaLabel}
        >
          {DELTA_ARROWS[card.state]}{" "}
          {deltaPercent !== undefined
            ? `${deltaPercent.toFixed(1)}% vs prior period`
            : card.state === "new"
              ? "New activity"
              : "No change"}
        </div>
      )}
    </div>
  );
}

function buildDeltaAriaLabel(state: KpiDeltaState, percent?: number): string {
  if (state === "up") return `Up ${percent?.toFixed(1) ?? "0"}% versus prior period`;
  if (state === "down") return `Down ${percent?.toFixed(1) ?? "0"}% versus prior period`;
  if (state === "neutral") return "No significant change versus prior period";
  if (state === "new") return "New activity — no prior period data";
  return "No prior period data available";
}

// ─── Data-completeness banner (issue #467) ────────────────────────────────────

function DataQualityBanner({
  isCapped,
  datasetSize,
  datasetSince,
}: {
  isCapped: boolean;
  datasetSize: number;
  datasetSince: string | undefined;
}) {
  if (!isCapped) return null;
  const sinceStr = datasetSince
    ? new Date(datasetSince).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "unknown";

  return (
    <aside
      className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300 flex flex-wrap items-center gap-2"
      role="status"
      aria-live="polite"
    >
      <span aria-hidden="true">⚠</span>
      <span>
        Based on the latest{" "}
        <strong className="font-semibold num">{datasetSize}</strong> intents
        {datasetSince && (
          <>
            {" "}(since <time dateTime={datasetSince}>{sinceStr}</time>)
          </>
        )}
        . Data may be partial —{" "}
        <a
          href="https://github.com/stellar-vortex-protocol/vortex-frontend/blob/main/docs/architecture.md"
          className="underline underline-offset-2 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"
          target="_blank"
          rel="noopener noreferrer"
        >
          learn about data limitations
        </a>
        .
      </span>
    </aside>
  );
}

// ─── BarList ──────────────────────────────────────────────────────────────────

function BarList({
  items,
  formatLabel,
  total,
}: {
  items: { label: string; value: number; percent: number; color: string }[];
  formatLabel?: (value: string) => string;
  total: number;
}) {
  const { t } = useTranslation();

  const maxValue = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <div className="text-sm text-vx-muted">{t("analytics.bars.empty")}</div>
      ) : (
        items.map((item) => (
          <div key={item.label} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs text-vx-muted">
              <span className="truncate">
                {formatLabel ? formatLabel(item.label) : item.label}
              </span>
              <span className="num">{formatUsd(item.value)}</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-vx-surface">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(item.value / maxValue) * 100}%`,
                  background: item.color,
                }}
              />
            </div>
            <div className="text-[10px] uppercase tracking-wide text-vx-dim">
              {t("analytics.bars.percent", { percent: Math.round(item.percent) })}
            </div>
          </div>
        ))
      )}
      {total === 0 && (
        <div className="text-xs text-vx-muted">{t("analytics.bars.noVolume")}</div>
      )}
    </div>
  );
}

// ─── StatusBreakdown ──────────────────────────────────────────────────────────

function StatusBreakdown({
  counts,
}: {
  counts: ReturnType<typeof getStatusDistributionEntries>;
}) {
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  const { t } = useTranslation();
  const labels = {
    pending: t("intent.status.pending"),
    accepted: t("intent.status.accepted"),
    filled: t("intent.status.filled"),
    failed: t("intent.status.failed"),
  } as const;

  return (
    <div className="space-y-3">
      {counts.map((item) => (
        <div key={item.status} className="space-y-1.5">
          <div className="flex items-center justify-between gap-3 text-xs text-vx-muted">
            <span>{labels[item.status]}</span>
            <span className="num">{item.count}</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-vx-surface">
            <div
              className="h-full rounded-full"
              style={{
                width: `${total === 0 ? 0 : (item.count / total) * 100}%`,
                background: item.color,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Drives analytics from a Web Worker when available, falling back to a
 * synchronous recompute on the main thread (SSR, tests, old browsers).
 * The worker keeps an incremental aggregator alive and streams snapshots
 * back, so the main thread only ever renders precomputed results.
 */
function useAnalyticsWorker(intents: Parameters<typeof computeAnalytics>[0]) {
  const [snapshot, setSnapshot] = useState<AnalyticsResult | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL("../../lib/analytics/worker.ts", import.meta.url), { type: "module" });
    } catch {
      return;
    }

    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<{ type: string; snapshot?: AnalyticsResult; message?: string }>) => {
      if (event.data?.type === "result" && event.data.snapshot) {
        setSnapshot(event.data.snapshot);
      } else if (event.data?.type === "snapshot" && event.data.snapshot) {
        setSnapshot(event.data.snapshot);
      } else if (event.data?.type === "error") {
        const message = event.data.message ?? "Analytics worker failed";
        console.error("Analytics worker failed", { message });
        setWorkerError(message);
      }
    };
    worker.onerror = (event) => {
      console.error("Analytics worker failed", { message: event.message, error: event.error });
      setWorkerError(event.message || "Analytics worker failed");
    };
    worker.onmessageerror = () => {
      console.error("Analytics worker failed", { message: "Worker message deserialization failed" });
      setWorkerError("Analytics worker message error");
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
      initializedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const worker = workerRef.current;
    if (!worker || workerError) {
      return;
    }

    if (!initializedRef.current) {
      initializedRef.current = true;
      worker.postMessage({ type: "init", intents });
    } else {
      worker.postMessage({ type: "apply", delta: { type: "replace", intents } });
    }
  }, [intents, workerError]);

  return { snapshot, workerError };
}

// ─── Top movers & concentration (issue #468) ──────────────────────────────────

function TopMoversPanel({ movers }: { movers: TopMover[] }) {
  const { t } = useTranslation();
  if (movers.length === 0) {
    return <div className="text-sm text-vx-muted">{t("analytics.movers.empty")}</div>;
  }
  return (
    <ul className="space-y-2 text-xs">
      {movers.map((mover) => (
        <li key={mover.label} className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-vx-text">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: mover.color }}
            />
            <span className="truncate">{mover.label}</span>
          </span>
          <span className="flex shrink-0 items-center gap-3 num">
            <span className="text-vx-muted">
              {t("analytics.movers.change", {
                previous: mover.previousSharePct.toFixed(1),
                current: mover.currentSharePct.toFixed(1),
              })}
            </span>
            <span className={mover.deltaSharePct < 0 ? "text-red-400" : "text-emerald-400"}>
              {mover.deltaSharePct > 0 ? "+" : ""}
              {mover.deltaSharePct.toFixed(1)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConcentrationIndicator({ result }: { result: ConcentrationResult }) {
  const { t } = useTranslation();
  if (result.entities.length === 0) {
    return <div className="text-sm text-vx-muted">{t("analytics.concentration.empty")}</div>;
  }
  const levels = {
    competitive: t("analytics.concentration.competitive"),
    moderate: t("analytics.concentration.moderate"),
    concentrated: t("analytics.concentration.concentrated"),
  } as const;
  return (
    <dl className="grid grid-cols-3 gap-3">
      <div>
        <dt className="eyebrow">HHI</dt>
        <dd className="mt-1 text-xl font-semibold num text-vx-text">{result.hhi}</dd>
        <dd className="text-xs text-vx-muted">{levels[result.level]}</dd>
      </div>
      <div>
        <dt className="eyebrow">{t("analytics.concentration.top1")}</dt>
        <dd className="mt-1 text-xl font-semibold num text-vx-text">{result.top1SharePct}%</dd>
      </div>
      <div>
        <dt className="eyebrow">{t("analytics.concentration.top3")}</dt>
        <dd className="mt-1 text-xl font-semibold num text-vx-text">{result.top3SharePct}%</dd>
      </div>
    </dl>
  );
}

// ─── Export menu (issue #466) ─────────────────────────────────────────────────

function ExportMenu({
  onCsv,
  onPng,
  onCopyLink,
}: {
  onCsv: () => void;
  onPng: (theme: "light" | "dark") => void;
  onCopyLink: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const handleCopyLink = () => {
    onCopyLink();
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Export analytics snapshot"
        className="rounded-lg border border-vx-border bg-vx-surface/60 px-3 py-2 text-xs text-vx-muted hover:bg-vx-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"
      >
        Export ▾
      </button>
      {open && (
        <div
          className="absolute right-0 top-full z-50 mt-1 w-44 rounded-lg border border-vx-border bg-vx-surface shadow-lg"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-vx-text hover:bg-vx-surface/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent rounded-t-lg"
            onClick={() => { onCsv(); setOpen(false); }}
          >
            Download CSV
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-vx-text hover:bg-vx-surface/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"
            onClick={() => { onPng("dark"); setOpen(false); }}
          >
            Download PNG (dark)
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-vx-text hover:bg-vx-surface/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"
            onClick={() => { onPng("light"); setOpen(false); }}
          >
            Download PNG (light)
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-vx-text hover:bg-vx-surface/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent rounded-b-lg"
            onClick={() => { handleCopyLink(); setOpen(false); }}
          >
            {linkCopied ? "Link copied! ✓" : "Copy shareable link"}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function AnalyticsPageClient() {
  const { t } = useTranslation();
  const { intents, isLoading, error } = useLiveIntents();
  const chartRef = useRef<HTMLDivElement>(null);

const { snapshot: workerSnapshot, workerError } = useAnalyticsWorker(intents);
  const fallbackAnalytics = useMemo(
    () => (workerSnapshot ? null : computeAnalytics(intents)),
    [workerSnapshot, intents],
  );
  const analytics = workerSnapshot ?? fallbackAnalytics!;
  const deferredAnalytics = useDeferredValue(analytics);
  const statusEntries = useMemo(
    () => getStatusDistributionEntries(deferredAnalytics.statusCounts),
    [deferredAnalytics.statusCounts],
  );

  const [dimension, setDimension] = useState<ShareDimension>("srcChain");
  const [normalized, setNormalized] = useState(true);
  const deferredIntents = useDeferredValue(intents);
  const shareSeries = useMemo(
    () => computeShareSeries(deferredIntents, dimension),
    [deferredIntents, dimension],
  );
  const topMovers = useMemo(
    () => computeTopMovers(deferredIntents, dimension),
    [deferredIntents, dimension],
  );
  const concentration = useMemo(() => computeConcentration(deferredIntents), [deferredIntents]);

  const chainMeta = useMemo(
    () =>
      CHAINS.reduce<Record<string, { id: string; name: string; color: string }>>(
        (acc, chain) => {
          acc[chain.id] = chain;
          return acc;
        },
        {},
      ),
    [],
  );

  const csvBundle = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return buildAnalyticsCsvBundle(analytics, {
      title: "Vortex Protocol Analytics",
      range: analytics.datasetSince
        ? `${analytics.datasetSince} – ${today}`
        : today,
      generatedAt: new Date().toISOString(),
      network: "mainnet",
      dataCompletenessNote: analytics.isCapped
        ? `Partial dataset: latest ${analytics.datasetSize} intents only`
        : "Full dataset loaded",
    });
void startExport({ format: "csv", filename: `vortex-analytics-${today}.csv`, csv }).catch(
      (err) => {
        secureLogger.error("CSV export failed", err);
      },
    );
  }, [analytics]);

  const handleCsvExport = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`vortex-analytics-${today}.csv`, csvBundle);
  }, [csvBundle]);

  const handlePngExport = useCallback(
    async (theme: "light" | "dark") => {
      const svgEl = chartRef.current?.querySelector("svg");
      if (!svgEl) {
        secureLogger.warn("PNG export: no SVG element found in chart container");
        return;
      }
      try {
        const bg = theme === "light" ? "#ffffff" : "#0f1117";
        const blob = await svgToPng(svgEl as SVGSVGElement, { background: bg });
        const today = new Date().toISOString().slice(0, 10);
        await startExport({
          format: "png",
          filename: `vortex-analytics-${today}.png`,
          blob,
        });
      } catch (err) {
        secureLogger.error("PNG export failed", err);
      }
    },
    [],
  );

  const handleCopyLink = useCallback(() => {
    const url = buildShareUrl({});
    navigator.clipboard.writeText(url).catch((err) => {
      secureLogger.error("Failed to copy shareable link", err);
    });
  }, []);

  const [dimension, setDimension] = useState<ShareDimension>("srcChain");
  const [normalized, setNormalized] = useState(false);
  const shareSeries = useMemo(
    () => computeShareSeries(deferredAnalytics, dimension),
    [deferredAnalytics, dimension],
  );
  const topMovers: TopMover[] = useMemo(
    () => computeTopMovers(deferredAnalytics),
    [deferredAnalytics],
  );
  const concentration: ConcentrationResult = useMemo(
    () => computeConcentration(deferredAnalytics),
    [deferredAnalytics],
  );

  if (isLoading && intents.length === 0) {
    return (
      <div className="min-h-screen">
        <Nav variant="breadcrumb" label={t("nav.analytics")} />
        <main id="main-content" className="mx-auto max-w-6xl px-5 py-12">
          <div className="card p-8 text-sm text-vx-muted">{t("analytics.loading")}</div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen">
        <Nav variant="breadcrumb" label={t("nav.analytics")} />
        <main id="main-content" className="mx-auto max-w-6xl px-5 py-12">
          <div className="card p-8 text-sm text-vx-muted">{t("analytics.error")}</div>
        </main>
        <Footer />
      </div>
    );
  }

  if (intents.length === 0) {
    return (
      <div className="min-h-screen">
        <Nav variant="breadcrumb" label={t("nav.analytics")} />
        <main id="main-content" className="mx-auto max-w-6xl px-5 py-12">
          <div className="card p-8">
            <div className="eyebrow mb-3">{t("analytics.eyebrow")}</div>
            <h1 className="text-3xl font-bold text-vx-text">{t("analytics.empty.title")}</h1>
            <p className="mt-3 max-w-xl text-sm text-vx-muted">{t("analytics.empty.message")}</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Nav variant="breadcrumb" label={t("nav.analytics")} />
      <main id="main-content" className="mx-auto max-w-6xl px-5 py-12">
        {/* Header */}
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="eyebrow mb-3">{t("analytics.eyebrow")}</div>
            <h1 className="text-3xl font-bold text-vx-text">{t("analytics.title")}</h1>
            <p className="mt-2 text-sm text-vx-muted">{t("analytics.subtitle")}</p>
          </div>
          <div className="rounded-lg border border-vx-border bg-vx-surface/60 px-3 py-2 text-xs text-vx-muted">
            {t("analytics.window")}
          </div>
          <ExportMenu
            onCsv={handleCsvExport}
            onPng={handlePngExport}
            onCopyLink={handleCopyLink}
          />
        </div>

        {/* Data-quality banner (issue #467) */}
        <div className="mb-6">
          <DataQualityBanner
            isCapped={analytics.isCapped}
            datasetSize={analytics.datasetSize}
            datasetSince={analytics.datasetSince}
          />
        </div>

        {/* KPI cards with deltas + sparklines (issue #467) */}
        <div className="grid gap-4 md:grid-cols-4">
          <KpiCardComponent
            label="Total Volume"
            tooltip="Cumulative USD volume of all loaded intents."
            card={analytics.kpis.totalVolume}
          />
          <KpiCardComponent
            label="Rolling 7d"
            tooltip="USD volume in the last 7 days."
            card={analytics.kpis.rollingVolume}
          />
          <KpiCardComponent
            label="Intents"
            tooltip="Total number of intents in this dataset."
            card={analytics.kpis.intentCount}
          />
          <KpiCardComponent
            label="Avg. Intent"
            tooltip="Average USD value per intent."
            card={analytics.kpis.averageSize}
          />
        </div>

        {/* Volume chart + status breakdown */}
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.5fr_0.9fr]">
          <div className="card p-5" ref={chartRef}>
            <div className="mb-4 flex items-center justify-between gap-4">
              <div>
                <div className="eyebrow">{t("analytics.volume.eyebrow")}</div>
                <h2 className="mt-2 text-lg font-semibold text-vx-text">{t("analytics.volume.title")}</h2>
              </div>
            </div>
            {workerError ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300" role="alert">
                Analytics worker failed. Please refresh to retry.
              </div>
            ) : (
              <LineChart points={analytics.volumeOverTime} />
            )}
          </div>

          <div className="card p-5">
            <div className="eyebrow">{t("analytics.status.eyebrow")}</div>
            <h2 className="mt-2 text-lg font-semibold text-vx-text">{t("analytics.status.title")}</h2>
            <div className="mt-4">
              <StatusBreakdown counts={statusEntries} />
            </div>
          </div>
        </div>

        {/* Chain & token breakdowns */}
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <div className="eyebrow">{t("analytics.chains.eyebrow")}</div>
            <h2 className="mt-2 text-lg font-semibold text-vx-text">{t("analytics.chains.title")}</h2>
            <div className="mt-4">
              <BarList
                items={analytics.chainBreakdown}
                formatLabel={(value) => chainMeta[value]?.name ?? value}
                total={analytics.totalVolumeUsd}
              />
            </div>
          </div>

          <div className="card p-5">
            <div className="eyebrow">{t("analytics.tokens.eyebrow")}</div>
            <h2 className="mt-2 text-lg font-semibold text-vx-text">{t("analytics.tokens.title")}</h2>
            <div className="mt-4">
              <BarList
                items={analytics.destinationTokenBreakdown}
                total={analytics.totalVolumeUsd}
              />
            </div>
          </div>
        </div>

        {/* Route flow visualization (issue #464) */}
        <div className="mt-8 card p-5">
          <div className="eyebrow">Route flow</div>
          <h2 className="mt-2 text-lg font-semibold text-vx-text">
            Chain → destination token flow
          </h2>
          <p className="mt-1 text-xs text-vx-muted">
            Click any cell to explore those intents. Use the threshold slider to group
            small routes into &quot;Other&quot;.
          </p>
          <div className="mt-4">
            <RouteFlowPanel sankeyData={analytics.sankeyData} chainMeta={chainMeta} />
          </div>
        </div>

        {/* Legacy top-routes table */}
        <div className="mt-8 card p-5">
          <div className="eyebrow">{t("analytics.routes.eyebrow")}</div>
          <h2 className="mt-2 text-lg font-semibold text-vx-text">{t("analytics.routes.title")}</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-vx-muted uppercase tracking-wide text-[10px]">
                <tr>
                  <th className="pb-3 pr-4">{t("analytics.routes.route")}</th>
                  <th className="pb-3 pr-4">{t("analytics.routes.volume")}</th>
                  <th className="pb-3 pr-4">{t("analytics.routes.intents")}</th>
                </tr>
              </thead>
              <tbody>
                {analytics.routeBreakdown.map((route) => (
                  <tr
                    key={`${route.sourceChain}-${route.destinationToken}`}
                    className="border-t border-vx-border/80 text-vx-text"
                  >
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ background: route.color }}
                        />
                        <span>
                          {chainMeta[route.sourceChain]?.name ?? route.sourceChain} →{" "}
                          {route.destinationToken}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pr-4 num">{formatUsd(route.value)}</td>
                    <td className="py-3 pr-4 num">{route.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Issue #468: Market-share trends ────────────────────────────── */}
        <div className="mt-8 card p-5">
          <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="eyebrow">Market share trends</div>
              <h2 className="mt-2 text-lg font-semibold text-vx-text">Share over time</h2>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {/* Dimension selector */}
              {(["srcChain", "dstToken", "solver"] as ShareDimension[]).map((dim) => (
                <button
                  key={dim}
                  type="button"
                  onClick={() => setDimension(dim)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    dimension === dim
                      ? "bg-vx-sage-bg text-vx-sage border border-vx-sage/30"
                      : "bg-vx-surface/50 text-vx-muted border border-vx-border hover:text-vx-text"
                  }`}
                  aria-pressed={dimension === dim}
                >
                  {dim === "srcChain" ? "Source Chain" : dim === "dstToken" ? "Dest Token" : "Solver"}
                </button>
              ))}
              {/* Normalise toggle */}
              <button
                type="button"
                onClick={() => setNormalized((v) => !v)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  normalized
                    ? "bg-vx-sage-bg text-vx-sage border border-vx-sage/30"
                    : "bg-vx-surface/50 text-vx-muted border border-vx-border hover:text-vx-text"
                }`}
                aria-pressed={normalized}
              >
                100% normalised
              </button>
            </div>
          </div>
          <StackedAreaChart
            seriesData={shareSeries.series}
            entities={shareSeries.entities}
            colors={shareSeries.colors}
            normalized={normalized}
          />
        </div>

        {/* ── Issue #468: Top movers + Concentration ──────────────────────── */}
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <div className="eyebrow">Top movers (7d vs previous 7d)</div>
            <h2 className="mt-2 text-lg font-semibold text-vx-text">Largest share shifts</h2>
            <div className="mt-4">
              <TopMoversPanel movers={topMovers} />
            </div>
          </div>

          <div className="card p-5">
            <div className="eyebrow">Solver concentration</div>
            <h2 className="mt-2 text-lg font-semibold text-vx-text">HHI & top-1/top-3 share</h2>
            <div className="mt-4">
              <ConcentrationIndicator result={concentration} />
            </div>
          </div>
        </div>

        {/* Fill-time / SLA panel (issue #465) */}
        <div className="mt-8 card p-5">
          <div className="eyebrow">Fill-time &amp; SLA</div>
          <h2 className="mt-2 text-lg font-semibold text-vx-text">
            Fill-time distribution &amp; success-rate SLA
          </h2>
          <p className="mt-1 text-xs text-vx-muted">
            How fast and reliably intents are filled.
          </p>
          <div className="mt-4">
            <SlaPanel data={analytics.slaPanel} />
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
