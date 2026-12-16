"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type {
  DetailedForecast,
  FlowThresholds,
  FlowUnit,
  HydrographPoint,
} from "@/lib/types";
import { formatFlowValue, statusLabel } from "./FlowBar";

interface HydrographChartProps {
  points: HydrographPoint[];
  forecast: DetailedForecast | null;
  unit: FlowUnit;
  thresholds: FlowThresholds;
  loading: boolean;
}

interface UnifiedPoint {
  time: string;
  value: number;
  kind: "observed" | "predicted";
  hoursAhead?: number;
  low?: number;
  high?: number;
  status?: string;
}

export function HydrographChart({
  points,
  forecast,
  unit,
  thresholds,
  loading,
}: HydrographChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="hydrograph-box">
        <div className="hydrograph-meta">
          <span>Loading 48-hour hydrograph &amp; 10-year historical forecast…</span>
        </div>
        <div style={{ height: 168 }} />
      </div>
    );
  }

  const forecastPts = forecast?.forecastPoints ?? [];
  if (points.length < 2 && forecastPts.length === 0) {
    return (
      <div className="hydrograph-box">
        <div className="hydrograph-meta">
          <span>48-hour continuous hydrograph is not currently published for this gauge.</span>
        </div>
      </div>
    );
  }

  const unified: UnifiedPoint[] = [
    ...points.map((p) => ({
      time: p.time,
      value: p.value,
      kind: "observed" as const,
    })),
    ...forecastPts.map((fp) => ({
      time: fp.time,
      value: fp.value,
      kind: "predicted" as const,
      hoursAhead: fp.hoursAhead,
      low: fp.low,
      high: fp.high,
      status: statusLabel(fp.status),
    })),
  ];

  const obsCount = points.length;
  const timesMs = unified.map((p) => Date.parse(p.time));
  const minT = Math.min(...timesMs);
  const maxT = Math.max(...timesMs);
  const spanT = Math.max(1, maxT - minT);

  const seasonalMedian = forecast?.seasonal?.median ?? null;
  const allVals = [
    ...unified.map((p) => p.value),
    ...forecastPts.map((p) => p.low),
    ...forecastPts.map((p) => p.high),
    ...(seasonalMedian !== null ? [seasonalMedian] : []),
  ];
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);

  const yMin = Math.max(0, Math.min(minVal, thresholds.optimalLow) * 0.85);
  const yMax = Math.max(maxVal * 1.12, thresholds.optimalHigh * 1.05, yMin + 1);

  const width = 488;
  const height = 160;
  const padX = 6;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const toX = (ms: number) => padX + ((ms - minT) / spanT) * innerW;
  const toY = (v: number) =>
    padY + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  // Observed polyline & area
  const obsPath = points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${toX(Date.parse(p.time)).toFixed(1)},${toY(
          p.value
        ).toFixed(1)}`
    )
    .join(" ");

  const obsArea =
    points.length > 1
      ? `${obsPath} L${toX(Date.parse(points[points.length - 1].time)).toFixed(
          1
        )},${(padY + innerH).toFixed(1)} L${toX(Date.parse(points[0].time)).toFixed(
          1
        )},${(padY + innerH).toFixed(1)} Z`
      : "";

  // Forecast polyline & confidence polygon anchored at the last observed point
  const anchorObs = points[points.length - 1];
  const predSeries: Array<{ ms: number; value: number; low: number; high: number }> = [];
  if (anchorObs && forecastPts.length > 0) {
    predSeries.push({
      ms: Date.parse(anchorObs.time),
      value: anchorObs.value,
      low: anchorObs.value,
      high: anchorObs.value,
    });
  }
  for (const fp of forecastPts) {
    predSeries.push({
      ms: Date.parse(fp.time),
      value: fp.value,
      low: fp.low,
      high: fp.high,
    });
  }

  const predPath = predSeries
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${toX(p.ms).toFixed(1)},${toY(p.value).toFixed(1)}`
    )
    .join(" ");

  const confidencePolygon =
    predSeries.length > 1
      ? [
          ...predSeries.map((p) => `${toX(p.ms).toFixed(1)},${toY(p.high).toFixed(1)}`),
          ...[...predSeries]
            .reverse()
            .map((p) => `${toX(p.ms).toFixed(1)},${toY(p.low).toFixed(1)}`),
        ].join(" ")
      : "";

  const nowX = anchorObs ? toX(Date.parse(anchorObs.time)) : padX;

  const optTop = Math.max(padY, Math.min(padY + innerH, toY(thresholds.optimalHigh)));
  const optBot = Math.max(padY, Math.min(padY + innerH, toY(thresholds.optimalLow)));
  const medianY =
    seasonalMedian !== null
      ? Math.max(padY, Math.min(padY + innerH, toY(seasonalMedian)))
      : null;

  const defaultIdx = obsCount > 0 ? obsCount - 1 : unified.length - 1;
  const activeIdx = hoverIdx !== null ? hoverIdx : defaultIdx;
  const activePt = unified[activeIdx] ?? unified[unified.length - 1];
  const activeX = toX(Date.parse(activePt.time));
  const activeY = toY(activePt.value);

  const direction = forecast?.direction ?? "steady";

  const formatShortTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="hydrograph-box">
      <div className="hydrograph-meta">
        <span className="mono">
          <strong>
            {formatFlowValue(activePt.value, unit)} {unit.toUpperCase()}
          </strong>{" "}
          {activePt.kind === "predicted" ? (
            <span style={{ color: "var(--status-low-text)" }}>
              (Est +{activePt.hoursAhead}h
              {activePt.low !== undefined && activePt.high !== undefined
                ? ` · ${formatFlowValue(activePt.low, unit)}–${formatFlowValue(
                    activePt.high,
                    unit
                  )}`
                : ""}
              )
            </span>
          ) : (
            <span>· Observed</span>
          )}{" "}
          · {formatShortTime(activePt.time)}
        </span>

        <span
          className="mono"
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        >
          {direction === "rising" && (
            <ArrowUpRight size={14} color="var(--status-high-text)" />
          )}
          {direction === "dropping" && (
            <ArrowDownRight size={14} color="var(--accent-text)" />
          )}
          {direction === "steady" && (
            <ArrowRight size={14} color="var(--text-muted)" />
          )}
          {forecast
            ? `72h: ${formatFlowValue(forecast.projected72h, unit)} ${unit.toUpperCase()}`
            : direction}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="hydrograph-svg"
        role="img"
        aria-label="48-hour observed hydrograph and 72-hour predictive flow trend"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / rect.width;
          const targetMs = minT + Math.max(0, Math.min(1, relX)) * spanT;
          let closest = 0;
          let best = Infinity;
          for (let i = 0; i < timesMs.length; i++) {
            const d = Math.abs(timesMs[i] - targetMs);
            if (d < best) {
              best = d;
              closest = i;
            }
          }
          setHoverIdx(closest);
        }}
      >
        <defs>
          <linearGradient id="hydroFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Optimal zone band */}
        {optBot > optTop && (
          <rect
            x={padX}
            y={optTop}
            width={innerW}
            height={optBot - optTop}
            fill="var(--status-optimal)"
            fillOpacity="0.08"
          />
        )}

        {/* Horizontal grid lines */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="var(--border-subtle)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padY + innerH / 2}
          x2={width - padX}
          y2={padY + innerH / 2}
          stroke="var(--border-subtle)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={padY + innerH}
          x2={width - padX}
          y2={padY + innerH}
          stroke="var(--border-default)"
        />

        {/* 10-year historical seasonal median reference line */}
        {medianY !== null && (
          <line
            x1={padX}
            y1={medianY}
            x2={width - padX}
            y2={medianY}
            stroke="var(--text-muted)"
            strokeOpacity="0.55"
            strokeDasharray="2 4"
            strokeWidth="1.2"
          />
        )}

        {/* Observed 48h area + line */}
        {obsArea && <path d={obsArea} fill="url(#hydroFill)" />}
        {obsPath && (
          <path
            d={obsPath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Forecast confidence envelope + dashed 72h curve */}
        {confidencePolygon && (
          <polygon
            points={confidencePolygon}
            fill="var(--status-low)"
            fillOpacity="0.16"
          />
        )}
        {predPath && (
          <path
            d={predPath}
            fill="none"
            stroke="var(--status-low)"
            strokeWidth="2.1"
            strokeDasharray="5 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Vertical NOW separator */}
        {obsCount > 0 && forecastPts.length > 0 && (
          <>
            <line
              x1={nowX}
              y1={padY}
              x2={nowX}
              y2={padY + innerH}
              stroke="var(--border-strong)"
              strokeWidth="1"
            />
            <text
              x={nowX + 4}
              y={padY + 9}
              fill="var(--text-muted)"
              fontSize="9"
              fontFamily="var(--font-mono), monospace"
            >
              NOW
            </text>
          </>
        )}

        {/* Active hover crosshair */}
        <line
          x1={activeX}
          y1={padY}
          x2={activeX}
          y2={padY + innerH}
          stroke="var(--border-strong)"
          strokeDasharray="2 2"
        />
        <circle
          cx={activeX}
          cy={activeY}
          r="4.5"
          fill={activePt.kind === "predicted" ? "var(--status-low)" : "var(--accent)"}
          stroke="var(--bg-surface)"
          strokeWidth="2"
        />
      </svg>

      <div className="chart-legend mono">
        <span className="legend-item">
          <span className="legend-swatch swatch-observed" />
          Observed 48h
        </span>
        {forecastPts.length > 0 && (
          <span className="legend-item">
            <span className="legend-swatch swatch-predicted" />
            Predicted 72h (±band)
          </span>
        )}
        {seasonalMedian !== null && (
          <span className="legend-item">
            <span className="legend-swatch swatch-median" />
            {forecast?.seasonal?.yearsAnalyzed}yr Median:{" "}
            {formatFlowValue(seasonalMedian, unit)}
          </span>
        )}
      </div>
    </div>
  );
}
