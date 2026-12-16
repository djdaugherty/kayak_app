"use client";

import { useState } from "react";
import { Loader2, Plus, Search, X } from "lucide-react";
import { CLASS_LEVEL_BOUNDS, REGIONS } from "@/lib/rivers";
import type {
  ClassLevel,
  FlowUnit,
  Region,
  RiverDefinition,
  WaterwayType,
} from "@/lib/types";

interface AddGaugeModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (river: RiverDefinition) => void;
}

interface LookupStation {
  siteId: string;
  stationName: string;
  state: string;
  lat: number;
  lon: number;
  cfs: number | null;
  gaugeHeightFt: number | null;
}

const CLASS_OPTIONS: ClassLevel[] = [
  "I-II",
  "II",
  "II-III",
  "III",
  "III-IV",
  "III-V",
  "IV",
  "IV-V",
  "V",
];

export function AddGaugeModal({ open, onClose, onAdd }: AddGaugeModalProps) {
  const [siteId, setSiteId] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [station, setStation] = useState<LookupStation | null>(null);

  const [name, setName] = useState("");
  const [section, setSection] = useState("Main Run");
  const [waterwayType, setWaterwayType] = useState<WaterwayType>("river");
  const [region, setRegion] = useState<Region>("Pacific Northwest");
  const [classLevel, setClassLevel] = useState<ClassLevel>("III");
  const [flowUnit, setFlowUnit] = useState<FlowUnit>("cfs");
  const [minRunnable, setMinRunnable] = useState("400");
  const [optimalLow, setOptimalLow] = useState("700");
  const [optimalHigh, setOptimalHigh] = useState("2000");
  const [highWater, setHighWater] = useState("4000");

  if (!open) return null;

  const handleLookup = async () => {
    const cleaned = siteId.trim();
    if (!cleaned) return;
    setLookupLoading(true);
    setLookupError(null);
    try {
      const res = await fetch(`/api/usgs/lookup?siteId=${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error ?? "Station not found.");
        setStation(null);
      } else {
        const s = data as LookupStation;
        setStation(s);
        const prettyName = s.stationName
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());
        setName(prettyName);
        if (prettyName.toLowerCase().includes("creek")) {
          setWaterwayType("creek");
        } else {
          setWaterwayType("river");
        }
        if (s.cfs === null && s.gaugeHeightFt !== null) {
          setFlowUnit("ft");
          setMinRunnable("2.5");
          setOptimalLow("3.5");
          setOptimalHigh("5.5");
          setHighWater("7.0");
        } else {
          setFlowUnit("cfs");
        }
      }
    } catch {
      setLookupError("Unable to reach USGS lookup service.");
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!station) {
      setLookupError("Look up a valid USGS site ID first.");
      return;
    }

    const bounds = CLASS_LEVEL_BOUNDS[classLevel];
    const minR = Number(minRunnable) || 0;
    const optL = Number(optimalLow) || minR;
    const optH = Number(optimalHigh) || optL * 2;
    const hiW = Number(highWater) || optH * 1.5;

    const newRiver: RiverDefinition = {
      id: `custom-${station.siteId}-${Date.now()}`,
      name: name.trim() || station.stationName,
      section: section.trim() || "Custom Gauge",
      waterwayType,
      state: station.state.slice(0, 20),
      region,
      usgsSiteId: station.siteId,
      lat: station.lat,
      lon: station.lon,
      classLevel,
      minClass: bounds.minClass,
      maxClass: bounds.maxClass,
      lengthMiles: 5,
      gradientFpm: 30,
      flowUnit,
      thresholds: {
        minRunnable: minR,
        optimalLow: optL,
        optimalHigh: optH,
        highWater: hiW,
      },
      putIn: "USGS Gauge Access",
      takeOut: "Local Take-Out",
      season: "Custom monitored gauge",
      description: `Custom USGS monitoring station ${station.siteId} (${station.stationName}).`,
      isCustom: true,
    };

    onAdd(newRiver);
    setSiteId("");
    setStation(null);
    setName("");
    setLookupError(null);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-gauge-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="add-gauge-title" className="modal-title">
            Add Custom USGS River or Creek
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close add gauge dialog"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          <div className="field full">
            <label htmlFor="custom-usgs-id" className="field-label">
              USGS Gauge Site ID (e.g., 12144500 for Snoqualmie River)
            </label>
            <div className="lookup-row">
              <input
                id="custom-usgs-id"
                type="text"
                className="field-input mono"
                placeholder="Enter 8-digit USGS ID…"
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
              />
              <button
                type="button"
                id="lookup-usgs-btn"
                className="btn"
                onClick={handleLookup}
                disabled={lookupLoading || !siteId.trim()}
              >
                {lookupLoading ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Search size={14} />
                )}
                Lookup
              </button>
            </div>
          </div>

          {lookupError && (
            <div className="field full">
              <div className="location-error">{lookupError}</div>
            </div>
          )}

          {station && (
            <div className="field full">
              <div className="lookup-preview mono">
                <strong>
                  Verified: {station.stationName} ({station.state})
                </strong>
                <span>
                  Live:{" "}
                  {station.cfs !== null ? `${station.cfs.toLocaleString()} CFS` : "No CFS"}{" "}
                  ·{" "}
                  {station.gaugeHeightFt !== null
                    ? `${station.gaugeHeightFt.toFixed(2)} ft`
                    : "No stage"}
                </span>
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="custom-name" className="field-label">
              Display Name
            </label>
            <input
              id="custom-name"
              type="text"
              className="field-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Snoqualmie River"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="custom-section" className="field-label">
              Section / Run
            </label>
            <input
              id="custom-section"
              type="text"
              className="field-input"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Middle Fork / Mine Creek"
            />
          </div>

          <div className="field">
            <label htmlFor="custom-type" className="field-label">
              Waterway Type
            </label>
            <select
              id="custom-type"
              className="field-input"
              value={waterwayType}
              onChange={(e) => setWaterwayType(e.target.value as WaterwayType)}
            >
              <option value="river">River</option>
              <option value="creek">Creek</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="custom-region" className="field-label">
              Region
            </label>
            <select
              id="custom-region"
              className="field-input"
              value={region}
              onChange={(e) => setRegion(e.target.value as Region)}
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="custom-class" className="field-label">
              Class Level
            </label>
            <select
              id="custom-class"
              className="field-input mono"
              value={classLevel}
              onChange={(e) => setClassLevel(e.target.value as ClassLevel)}
            >
              {CLASS_OPTIONS.map((cls) => (
                <option key={cls} value={cls}>
                  Class {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="custom-unit" className="field-label">
              Gauge Unit
            </label>
            <select
              id="custom-unit"
              className="field-input mono"
              value={flowUnit}
              onChange={(e) => setFlowUnit(e.target.value as FlowUnit)}
            >
              <option value="cfs">CFS (Discharge)</option>
              <option value="ft">Feet (Stage Height)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="custom-min" className="field-label">
              Min Runnable ({flowUnit.toUpperCase()})
            </label>
            <input
              id="custom-min"
              type="number"
              step="any"
              className="field-input mono"
              value={minRunnable}
              onChange={(e) => setMinRunnable(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="custom-opt-low" className="field-label">
              Optimal Low ({flowUnit.toUpperCase()})
            </label>
            <input
              id="custom-opt-low"
              type="number"
              step="any"
              className="field-input mono"
              value={optimalLow}
              onChange={(e) => setOptimalLow(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="custom-opt-high" className="field-label">
              Optimal High ({flowUnit.toUpperCase()})
            </label>
            <input
              id="custom-opt-high"
              type="number"
              step="any"
              className="field-input mono"
              value={optimalHigh}
              onChange={(e) => setOptimalHigh(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="custom-high" className="field-label">
              High Water ({flowUnit.toUpperCase()})
            </label>
            <input
              id="custom-high"
              type="number"
              step="any"
              className="field-input mono"
              value={highWater}
              onChange={(e) => setHighWater(e.target.value)}
            />
          </div>

          <div className="field full modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              id="save-custom-gauge-btn"
              className="btn btn-primary"
              disabled={!station}
            >
              <Plus size={15} />
              Add to Tracker
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
