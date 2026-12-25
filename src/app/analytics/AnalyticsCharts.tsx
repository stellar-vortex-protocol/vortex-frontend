"use client";

/**
 * SVG chart panels for /analytics. Loaded with `next/dynamic` from
 * AnalyticsPageClient; a static import would pull them back into the route's
 * initial bundle.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import {
  SLA_THRESHOLDS,
  type SankeyData,
  type ShareSeriesPoint,
  type SlaPanelData,
} from "@/lib/analytics";
import { downloadBlob, svgToPng } from "@/lib/export/svgToPng";
import { secureLogger } from "@/lib/secureLogging";
import { useTranslation } from "@/lib/i18n/I18nProvider";
import { Tooltip } from "@/components/Tooltip";
import { formatUsd } from "./formatUsd";

// ─── LineChart ────────────────────────────────────────────────────────────────

export function LineChart({ points }: { points: { date: string; totalVolumeUsd: number }[] }) {
  const { t } = useTranslation();
  const reducedMotion =
    typeof window !== "undefined" &&
    document.documentElement.dataset["motion"] === "reduce";
  const width = 640;
  const height = 180;
  const padding = 24;

  if (points.length === 0) {
    return <div className="text-sm text-vx-muted">{t("analytics.chart.empty")}</div>;
  }

  const maxValue = Math.max(...points.map((p) => p.totalVolumeUsd), 1);
  const minValue = Math.min(...points.map((p) => p.totalVolumeUsd), 0);
  const range = Math.max(maxValue - minValue, 1);

  const path = points
    .map((point, index) => {
      const x =
        padding +
        (index / Math.max(points.length - 1, 1)) * (width - padding * 2);
      const y =
        height -
        padding -
        ((point.totalVolumeUsd - minValue) / range) * (height - padding * 2);
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full"
        role="img"
        aria-label={t("analytics.chart.aria")}
      >
        <g>
          {Array.from({ length: 4 }).map((_, index) => {
            const y = padding + (index / 3) * (height - padding * 2);
            return (
              <line
                key={y}
                x1={padding}
                x2={width - padding}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="1"
              />
            );
          })}
          <path
            d={path}
            fill="none"
            stroke="#4CEBA8"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={reducedMotion ? "" : "transition-all duration-300"}
          />
        </g>
      </svg>
      <div className="mt-2 grid grid-cols-3 gap-2 text-[10px] uppercase tracking-wide text-vx-muted">
        {points.slice(0, 3).map((point) => (
          <div key={point.date} className="num">
            {new Date(point.date).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Market-share trends (issue #468) ─────────────────────────────────────────

/** Stacked areas per entity: share of volume when `normalized`, else raw USD. */
export function StackedAreaChart({
  seriesData,
  entities,
  colors,
  normalized,
}: {
  seriesData: ShareSeriesPoint[];
  entities: string[];
  colors: Record<string, string>;
  normalized: boolean;
}) {
  const { t } = useTranslation();
  const width = 640;
  const height = 180;

  if (seriesData.length === 0 || entities.length === 0) {
    return <div className="text-sm text-vx-muted">{t("analytics.share.empty")}</div>;
  }

  const valueOf = (point: ShareSeriesPoint, entity: string) =>
    (normalized ? point.shares[entity] : point.volumes[entity]) ?? 0;
  // A single day has no width, so draw it as a flat band.
  const points = seriesData.length === 1 ? [...seriesData, ...seriesData] : seriesData;
  const max = normalized
    ? 100
    : Math.max(...points.map((p) => entities.reduce((sum, e) => sum + valueOf(p, e), 0)), 1);
  const at = (value: number, index: number) =>
    `${((index / (points.length - 1)) * width).toFixed(1)} ${(height - (value / max) * height).toFixed(1)}`;

  let base = points.map(() => 0);
  const areas = entities.map((entity) => {
    const bottom = base;
    const top = points.map((p, i) => (bottom[i] ?? 0) + valueOf(p, entity));
    base = top;
    const upper = top.map(at);
    const lower = bottom.map(at).reverse();
    return { entity, path: `M${[...upper, ...lower].join(" L")} Z` };
  });

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full"
        role="img"
        aria-label={t("analytics.share.aria")}
      >
        {areas.map(({ entity, path }) => (
          <path key={entity} d={path} fill={colors[entity]} fillOpacity={0.7} />
        ))}
      </svg>
      <ul className="mt-3 flex flex-wrap gap-3 text-xs text-vx-muted">
        {entities.map((entity) => (
          <li key={entity} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: colors[entity] }}
            />
            {entity}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── SLA Panel (issue #465) ───────────────────────────────────────────────────

export function SlaPanel({ data }: { data: SlaPanelData }) {
  const { percentiles, histogram, sla, filledCount, pendingCount, clampedCount, successRateMovingAvg } = data;

  if (filledCount === 0) {
    return (
      <div className="text-sm text-vx-muted" role="status">
        No filled intents with fill-time data available yet.
      </div>
    );
  }

  const binLabel = (lower: number, upper: number) =>
    upper === Number.POSITIVE_INFINITY ? `${lower}s+` : `${lower}–${upper}s`;

  const maxBinCount = Math.max(...histogram.map((b) => b.count), 1);

  return (
    <div className="space-y-6">
      {/* Percentile cards */}
      <div>
        <p className="mb-1 text-[10px] uppercase tracking-wide text-vx-dim">
          Nearest-rank percentile — p50 means 50% of fills completed within this time.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {(
            [
              { label: "p50 (median)", value: percentiles.p50, pass: sla.p50, threshold: SLA_THRESHOLDS.p50MaxSeconds },
              { label: "p90", value: percentiles.p90, pass: sla.p90, threshold: SLA_THRESHOLDS.p90MaxSeconds },
              { label: "p99", value: percentiles.p99, pass: sla.p99, threshold: SLA_THRESHOLDS.p99MaxSeconds },
            ] as const
          ).map(({ label, value, pass, threshold }) => (
            <div
              key={label}
              className={`rounded-lg border p-3 ${pass ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"}`}
            >
              <div className="eyebrow">{label}</div>
              <div className="mt-1 text-xl font-semibold num text-vx-text">
                {value.toFixed(1)}s
              </div>
              <div
                className={`mt-1 flex items-center gap-1 text-xs font-medium ${pass ? "text-emerald-400" : "text-red-400"}`}
                aria-label={`${label}: ${pass ? "Pass" : "Fail"} — SLA threshold is ${threshold} seconds`}
              >
                <span aria-hidden="true">{pass ? "✓" : "✗"}</span>
                {pass ? "Pass" : "Fail"} (SLA: {threshold}s)
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Histogram */}
      <div>
        <div className="eyebrow mb-2">Fill-time distribution</div>
        <div className="flex items-end gap-1 h-24" role="img" aria-label="Fill-time histogram">
          {histogram.map((bin) => (
            <Tooltip
              key={`${bin.lower}-${bin.upper}`}
              content={`${binLabel(bin.lower, bin.upper)}: ${bin.count} intent(s)`}
            >
              <div className="flex flex-1 flex-col items-center gap-1 cursor-default">
                <div
                  className="w-full rounded-t"
                  style={{
                    height: `${(bin.count / maxBinCount) * 80}px`,
                    background: bin.count > 0 ? "#4CEBA8" : "rgba(255,255,255,0.08)",
                  }}
                />
                <span className="text-[8px] text-vx-dim rotate-0 leading-none">
                  {bin.lower}s
                </span>
              </div>
            </Tooltip>
          ))}
        </div>
        <div className="mt-1 text-[10px] text-vx-dim">Time to fill (seconds)</div>
      </div>

      {/* Success rate sparkline */}
      {successRateMovingAvg.length > 1 && (
        <div>
          <div className="eyebrow mb-2">Success rate (7-day moving avg.)</div>
          <div className="h-20">
            <svg
              viewBox={`0 0 400 60`}
              className="w-full h-full"
              role="img"
              aria-label="7-day moving average success rate chart"
            >
              {(() => {
                const pts = successRateMovingAvg;
                const path = pts
                  .map((p, i) => {
                    const x = (i / Math.max(pts.length - 1, 1)) * 400;
                    const y = 60 - (p.rate / 100) * 60;
                    return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
                  })
                  .join(" ");
                return (
                  <path
                    d={path}
                    fill="none"
                    stroke="#4CEBA8"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })()}
            </svg>
          </div>
        </div>
      )}

      {/* Data quality notes */}
      <div className="space-y-1 text-[11px] text-vx-dim">
        {pendingCount > 0 && (
          <p>{pendingCount} still-pending intent(s) excluded from fill-time stats.</p>
        )}
        {clampedCount > 0 && (
          <p>{clampedCount} intent(s) with negative duration clamped to 0 (clock skew).</p>
        )}
        <p>{filledCount} filled intent(s) included in analysis.</p>
      </div>
    </div>
  );
}

// ─── Route Flow / Sankey (issue #464) ─────────────────────────────────────────

export function RouteFlowPanel({
  sankeyData,
  chainMeta,
}: {
  sankeyData: SankeyData;
  chainMeta: Record<string, { id: string; name: string; color: string }>;
}) {
  const [minVolumeThreshold, setMinVolumeThreshold] = useState(0);
  const [showTable, setShowTable] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const flowContainerRef = useRef<HTMLDivElement>(null);

  const handlePngExport = useCallback(async () => {
    const svgEl = flowContainerRef.current?.querySelector("svg");
    if (!svgEl) {
      secureLogger.warn("Sankey PNG export: no SVG element found in flow container");
      return;
    }
    const isLight =
      typeof document !== "undefined" &&
      document.documentElement.dataset["theme"] === "light";
    const bg = isLight ? "#ffffff" : "#0f1117";
    try {
      const blob = await svgToPng(svgEl as SVGSVGElement, { background: bg });
      const today = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `vortex-route-flow-${today}.png`);
    } catch (err) {
      secureLogger.error("Sankey PNG export failed", err);
    }
  }, []);

  const { nodes, links, totalValue } = sankeyData;

  const chainNodes = nodes.filter((n) => n.id.startsWith("chain:"));
  const tokenNodes = nodes.filter((n) => n.id.startsWith("token:"));

  const filteredLinks = links.filter((l) => l.value >= minVolumeThreshold);

  // Matrix heatmap data
  const heatmapRows = useMemo(() => {
    return chainNodes.map((chainNode) => ({
      chainNode,
      cells: tokenNodes.map((tokenNode) => {
        const link = filteredLinks.find(
          (l) => l.sourceId === chainNode.id && l.targetId === tokenNode.id,
        );
        return { tokenNode, link };
      }),
    }));
  }, [chainNodes, tokenNodes, filteredLinks]);

  const maxCellValue = Math.max(...filteredLinks.map((l) => l.value), 1);

  const handleExploreClick = useCallback(
    (chainId: string, tokenSymbol: string) => {
      const params = new URLSearchParams();
      params.set("chain", chainId);
      params.set("q", `token:${tokenSymbol}`);
      window.location.href = `/explore?${params.toString()}`;
    },
    [],
  );

  if (nodes.length === 0) {
    return <div className="text-sm text-vx-muted">No route data available.</div>;
  }

  return (
    <div className="space-y-4">
      {/* Threshold slider */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-vx-muted">
        <label htmlFor="vol-threshold" className="shrink-0">
          Min. volume threshold:
        </label>
        <input
          id="vol-threshold"
          type="range"
          min={0}
          max={Math.round(totalValue / 10)}
          step={Math.max(1, Math.round(totalValue / 100))}
          value={minVolumeThreshold}
          onChange={(e) => setMinVolumeThreshold(Number(e.target.value))}
          className="w-32 accent-vx-accent"
          aria-label="Minimum volume threshold to show a route"
        />
        <span className="num">{formatUsd(minVolumeThreshold)}</span>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="ml-auto rounded border border-vx-border bg-vx-surface px-2 py-1 text-xs hover:bg-vx-surface/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"
          aria-pressed={showTable}
        >
          {showTable ? "Hide table" : "Show table"}
        </button>
      </div>

      {/* Heatmap / matrix */}
      {!showTable && (
        <div
          className="overflow-x-auto"
          role="img"
          aria-label="Route flow heatmap: source chains vs destination tokens"
        >
          <table className="border-separate border-spacing-1 text-xs">
            <thead>
              <tr>
                <th className="text-left text-vx-muted pr-2 font-normal">
                  <span className="sr-only">Source chain</span>
                </th>
                {tokenNodes.map((tn) => (
                  <th
                    key={tn.id}
                    className="text-center text-vx-muted font-normal pb-1 px-1"
                    scope="col"
                    style={{ color: tn.color }}
                  >
                    {tn.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {heatmapRows.map(({ chainNode, cells }) => (
                <tr key={chainNode.id}>
                  <th
                    scope="row"
                    className="text-left text-vx-muted font-normal pr-2 whitespace-nowrap"
                    style={{ color: chainNode.color }}
                  >
                    {chainMeta[chainNode.id.replace("chain:", "")]?.name ??
                      chainNode.label}
                  </th>
                  {cells.map(({ tokenNode, link }) => {
                    const opacity = link
                      ? 0.15 + (link.value / maxCellValue) * 0.85
                      : 0;
                    const isFocused =
                      focusedId === `${chainNode.id}→${tokenNode.id}`;
                    return (
                      <td key={tokenNode.id} className="p-0">
                        {link ? (
                          <Tooltip
                            content={`${chainNode.label} → ${tokenNode.label}: ${formatUsd(link.value)} across ${link.count} intent(s) (${((link.value / totalValue) * 100).toFixed(1)}%)`}
                          >
                            <button
                              type="button"
                              className={`h-8 w-14 rounded transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent ${isFocused ? "ring-2 ring-vx-accent" : ""}`}
                              style={{
                                background: chainNode.color,
                                opacity,
                              }}
                              onFocus={() =>
                                setFocusedId(`${chainNode.id}→${tokenNode.id}`)
                              }
                              onBlur={() => setFocusedId(null)}
                              onClick={() =>
                                handleExploreClick(
                                  chainNode.id.replace("chain:", ""),
                                  tokenNode.label,
                                )
                              }
                              aria-label={`${chainNode.label} to ${tokenNode.label}: ${formatUsd(link.value)}, ${link.count} intent(s). Click to explore.`}
                            />
                          </Tooltip>
                        ) : (
                          <div
                            className="h-8 w-14 rounded"
                            style={{
                              background: "rgba(255,255,255,0.04)",
                            }}
                            aria-hidden="true"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Table alternative */}
      {showTable && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-xs" aria-label="All routes sortable table">
            <thead className="text-vx-muted uppercase tracking-wide text-[10px]">
              <tr>
                <th className="pb-3 pr-4">Route</th>
                <th className="pb-3 pr-4">Volume</th>
                <th className="pb-3 pr-4">Intents</th>
                <th className="pb-3 pr-4">Share</th>
                <th className="pb-3">Explore</th>
              </tr>
            </thead>
            <tbody>
              {filteredLinks.map((link) => {
                const chainId = link.sourceId.replace("chain:", "");
                const tokenSymbol = link.targetId.replace("token:", "");
                const chainName =
                  chainMeta[chainId]?.name ?? chainId;
                return (
                  <tr
                    key={`${link.sourceId}-${link.targetId}`}
                    className="border-t border-vx-border/80 text-vx-text"
                  >
                    <td className="py-2 pr-4">
                      {chainName} → {tokenSymbol}
                    </td>
                    <td className="py-2 pr-4 num">{formatUsd(link.value)}</td>
                    <td className="py-2 pr-4 num">{link.count}</td>
                    <td className="py-2 pr-4 num">
                      {((link.value / totalValue) * 100).toFixed(1)}%
                    </td>
                    <td className="py-2">
                      <button
                        type="button"
                        onClick={() => handleExploreClick(chainId, tokenSymbol)}
                        className="text-vx-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent text-xs"
                        aria-label={`Explore ${chainName} to ${tokenSymbol} intents`}
                      >
                        Explore →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
