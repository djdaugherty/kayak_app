"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Car,
  Compass,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Star,
  Sun,
  Waves,
  Wind,
} from "lucide-react";
import { DEFAULT_LOCATION, PRESET_LOCATIONS, REGIONS } from "@/lib/rivers";
import type {
  FlowStatus,
  Region,
  RiverCondition,
  RiverDefinition,
  RiversApiResponse,
  TrendDirection,
  UserLocation,
  WaterwayType,
} from "@/lib/types";
import { APP_NAME, APP_VERSION } from "@/lib/version";
import { AddGaugeModal } from "./AddGaugeModal";
import { FlowBar, formatFlowValue, statusLabel } from "./FlowBar";
import { formatDriveDuration, RiverDetailDrawer } from "./RiverDetailDrawer";
import { WeatherIcon } from "./WeatherIcon";

interface KayakExplorerProps {
  initialRivers: RiverCondition[];
  initialFetchedAt: string;
}

type SortKey = "distance" | "status" | "forecast" | "flow" | "class" | "name";
type RegionFilter = "All" | "Favorites" | Region;
type StatusFilter = "all" | "runnable" | "optimal";
type TrendFilter = "all" | TrendDirection;
type ClassFilter = "all" | "2" | "3" | "4" | "5";
type ViewMode = "grid" | "table";

const STATUS_RANK: Record<FlowStatus, number> = {
  optimal: 0,
  high: 1,
  low: 2,
  flood: 3,
  "too-low": 4,
  unknown: 5,
};

const STORAGE_CUSTOM_KEY = "eddyline-custom-rivers";
const STORAGE_FAVS_KEY = "eddyline-favorites";
const STORAGE_LOC_KEY = "eddyline-location";
const STORAGE_THEME_KEY = "eddyline-theme";

function isRunnable(status: FlowStatus): boolean {
  return status === "optimal" || status === "low" || status === "high";
}

function TrendIcon({ direction }: { direction: TrendDirection }) {
  if (direction === "rising") return <ArrowUpRight size={13} aria-hidden="true" />;
  if (direction === "dropping") return <ArrowDownRight size={13} aria-hidden="true" />;
  return <ArrowRight size={13} aria-hidden="true" />;
}

