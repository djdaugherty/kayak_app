"use client";

import type { FlowStatus, FlowThresholds, FlowUnit } from "@/lib/types";

interface FlowBarProps {
  value: number | null;
  unit: FlowUnit;
  status: FlowStatus;
  thresholds: FlowThresholds;
}

export function formatFlowValue(value: number | null, unit: FlowUnit): string {
  if (value === null) return "—";
  if (unit === "ft") return value.toFixed(2);
  return Math.round(value).toLocaleString();
}

export function statusLabel(status: FlowStatus): string {
  switch (status) {
    case "optimal":
      return "Optimal";
    case "low":
      return "Low / Runnable";
    case "high":
      return "High / Pushy";
    case "flood":
      return "Flood / Caution";
    case "too-low":
      return "Too Low";
    default:
      return "Offline";
  }
}

function markerColor(status: FlowStatus): string {
  switch (status) {
    case "optimal":
      return "var(--status-optimal)";
    case "low":
      return "var(--status-low)";
    case "high":
      return "var(--status-high)";
    case "flood":
      return "var(--status-flood)";
    default:
      return "var(--status-too-low)";
  }
}

export function FlowBar({ value, unit, status, thresholds }: FlowBarProps) {
  const maxScale = Math.max(thresholds.highWater * 1.2, thresholds.optimalHigh * 1.4, 1);
  const clampPct = (v: number) => Math.max(0, Math.min(100, (v / maxScale) * 100));

  const optLeft = clampPct(thresholds.optimalLow);
  const optRight = clampPct(thresholds.optimalHigh);
  const markerLeft = value !== null ? clampPct(value) : null;

  return (
    <div className="flow-bar-wrap">
      <div className="flow-bar-track" aria-hidden="true">
        <div
          className="flow-bar-optimal-zone"
          style={{
            left: `${optLeft}%`,
            width: `${Math.max(4, optRight - optLeft)}%`,
          }}
        />
        {markerLeft !== null && (
          <div
            className="flow-bar-marker"
            style={{
              left: `${markerLeft}%`,
              backgroundColor: markerColor(status),
            }}
          />
        )}
      </div>
      <div className="flow-bar-labels mono">
        <span>Min {formatFlowValue(thresholds.minRunnable, unit)}</span>
        <span>
          Opt {formatFlowValue(thresholds.optimalLow, unit)}–
          {formatFlowValue(thresholds.optimalHigh, unit)} {unit.toUpperCase()}
        </span>
        <span>High {formatFlowValue(thresholds.highWater, unit)}</span>
      </div>
    </div>
  );
}
