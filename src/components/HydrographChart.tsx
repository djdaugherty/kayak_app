"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { FlowThresholds, FlowUnit, HydrographPoint } from "@/lib/types";
import { formatFlowValue } from "./FlowBar";

interface HydrographChartProps {
  points: HydrographPoint[];
  unit: FlowUnit;
  thresholds: FlowThresholds;
  loading: boolean;
}

export function HydrographChart({
  points,
  unit,
  thresholds,
  loading,
}: HydrographChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="hydrograph-box">
        <div className="hydrograph-meta">
          <span>Loading 48-hour USGS hydrograph…</span>
        </div>
        <div style={{ height: 148 }} />
      </div>
    );
  }

  if (points.length < 2) {
    return (
      <div className="hydrograph-box">
        <div className="hydrograph-meta">
          <span>48-hour continuous hydrograph is not currently published for this gauge.</span>
        </div>
      </div>
    );
  }

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const firstVal = values[0];
  const lastVal = values[values.length - 1];
  const delta = lastVal - firstVal;
  const pctChange = firstVal > 0 ? (delta / firstVal) * 100 : 0;

  let trend: "rising" | "dropping" | "steady" = "steady";
  if (pctChange > 4) trend = "rising";
  else if (pctChange < -4) trend = "dropping";

  const yMin = Math.max(0, Math.min(minVal, thresholds.optimalLow) * 0.85);
  const yMax = Math.max(maxVal * 1.12, thresholds.optimalHigh * 1.05, yMin + 1);

  const width = 480;
  const height = 140;
  const padX = 6;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const toX = (i: number) => padX + (i / (points.length - 1)) * innerW;
  const toY = (v: number) =>
    padY + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.value).toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${toX(points.length - 1).toFixed(1)},${(
    padY + innerH
  ).toFixed(1)} L${toX(0).toFixed(1)},${(padY + innerH).toFixed(1)} Z`;

  const optTop = Math.max(padY, Math.min(padY + innerH, toY(thresholds.optimalHigh)));
  const optBot = Math.max(padY, Math.min(padY + innerH, toY(thresholds.optimalLow)));

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];
  const activeIdx = hoverIdx !== null ? hoverIdx : points.length - 1;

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
            {formatFlowValue(activePoint.value, unit)} {unit.toUpperCase()}
          </strong>{" "}
          · {formatShortTime(activePoint.time)}
        </span>
        <span
          className="mono"
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        >
          {trend === "rising" && <ArrowUpRight size={14} color="var(--status-high-text)" />}
          {trend === "dropping" && <ArrowDownRight size={14} color="var(--accent-text)" />}
          {trend === "steady" && <ArrowRight size={14} color="var(--text-muted)" />}
          {trend === "rising" ? "Rising" : trend === "dropping" ? "Dropping" : "Steady"} (
          {delta >= 0 ? "+" : ""}
          {unit === "ft" ? delta.toFixed(2) : Math.round(delta).toLocaleString()}{" "}
          {unit.toUpperCase()} / 48h)
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="hydrograph-svg"
        role="img"
        aria-label="48-hour river flow hydrograph"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / rect.width;
          const idx = Math.max(
            0,
            Math.min(points.length - 1, Math.round(relX * (points.length - 1)))
          );
          setHoverIdx(idx);
        }}
      >
        <defs>
          <linearGradient id="hydroFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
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

        {/* Horizontal guide lines */}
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

        <path d={areaPath} fill="url(#hydroFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Active hover indicator */}
        <line
          x1={toX(activeIdx)}
          y1={padY}
          x2={toX(activeIdx)}
          y2={padY + innerH}
          stroke="var(--border-strong)"
          strokeDasharray="2 2"
        />
        <circle
          cx={toX(activeIdx)}
          cy={toY(activePoint.value)}
          r="4.5"
          fill="var(--accent)"
          stroke="var(--bg-surface)"
          strokeWidth="2"
        />
      </svg>

      <div className="hydrograph-meta mono" style={{ fontSize: 11 }}>
        <span>48h Low: {formatFlowValue(minVal, unit)}</span>
        <span>
          Optimal Band: {formatFlowValue(thresholds.optimalLow, unit)}–
          {formatFlowValue(thresholds.optimalHigh, unit)}
        </span>
        <span>48h High: {formatFlowValue(maxVal, unit)}</span>
      </div>
    </div>
  );
}
