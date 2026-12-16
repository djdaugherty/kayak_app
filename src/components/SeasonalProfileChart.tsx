"use client";

import { useState } from "react";
import type { DetailedForecast, FlowThresholds, FlowUnit } from "@/lib/types";
import { formatFlowValue, statusLabel } from "./FlowBar";

interface SeasonalProfileChartProps {
  forecast: DetailedForecast | null;
  unit: FlowUnit;
  thresholds: FlowThresholds;
  loading: boolean;
}

export function SeasonalProfileChart({
  forecast,
  unit,
  thresholds,
  loading,
}: SeasonalProfileChartProps) {
  const currentMonth = new Date().getMonth();
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="forecast-panel">
        <span className="metric-sub">Analyzing multi-year USGS historical trends…</span>
      </div>
    );
  }

  if (!forecast) return null;

  const { seasonal, monthlyProfile } = forecast;
  const hasMonthly = monthlyProfile.some((m) => m.median !== null);
  const maxMedian = Math.max(
    1,
    ...monthlyProfile.map((m) => m.median ?? 0),
    thresholds.optimalHigh * 0.8
  );

  const inspectedMonth =
    hoveredMonth !== null
      ? monthlyProfile[hoveredMonth]
      : monthlyProfile[currentMonth];

  return (
    <div className="forecast-panel">
      {/* Predictive Insight Callout */}
      <div className="forecast-insight">
        <div className="forecast-insight-top">
          <span className="forecast-title">Historic-Based 72h Prediction</span>
          <span className={`confidence-pill conf-${forecast.confidence} mono`}>
            {forecast.confidence} confidence
          </span>
        </div>
        <p className="forecast-insight-text">{forecast.insight}</p>
        <p className="forecast-method">{forecast.methodology}</p>
      </div>

      {/* Key Predictive & Climatology Stats */}
      <div className="forecast-stats-row">
        <div className="detail-kv">
          <div className="detail-kv-label">24h / 48h / 72h Est.</div>
          <div className="detail-kv-val mono" style={{ fontSize: 13 }}>
            {formatFlowValue(forecast.projected24h, unit)} →{" "}
            {formatFlowValue(forecast.projected48h, unit)} →{" "}
            {formatFlowValue(forecast.projected72h, unit)}
          </div>
          <div className="detail-kv-sub">
            72h status: {statusLabel(forecast.projectedStatus72h)}
          </div>
        </div>

        {seasonal && (
          <>
            <div className="detail-kv">
              <div className="detail-kv-label">
                {seasonal.yearsAnalyzed}-Yr Seasonal Median
              </div>
              <div className="detail-kv-val mono" style={{ fontSize: 13 }}>
                {formatFlowValue(seasonal.median, unit)} {unit.toUpperCase()}
              </div>
              <div className="detail-kv-sub mono">
                Normal: {formatFlowValue(seasonal.p25, unit)}–
                {formatFlowValue(seasonal.p75, unit)}
              </div>
            </div>

            <div className="detail-kv">
              <div className="detail-kv-label">Vs. Historic Week</div>
              <div className="detail-kv-val mono" style={{ fontSize: 13 }}>
                {seasonal.currentPercentile !== null
                  ? `${seasonal.currentPercentile}th %ile`
                  : "—"}
                {seasonal.ratioToMedian !== null
                  ? ` (${seasonal.ratioToMedian.toFixed(1)}×)`
                  : ""}
              </div>
              <div className="detail-kv-sub mono">
                7d hist trend: {seasonal.typical7DayChangePct >= 0 ? "+" : ""}
                {seasonal.typical7DayChangePct}%
              </div>
            </div>
          </>
        )}
      </div>

      {/* 12-Month Historical Seasonal Profile */}
      {hasMonthly && (
        <div className="monthly-box">
          <div className="monthly-header">
            <span className="detail-kv-label">
              12-Month Historic Median ({seasonal?.yearsAnalyzed ?? 10}-yr USGS)
            </span>
            {inspectedMonth && inspectedMonth.median !== null && (
              <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                <strong>{inspectedMonth.label}:</strong>{" "}
                {formatFlowValue(inspectedMonth.median, unit)} {unit.toUpperCase()} ·{" "}
                {inspectedMonth.runnablePct}% runnable days
              </span>
            )}
          </div>

          <div className="monthly-bars" role="list" aria-label="Monthly historical median flows">
            {monthlyProfile.map((m) => {
              const pct =
                m.median !== null ? Math.max(8, Math.round((m.median / maxMedian) * 100)) : 4;
              const isCurrent = m.month === currentMonth;
              const isRunnableMonth =
                m.median !== null &&
                m.median >= thresholds.minRunnable &&
                m.median <= thresholds.highWater;
              return (
                <div
                  key={m.label}
                  role="listitem"
                  className={`month-col ${isCurrent ? "is-current" : ""}`}
                  onMouseEnter={() => setHoveredMonth(m.month)}
                  onMouseLeave={() => setHoveredMonth(null)}
                >
                  <div className="month-bar-track">
                    <div
                      className={`month-bar-fill ${
                        isCurrent
                          ? "bar-current"
                          : isRunnableMonth
                            ? "bar-runnable"
                            : "bar-other"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="month-label mono">{m.label.slice(0, 1)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
