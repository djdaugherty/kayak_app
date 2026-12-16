"use client";

import { useEffect, useState } from "react";
import {
  Car,
  Droplets,
  ExternalLink,
  MapPin,
  Navigation,
  Trash2,
  Wind,
  X,
} from "lucide-react";
import type {
  DetailedForecast,
  HydrographPoint,
  RiverCondition,
  RiverHistoryResponse,
  UserLocation,
} from "@/lib/types";
import { FlowBar, formatFlowValue, statusLabel } from "./FlowBar";
import { HydrographChart } from "./HydrographChart";
import { SeasonalProfileChart } from "./SeasonalProfileChart";
import { WeatherIcon } from "./WeatherIcon";

interface RiverDetailDrawerProps {
  river: RiverCondition | null;
  origin: UserLocation;
  onClose: () => void;
  onDeleteCustom?: (id: string) => void;
}

export function formatDriveDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

export function RiverDetailDrawer({
  river,
  origin,
  onClose,
  onDeleteCustom,
}: RiverDetailDrawerProps) {
  const [historyState, setHistoryState] = useState<{
    key: string | null;
    points: HydrographPoint[];
    forecast: DetailedForecast | null;
  }>({ key: null, points: [], forecast: null });

  const currentKey = river ? `${river.usgsSiteId}:${river.flowUnit}` : null;
  const history =
    currentKey && historyState.key === currentKey ? historyState.points : [];
  const forecast =
    currentKey && historyState.key === currentKey ? historyState.forecast : null;
  const loadingHistory = Boolean(currentKey && historyState.key !== currentKey);

  useEffect(() => {
    if (!river || !currentKey) return;
    let cancelled = false;

    const param = river.flowUnit === "ft" ? "00065" : "00060";
    const qs = new URLSearchParams({
      param,
      lat: String(river.lat),
      lon: String(river.lon),
      min: String(river.thresholds.minRunnable),
      optLow: String(river.thresholds.optimalLow),
      optHigh: String(river.thresholds.optimalHigh),
      high: String(river.thresholds.highWater),
    });

    fetch(`/api/rivers/${river.usgsSiteId}/history?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : { points: [], forecast: null }))
      .then((data: Partial<RiverHistoryResponse>) => {
        if (!cancelled) {
          setHistoryState({
            key: currentKey,
            points: data.points ?? [],
            forecast: data.forecast ?? null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHistoryState({ key: currentKey, points: [], forecast: null });
        }
      });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [river, currentKey, onClose]);

  if (!river) return null;

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lon}&destination=${river.lat},${river.lon}&travelmode=driving`;
  const usgsUrl = `https://waterdata.usgs.gov/monitoring-location/USGS-${river.usgsSiteId}/`;

  const formatForecastDay = (isoDate: string, idx: number) => {
    if (idx === 0) return "Today";
    try {
      const [y, m, d] = isoDate.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    } catch {
      return isoDate;
    }
  };

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-river-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer">
        <div className="drawer-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 id="drawer-river-title" className="drawer-title">
                {river.name}
              </h2>
              <span className="class-badge">Class {river.classLevel}</span>
              <span className="type-tag">{river.waterwayType}</span>
            </div>
            <p className="drawer-subtitle">
              {river.section} · {river.state} · {river.region}
            </p>
          </div>
          <button
            type="button"
            id="close-detail-drawer"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close river details"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Live Flow & Predictive 72h Hydrograph */}
          <section className="drawer-section">
            <div className="section-heading">
              <span>Live USGS Gauge #{river.usgsSiteId} &amp; 72h Forecast</span>
              <span className={`status-badge status-${river.flow.status}`}>
                <span className={`dot dot-${river.flow.status}`} />
                {statusLabel(river.flow.status)}
              </span>
            </div>

            <div className="flow-header-row">
              <div className="flow-reading">
                <span className="flow-number">
                  {formatFlowValue(river.flow.primaryValue, river.flow.unit)}
                </span>
                <span className="flow-unit">{river.flow.unit}</span>
                {river.flow.unit === "cfs" && river.flow.gaugeHeightFt !== null && (
                  <span className="flow-secondary mono">
                    ({river.flow.gaugeHeightFt.toFixed(2)} ft stage)
                  </span>
                )}
                {river.flow.unit === "ft" && river.flow.cfs !== null && (
                  <span className="flow-secondary mono">
                    ({river.flow.cfs.toLocaleString()} CFS)
                  </span>
                )}
              </div>
              {river.flow.observedAt && (
                <span className="metric-sub mono">
                  Updated{" "}
                  {new Date(river.flow.observedAt).toLocaleTimeString(undefined, {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>

            <FlowBar
              value={river.flow.primaryValue}
              unit={river.flow.unit}
              status={river.flow.status}
              thresholds={river.thresholds}
            />

            <HydrographChart
              points={history}
              forecast={forecast}
              unit={river.flow.unit}
              thresholds={river.thresholds}
              loading={loadingHistory}
            />

            <SeasonalProfileChart
              forecast={forecast}
              unit={river.flow.unit}
              thresholds={river.thresholds}
              loading={loadingHistory}
            />
          </section>

          {/* Weather & 3-Day Forecast */}
          {river.weather && (
            <section className="drawer-section">
              <div className="section-heading">
                <span>Local Weather &amp; 3-Day Outlook</span>
                <span className="mono">
                  Now {river.weather.tempF}°F · {river.weather.condition}
                </span>
              </div>

              <div className="detail-grid">
                <div className="detail-kv">
                  <div className="detail-kv-label">Feels Like / Wind</div>
                  <div
                    className="detail-kv-val mono"
                    style={{ display: "flex", alignItems: "center", gap: 6 }}
                  >
                    <Wind size={14} />
                    {river.weather.feelsLikeF}°F · {river.weather.windMph} mph
                  </div>
                </div>
                <div className="detail-kv">
                  <div className="detail-kv-label">Today High / Low / Precip</div>
                  <div
                    className="detail-kv-val mono"
                    style={{ display: "flex", alignItems: "center", gap: 6 }}
                  >
                    <Droplets size={14} />
                    {river.weather.highF}° / {river.weather.lowF}° ·{" "}
                    {river.weather.precipChance}%
                  </div>
                </div>
              </div>

              <div className="forecast-grid">
                {river.weather.daily.map((day, idx) => (
                  <div className="forecast-day" key={day.date}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span className="forecast-day-name">
                        {formatForecastDay(day.date, idx)}
                      </span>
                      <WeatherIcon code={day.weatherCode} size={15} />
                    </div>
                    <div className="forecast-temps">
                      {day.tempMaxF}° / {day.tempMinF}°
                    </div>
                    <div className="forecast-cond">
                      {day.condition} · {day.precipChance}%
                      {day.precipInches > 0 ? ` (${day.precipInches}")` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Driving & Run Beta */}
          <section className="drawer-section">
            <div className="section-heading">
              <span>Access &amp; Run Beta</span>
              {river.drive && (
                <span className="mono">
                  {river.drive.source === "osrm" ? "Road route" : "Estimated road"}
                </span>
              )}
            </div>

            <p className="description-text">{river.description}</p>

            <div className="detail-grid">
              <div className="detail-kv">
                <div className="detail-kv-label">Drive from {origin.label}</div>
                <div
                  className="detail-kv-val mono"
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <Car size={14} />
                  {river.drive
                    ? `${river.drive.distanceMiles.toLocaleString()} mi · ${formatDriveDuration(
                        river.drive.durationMinutes
                      )}`
                    : "Unavailable"}
                </div>
              </div>
              <div className="detail-kv">
                <div className="detail-kv-label">Length &amp; Gradient</div>
                <div className="detail-kv-val mono">
                  {river.lengthMiles} mi · {river.gradientFpm} ft/mi
                </div>
              </div>
              <div className="detail-kv">
                <div className="detail-kv-label">Put-In</div>
                <div className="detail-kv-val">{river.putIn}</div>
              </div>
              <div className="detail-kv">
                <div className="detail-kv-label">Take-Out</div>
                <div className="detail-kv-val">{river.takeOut}</div>
              </div>
              <div className="detail-kv" style={{ gridColumn: "1 / -1" }}>
                <div className="detail-kv-label">Typical Season</div>
                <div className="detail-kv-val">{river.season}</div>
              </div>
            </div>
          </section>

          <div className="drawer-links">
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              <Navigation size={15} />
              Driving Directions
            </a>
            <a
              href={usgsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              <MapPin size={15} />
              USGS Station Page
              <ExternalLink size={13} />
            </a>
            {river.isCustom && onDeleteCustom && (
              <button
                type="button"
                className="btn"
                style={{ color: "var(--status-flood-text)" }}
                onClick={() => {
                  onDeleteCustom(river.id);
                  onClose();
                }}
              >
                <Trash2 size={14} />
                Remove Custom Gauge
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