export function KayakExplorer({
  initialRivers,
  initialFetchedAt,
}: KayakExplorerProps) {
  const [rivers, setRivers] = useState<RiverCondition[]>(initialRivers);
  const [fetchedAt, setFetchedAt] = useState<string>(initialFetchedAt);
  const [loading, setLoading] = useState(false);

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [origin, setOrigin] = useState<UserLocation>(DEFAULT_LOCATION);
  const [locationInput, setLocationInput] = useState(DEFAULT_LOCATION.label);
  const [geocoding, setGeocoding] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [customRivers, setCustomRivers] = useState<RiverDefinition[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);

  const [regionFilter, setRegionFilter] = useState<RegionFilter>("All");
  const [typeFilter, setTypeFilter] = useState<"all" | WaterwayType>("all");
  const [classFilter, setClassFilter] = useState<ClassFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [trendFilter, setTrendFilter] = useState<TrendFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("distance");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  const [selectedRiverId, setSelectedRiverId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const fetchLiveConditions = useCallback(
    async (loc: UserLocation, customs: RiverDefinition[]) => {
      setLoading(true);
      try {
        const res = await fetch("/api/rivers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: { lat: loc.lat, lon: loc.lon },
            customRivers: customs,
          }),
        });
        if (!res.ok) throw new Error("Failed to refresh conditions");
        const data = (await res.json()) as RiversApiResponse;
        setRivers(data.rivers);
        setFetchedAt(data.fetchedAt);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Hydrate persisted user preferences (theme, favorites, custom gauges, saved location)
  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      await Promise.resolve();
      if (!active) return;
      try {
        const currentTheme =
          document.documentElement.getAttribute("data-theme") === "light"
            ? "light"
            : "dark";
        setTheme(currentTheme);

        const savedFavs = localStorage.getItem(STORAGE_FAVS_KEY);
        if (savedFavs) {
          const parsedFavs = JSON.parse(savedFavs);
          if (Array.isArray(parsedFavs)) setFavorites(parsedFavs);
        }

        let loadedCustoms: RiverDefinition[] = [];
        const savedCustoms = localStorage.getItem(STORAGE_CUSTOM_KEY);
        if (savedCustoms) {
          const parsedCustoms = JSON.parse(savedCustoms);
          if (Array.isArray(parsedCustoms)) {
            loadedCustoms = parsedCustoms;
            setCustomRivers(loadedCustoms);
          }
        }

        let loadedLoc: UserLocation | null = null;
        const savedLoc = localStorage.getItem(STORAGE_LOC_KEY);
        if (savedLoc) {
          const parsedLoc = JSON.parse(savedLoc) as UserLocation;
          if (
            parsedLoc &&
            typeof parsedLoc.lat === "number" &&
            typeof parsedLoc.lon === "number" &&
            typeof parsedLoc.label === "string"
          ) {
            loadedLoc = parsedLoc;
            setOrigin(parsedLoc);
            setLocationInput(parsedLoc.label);
          }
        }

        if (loadedCustoms.length > 0 || loadedLoc) {
          void fetchLiveConditions(loadedLoc ?? DEFAULT_LOCATION, loadedCustoms);
        }
      } catch {
        // Ignore storage errors in restricted contexts
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, [fetchLiveConditions]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(STORAGE_THEME_KEY, next);
    } catch {
      // ignore
    }
  };

  const applyOrigin = (nextLoc: UserLocation) => {
    setOrigin(nextLoc);
    setLocationInput(nextLoc.label);
    setLocationError(null);
    try {
      localStorage.setItem(STORAGE_LOC_KEY, JSON.stringify(nextLoc));
    } catch {
      // ignore
    }
    fetchLiveConditions(nextLoc, customRivers);
  };

  const handleLocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = locationInput.trim();
    if (!q) return;
    setGeocoding(true);
    setLocationError(null);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) {
        setLocationError(data.error ?? "Location not found.");
      } else {
        applyOrigin({
          label: data.label,
          lat: data.lat,
          lon: data.lon,
          source: "search",
        });
      }
    } catch {
      setLocationError("Unable to geocode location right now.");
    } finally {
      setGeocoding(false);
    }
  };

  const handleUseGeolocation = () => {
    if (!navigator.geolocation) {
      setLocationError("Browser geolocation is unavailable.");
      return;
    }
    setLocatingGps(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        applyOrigin({
          label: `Current GPS (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
          lat,
          lon,
          source: "geolocation",
        });
      },
      () => {
        setLocatingGps(false);
        setLocationError(
          "Could not access browser location. Enter a city or ZIP code instead."
        );
      },
      { timeout: 8000 }
    );
  };

  const toggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id];
      try {
        localStorage.setItem(STORAGE_FAVS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleAddCustomRiver = (newRiver: RiverDefinition) => {
    const nextCustoms = [...customRivers, newRiver];
    setCustomRivers(nextCustoms);
    try {
      localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(nextCustoms));
    } catch {
      // ignore
    }
    fetchLiveConditions(origin, nextCustoms);
  };

  const handleDeleteCustomRiver = (id: string) => {
    const nextCustoms = customRivers.filter((r) => r.id !== id);
    setCustomRivers(nextCustoms);
    setRivers((prev) => prev.filter((r) => r.id !== id));
    try {
      localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(nextCustoms));
    } catch {
      // ignore
    }
  };

  const selectedRiver = useMemo(
    () => rivers.find((r) => r.id === selectedRiverId) ?? null,
    [rivers, selectedRiverId]
  );

  // Summary counts across all monitored waterways
  const summary = useMemo(() => {
    let optimal = 0;
    let runnable = 0;
    let creeks = 0;
    let closestRunnable: RiverCondition | null = null;

    for (const r of rivers) {
      if (r.waterwayType === "creek") creeks++;
      if (r.flow.status === "optimal") optimal++;
      if (isRunnable(r.flow.status)) {
        runnable++;
        if (
          r.drive &&
          (!closestRunnable?.drive ||
            r.drive.distanceMiles < closestRunnable.drive.distanceMiles)
        ) {
          closestRunnable = r;
        }
      }
    }

    return {
      total: rivers.length,
      riversCount: rivers.length - creeks,
      creeksCount: creeks,
      optimal,
      runnable,
      closestRunnable,
    };
  }, [rivers]);

  const regionCounts = useMemo(() => {
    const map: Record<string, number> = {
      All: rivers.length,
      Favorites: favorites.length,
    };
    for (const reg of REGIONS) {
      map[reg] = rivers.filter((r) => r.region === reg).length;
    }
    return map;
  }, [rivers, favorites]);

  // Filtered and sorted list
  const visibleRivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rivers.filter((r) => {
      if (regionFilter === "Favorites" && !favorites.includes(r.id)) return false;
      if (
        regionFilter !== "All" &&
        regionFilter !== "Favorites" &&
        r.region !== regionFilter
      ) {
        return false;
      }
      if (typeFilter !== "all" && r.waterwayType !== typeFilter) return false;
      if (classFilter !== "all") {
        const target = Number(classFilter);
        if (target < r.minClass || target > r.maxClass) return false;
      }
      if (statusFilter === "optimal" && r.flow.status !== "optimal") return false;
      if (statusFilter === "runnable" && !isRunnable(r.flow.status)) return false;
      if (trendFilter !== "all" && r.flow.prediction?.direction !== trendFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.name} ${r.section} ${r.state} ${r.region} ${r.usgsSiteId} ${r.waterwayType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case "distance":
          return (
            (a.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER) -
            (b.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER)
          );
        case "status": {
          const diff = STATUS_RANK[a.flow.status] - STATUS_RANK[b.flow.status];
          if (diff !== 0) return diff;
          return (
            (a.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER) -
            (b.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER)
          );
        }
        case "forecast": {
          const rankA = STATUS_RANK[a.flow.prediction?.projectedStatus48h ?? a.flow.status];
          const rankB = STATUS_RANK[b.flow.prediction?.projectedStatus48h ?? b.flow.status];
          if (rankA !== rankB) return rankA - rankB;
          return (
            (a.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER) -
            (b.drive?.distanceMiles ?? Number.MAX_SAFE_INTEGER)
          );
        }
        case "flow":
          return (b.flow.cfs ?? -1) - (a.flow.cfs ?? -1);
        case "class":
          return b.maxClass - a.maxClass || b.minClass - a.minClass;
        case "name":
          return a.name.localeCompare(b.name);
        default:
          return 0;
      }
    });

    return list;
  }, [
    rivers,
    regionFilter,
    favorites,
    typeFilter,
    classFilter,
    statusFilter,
    trendFilter,
    searchQuery,
    sortBy,
  ]);

  const syncedTimeLabel = useMemo(() => {
    try {
      return new Date(fetchedAt).toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return "just now";
    }
  }, [fetchedAt]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Waves size={20} strokeWidth={2.2} />
            </div>
            <div className="brand-title-wrap">
              <div className="brand-title-row">
                <h1 className="brand-title">{APP_NAME}</h1>
                <span className="version-pill mono" id="app-version-badge">
                  v{APP_VERSION}
                </span>
              </div>
              <span className="brand-subtitle">
                Live Whitewater Rivers &amp; Creeks
              </span>
            </div>
          </div>

          <div className="origin-bar">
            <form className="origin-form" onSubmit={handleLocationSubmit}>
              <MapPin size={15} className="origin-icon" aria-hidden="true" />
              <input
                id="origin-location-input"
                type="text"
                className="origin-input"
                placeholder="Starting city, state, or ZIP (e.g. Bend, OR)"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                aria-label="Starting city, state, or ZIP code for driving distance"
              />
              <button
                id="origin-location-submit"
                type="submit"
                className="origin-submit"
                disabled={geocoding || !locationInput.trim()}
              >
                {geocoding ? "Finding…" : "Set Origin"}
              </button>
            </form>
            <button
              id="use-gps-btn"
              type="button"
              className="btn btn-icon"
              onClick={handleUseGeolocation}
              disabled={locatingGps}
              title="Use my current browser location"
              aria-label="Use my current browser location"
            >
              {locatingGps ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <Compass size={16} />
              )}
            </button>
          </div>

          <div className="header-actions">
            <button
              id="add-gauge-btn"
              type="button"
              className="btn btn-primary"
              onClick={() => setAddModalOpen(true)}
            >
              <Plus size={15} />
              Add Gauge
            </button>
            <button
              id="refresh-data-btn"
              type="button"
              className="btn btn-icon"
              onClick={() => fetchLiveConditions(origin, customRivers)}
              disabled={loading}
              title="Refresh live USGS flows and weather"
              aria-label="Refresh live flows and weather"
            >
              <RefreshCw size={15} className={loading ? "spin" : ""} />
            </button>
            <button
              id="theme-toggle-btn"
              type="button"
              className="btn btn-icon"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {/* Regional Origin Presets & Sync Info */}
        <div className="location-strip">
          <div className="preset-row">
            <span className="preset-label">Driving from:</span>
            {PRESET_LOCATIONS.map((preset) => {
              const active = origin.label === preset.label;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`preset-chip ${active ? "active" : ""}`}
                  onClick={() => applyOrigin(preset)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="sync-meta mono">
            <span>Origin: {origin.label}</span>
            <span>·</span>
            <span>Synced {syncedTimeLabel}</span>
          </div>
        </div>

        {locationError && <div className="location-error">{locationError}</div>}

        {/* Telemetry Summary Strip */}
        <section className="telemetry-strip" aria-label="Conditions summary">
          <div className="telemetry-cell">
            <span className="telemetry-label">Optimal Flow</span>
            <div className="telemetry-value-row">
              <span className="telemetry-value mono" style={{ color: "var(--status-optimal-text)" }}>
                {summary.optimal}
              </span>
              <span className="telemetry-sub">in prime range</span>
            </div>
          </div>

          <div className="telemetry-cell">
            <span className="telemetry-label">Runnable Now</span>
            <div className="telemetry-value-row">
              <span className="telemetry-value mono">{summary.runnable}</span>
              <span className="telemetry-sub">low / optimal / high</span>
            </div>
          </div>

          <div className="telemetry-cell">
            <span className="telemetry-label">Closest Runnable</span>
            <div className="telemetry-value-row">
              <span
                className="telemetry-value"
                style={{ fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {summary.closestRunnable ? summary.closestRunnable.name : "None"}
              </span>
              <span className="telemetry-sub mono">
                {summary.closestRunnable?.drive
                  ? `${summary.closestRunnable.drive.distanceMiles} mi`
                  : "—"}
              </span>
            </div>
          </div>

          <div className="telemetry-cell">
            <span className="telemetry-label">Monitored Gauges</span>
            <div className="telemetry-value-row">
              <span className="telemetry-value mono">{summary.total}</span>
              <span className="telemetry-sub">
                {summary.riversCount} rivers · {summary.creeksCount} creeks
              </span>
            </div>
          </div>
        </section>

        {/* Filter & Sort Controls */}
        <section className="controls-panel" aria-label="Filter and sort waterways">
          <div className="controls-row">
            <div className="region-tabs" role="tablist" aria-label="Regions">
              {(["All", ...REGIONS, "Favorites"] as RegionFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={regionFilter === tab}
                  className={`tab-btn ${regionFilter === tab ? "active" : ""}`}
                  onClick={() => setRegionFilter(tab)}
                >
                  {tab === "Favorites" && <Star size={13} />}
                  {tab === "All" ? "All Regions" : tab}
                  <span className="tab-count mono">{regionCounts[tab] ?? 0}</span>
                </button>
              ))}
            </div>

            <div className="segmented" aria-label="View layout">
              <button
                id="view-grid-btn"
                type="button"
                className={`segmented-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid size={13} />
                Cards
              </button>
              <button
                id="view-table-btn"
                type="button"
                className={`segmented-btn ${viewMode === "table" ? "active" : ""}`}
                onClick={() => setViewMode("table")}
              >
                <List size={13} />
                Table
              </button>
            </div>
          </div>

          <div className="controls-row">
            <div className="search-filter-group">
              <div className="search-wrap">
                <Search size={14} className="search-icon" aria-hidden="true" />
                <input
                  id="river-search-input"
                  type="search"
                  className="search-input"
                  placeholder="Search river, creek, state, or USGS ID…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search rivers and creeks"
                />
              </div>

              <div className="segmented" aria-label="Waterway type">
                {(["all", "river", "creek"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`segmented-btn ${typeFilter === t ? "active" : ""}`}
                    onClick={() => setTypeFilter(t)}
                  >
                    {t === "all" ? "All" : t === "river" ? "Rivers" : "Creeks"}
                  </button>
                ))}
              </div>

              <select
                id="class-filter-select"
                className="select-input"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value as ClassFilter)}
                aria-label="Filter by whitewater class"
              >
                <option value="all">All Classes (I–V)</option>
                <option value="2">Includes Class II</option>
                <option value="3">Includes Class III</option>
                <option value="4">Includes Class IV</option>
                <option value="5">Includes Class V</option>
              </select>

              <select
                id="status-filter-select"
                className="select-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                aria-label="Filter by flow runnability"
              >
                <option value="all">All Flow Levels</option>
                <option value="runnable">Runnable Only</option>
                <option value="optimal">Optimal Flow Only</option>
              </select>

              <select
                id="trend-filter-select"
                className="select-input"
                value={trendFilter}
                onChange={(e) => setTrendFilter(e.target.value as TrendFilter)}
                aria-label="Filter by predictive flow trend"
              >
                <option value="all">All Trends</option>
                <option value="rising">Rising</option>
                <option value="steady">Steady</option>
                <option value="dropping">Dropping</option>
              </select>
            </div>

            <select
              id="sort-rivers-select"
              className="select-input"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort waterways"
            >
              <option value="distance">Sort: Driving Distance</option>
              <option value="status">Sort: Best Flow Now</option>
              <option value="forecast">Sort: Best 48h Outlook</option>
              <option value="flow">Sort: Highest Flow (CFS)</option>
              <option value="class">Sort: Highest Class</option>
              <option value="name">Sort: Name (A–Z)</option>
            </select>
          </div>
        </section>

        {/* Results */}
        {loading && rivers.length === 0 ? (
          <div className="rivers-grid">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="skeleton-card" />
            ))}
          </div>
        ) : visibleRivers.length === 0 ? (
          <div className="empty-state">
            <Waves size={28} />
            <strong>No matching rivers or creeks</strong>
            <span>Try broadening your class, flow status, trend, or region filters.</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setRegionFilter("All");
                setTypeFilter("all");
                setClassFilter("all");
                setStatusFilter("all");
                setTrendFilter("all");
                setSearchQuery("");
              }}
            >
              Reset All Filters
            </button>
          </div>
        ) : viewMode === "grid" ? (
          <section className="rivers-grid" aria-label="Waterways list">
            {visibleRivers.map((river) => {
              const isFav = favorites.includes(river.id);
              const pred = river.flow.prediction;
              return (
                <article
                  key={river.id}
                  id={`river-card-${river.id}`}
                  className="river-card"
                  onClick={() => setSelectedRiverId(river.id)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedRiverId(river.id);
                    }
                  }}
                >
                  <div className="card-top">
                    <div className="card-title-block">
                      <h2 className="card-river-name">{river.name}</h2>
                      <div className="card-section-row">
                        <span className="type-tag">{river.waterwayType}</span>
                        {river.isCustom && <span className="type-tag">Custom</span>}
                        <p className="card-section">
                          {river.section} · {river.state}
                        </p>
                      </div>
                    </div>

                    <div className="card-right-badges">
                      <span className="class-badge" title="Whitewater Difficulty Class">
                        Class {river.classLevel}
                      </span>
                      <button
                        type="button"
                        className={`fav-btn ${isFav ? "is-fav" : ""}`}
                        onClick={(e) => toggleFavorite(river.id, e)}
                        aria-label={isFav ? "Remove from favorites" : "Save to favorites"}
                        title={isFav ? "Remove from favorites" : "Save to favorites"}
                      >
                        <Star size={15} fill={isFav ? "currentColor" : "none"} />
                      </button>
                    </div>
                  </div>

                  <div className="flow-block">
                    <div className="flow-header-row">
                      <div className="flow-reading">
                        <span className="flow-number">
                          {formatFlowValue(river.flow.primaryValue, river.flow.unit)}
                        </span>
                        <span className="flow-unit">{river.flow.unit}</span>
                        {river.flow.unit === "cfs" &&
                          river.flow.gaugeHeightFt !== null && (
                            <span className="flow-secondary mono">
                              {river.flow.gaugeHeightFt.toFixed(2)} ft
                            </span>
                          )}
                      </div>
                      <span className={`status-badge status-${river.flow.status}`}>
                        <span className={`dot dot-${river.flow.status}`} />
                        {statusLabel(river.flow.status)}
                      </span>
                    </div>

                    <FlowBar
                      value={river.flow.primaryValue}
                      unit={river.flow.unit}
                      status={river.flow.status}
                      thresholds={river.thresholds}
                    />

                    {pred && (
                      <div className="trend-row" title={pred.summary}>
                        <span className={`trend-chip trend-${pred.direction} mono`}>
                          <TrendIcon direction={pred.direction} />
                          {pred.direction === "rising"
                            ? "Rising"
                            : pred.direction === "dropping"
                              ? "Dropping"
                              : "Steady"}
                          {pred.ratePctPerDay !== 0 &&
                            ` ${pred.ratePctPerDay > 0 ? "+" : ""}${pred.ratePctPerDay}%/d`}
                        </span>
                        <span className="trend-outlook mono">
                          48h:{" "}
                          <strong style={{ color: "var(--text-primary)" }}>
                            {formatFlowValue(pred.projected48h, river.flow.unit)}
                          </strong>{" "}
                          · {pred.summary}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="card-metrics">
                    <div className="metric-pair" title="Current weather at river">
                      {river.weather ? (
                        <>
                          <WeatherIcon code={river.weather.weatherCode} size={15} />
                          <strong className="mono">{river.weather.tempF}°F</strong>
                          <span className="metric-sub">
                            {river.weather.condition} ·{" "}
                            <Wind
                              size={11}
                              style={{ display: "inline", verticalAlign: "-1px" }}
                            />{" "}
                            {river.weather.windMph} mph
                          </span>
                        </>
                      ) : (
                        <span className="metric-sub">Weather unavailable</span>
                      )}
                    </div>

                    <div
                      className="metric-pair mono"
                      style={{ flexShrink: 0 }}
                      title={
                        river.drive?.source === "osrm"
                          ? "Highway driving distance from origin"
                          : "Estimated driving distance from origin"
                      }
                    >
                      <Car size={14} />
                      {river.drive ? (
                        <span>
                          <strong>{river.drive.distanceMiles.toLocaleString()} mi</strong>{" "}
                          <span className="metric-sub">
                            {formatDriveDuration(river.drive.durationMinutes)}
                          </span>
                        </span>
                      ) : (
                        <span className="metric-sub">—</span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        ) : (
          <section className="table-wrap" aria-label="Waterways comparison table">
            <table className="rivers-table">
              <thead>
                <tr>
                  <th>Waterway &amp; Section</th>
                  <th>Class</th>
                  <th>Live Flow</th>
                  <th>48h Trend</th>
                  <th>Status</th>
                  <th>Weather</th>
                  <th>Drive from {origin.label}</th>
                </tr>
              </thead>
              <tbody>
                {visibleRivers.map((river) => {
                  const pred = river.flow.prediction;
                  return (
                    <tr
                      key={river.id}
                      onClick={() => setSelectedRiverId(river.id)}
                    >
                      <td>
                        <div className="table-name">
                          {river.name}{" "}
                          <span className="type-tag" style={{ marginLeft: 4 }}>
                            {river.waterwayType}
                          </span>
                        </div>
                        <div className="table-sub">
                          {river.section} · {river.state} · USGS #{river.usgsSiteId}
                        </div>
                      </td>
                      <td>
                        <span className="class-badge">Class {river.classLevel}</span>
                      </td>
                      <td className="mono">
                        <strong>
                          {formatFlowValue(river.flow.primaryValue, river.flow.unit)}{" "}
                          {river.flow.unit.toUpperCase()}
                        </strong>
                        {river.flow.unit === "cfs" &&
                          river.flow.gaugeHeightFt !== null && (
                            <div className="table-sub">
                              {river.flow.gaugeHeightFt.toFixed(2)} ft
                            </div>
                          )}
                      </td>
                      <td className="mono">
                        {pred ? (
                          <div>
                            <span className={`trend-chip trend-${pred.direction}`}>
                              <TrendIcon direction={pred.direction} />
                              {formatFlowValue(pred.projected48h, river.flow.unit)}{" "}
                              {river.flow.unit.toUpperCase()}
                            </span>
                            <div className="table-sub" style={{ marginTop: 3 }}>
                              {pred.summary}
                            </div>
                          </div>
                        ) : (
                          <span className="table-sub">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge status-${river.flow.status}`}>
                          <span className={`dot dot-${river.flow.status}`} />
                          {statusLabel(river.flow.status)}
                        </span>
                      </td>
                      <td>
                        {river.weather ? (
                          <div className="metric-pair">
                            <WeatherIcon code={river.weather.weatherCode} size={14} />
                            <strong className="mono">{river.weather.tempF}°F</strong>
                            <span className="table-sub">{river.weather.condition}</span>
                          </div>
                        ) : (
                          <span className="table-sub">—</span>
                        )}
                      </td>
                      <td className="mono">
                        {river.drive ? (
                          <>
                            <strong>{river.drive.distanceMiles.toLocaleString()} mi</strong>{" "}
                            <span className="table-sub">
                              ({formatDriveDuration(river.drive.durationMinutes)})
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </main>

      <footer className="app-footer">
        <div className="footer-inner">
          <div className="footer-left">
            <strong style={{ color: "var(--text-primary)" }}>{APP_NAME}</strong>
            <span className="version-pill mono" id="footer-version-badge">
              v{APP_VERSION}
            </span>
            <span>Live telemetry: USGS Water Data · Open-Meteo · OSRM</span>
          </div>
          <div className="footer-right">
            <span>
              Always scout and verify local hazards before launching.
            </span>
          </div>
        </div>
      </footer>

      <RiverDetailDrawer
        river={selectedRiver}
        origin={origin}
        onClose={() => setSelectedRiverId(null)}
        onDeleteCustom={handleDeleteCustomRiver}
      />

      <AddGaugeModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAdd={handleAddCustomRiver}
      />
    </div>
  );
}
