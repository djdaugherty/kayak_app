import { getCached, setCached } from "./cache";
import { computeQuickPrediction, type DailyRecord } from "./forecast";
import { classifyFlow } from "./rivers";
import type {
  DailyForecast,
  DriveInfo,
  FlowReading,
  HydrographPoint,
  RiverCondition,
  RiverDefinition,
  WeatherData,
} from "./types";

const USGS_API_BASE = "https://api.waterdata.usgs.gov/ogcapi/v0";
const OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast";
const OPEN_METEO_GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
const OSRM_TABLE_BASE = "https://router.project-osrm.org/table/v1/driving";

const USGS_TTL_MS = 5 * 60 * 1000;
const RECENT_DAILY_TTL_MS = 30 * 60 * 1000;
const MULTI_YEAR_TTL_MS = 6 * 60 * 60 * 1000;
const WEATHER_TTL_MS = 15 * 60 * 1000;
const DRIVE_TTL_MS = 30 * 60 * 1000;
const HISTORY_TTL_MS = 10 * 60 * 1000;

interface UsgsRawReading {
  cfs: number | null;
  gaugeHeightFt: number | null;
  observedAt: string | null;
}

interface RecentDailyByParam {
  cfs: DailyRecord[];
  ft: DailyRecord[];
}

export function describeWeatherCode(code: number): string {
  if (code === 0) return "Clear";
  if (code === 1) return "Mostly Clear";
  if (code === 2) return "Partly Cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 55) return "Drizzle";
  if (code >= 56 && code <= 57) return "Freezing Drizzle";
  if (code === 61) return "Light Rain";
  if (code === 63) return "Rain";
  if (code === 65) return "Heavy Rain";
  if (code >= 66 && code <= 67) return "Freezing Rain";
  if (code === 71) return "Light Snow";
  if (code === 73) return "Snow";
  if (code === 75 || code === 77) return "Heavy Snow";
  if (code >= 80 && code <= 82) return "Rain Showers";
  if (code >= 85 && code <= 86) return "Snow Showers";
  if (code === 95) return "Thunderstorm";
  if (code >= 96 && code <= 99) return "Severe Storm";
  return "Mixed";
}

function haversineMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function estimateDrive(
  origin: { lat: number; lon: number },
  dest: { lat: number; lon: number }
): DriveInfo {
  const straight = haversineMiles(origin.lat, origin.lon, dest.lat, dest.lon);
  const roadMiles = Math.max(1, Math.round(straight * 1.26));
  const avgSpeedMph = roadMiles > 150 ? 56 : 44;
  const durationMinutes = Math.max(2, Math.round((roadMiles / avgSpeedMph) * 60));
  return {
    distanceMiles: roadMiles,
    durationMinutes,
    source: "estimated",
  };
}

export async function fetchUsgsBatch(
  siteIds: string[]
): Promise<Map<string, UsgsRawReading>> {
  const uniqueIds = Array.from(new Set(siteIds.filter(Boolean))).sort();
  const result = new Map<string, UsgsRawReading>();
  if (uniqueIds.length === 0) return result;

  const cacheKey = `usgs:${uniqueIds.join(",")}`;
  const cached = getCached<Array<[string, UsgsRawReading]>>(cacheKey);
  if (cached) {
    return new Map(cached);
  }

  try {
    const monitoringIds = uniqueIds.map((id) => `USGS-${id}`).join(",");
    const url = `${USGS_API_BASE}/collections/latest-continuous/items?f=json&monitoring_location_id=${encodeURIComponent(
      monitoringIds
    )}&parameter_code=00060,00065&limit=500`;

    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "EddyLine-KayakApp/0.3" },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`USGS HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      features?: Array<{
        properties?: {
          monitoring_location_id?: string;
          parameter_code?: string;
          value?: string | number | null;
          time?: string | null;
        };
      }>;
    };

    for (const feature of data.features ?? []) {
      const props = feature.properties;
      if (!props?.monitoring_location_id || !props.parameter_code) continue;
      const siteId = props.monitoring_location_id.replace(/^USGS-/, "");
      const existing = result.get(siteId) ?? {
        cfs: null,
        gaugeHeightFt: null,
        observedAt: null,
      };
      const numeric =
        props.value !== null && props.value !== undefined && props.value !== ""
          ? Number(props.value)
          : NaN;
      if (!Number.isNaN(numeric) && numeric >= -100) {
        if (props.parameter_code === "00060" && existing.cfs === null) {
          existing.cfs = Math.round(numeric);
        } else if (
          props.parameter_code === "00065" &&
          existing.gaugeHeightFt === null
        ) {
          existing.gaugeHeightFt = Math.round(numeric * 100) / 100;
        }
      }
      if (props.time && (!existing.observedAt || props.time > existing.observedAt)) {
        existing.observedAt = props.time;
      }
      result.set(siteId, existing);
    }

    setCached(cacheKey, Array.from(result.entries()), USGS_TTL_MS);
  } catch (err) {
    console.error("USGS batch fetch failed:", err);
  }

  return result;
}

export async function fetchRecentDailyBatch(
  siteIds: string[]
): Promise<Map<string, RecentDailyByParam>> {
  const uniqueIds = Array.from(new Set(siteIds.filter(Boolean))).sort();
  const result = new Map<string, RecentDailyByParam>();
  if (uniqueIds.length === 0) return result;

  const cacheKey = `usgs-daily-10d:${uniqueIds.join(",")}`;
  const cached = getCached<Array<[string, RecentDailyByParam]>>(cacheKey);
  if (cached) {
    return new Map(cached);
  }

  try {
    const since = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);
    const monitoringIds = uniqueIds.map((id) => `USGS-${id}`).join(",");
    const url = `${USGS_API_BASE}/collections/daily/items?f=json&monitoring_location_id=${encodeURIComponent(
      monitoringIds
    )}&parameter_code=00060,00065&statistic_id=00003&datetime=${since}/..&limit=1500`;

    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "EddyLine-KayakApp/0.3" },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });

    if (!res.ok) throw new Error(`USGS recent daily HTTP ${res.status}`);

    const data = (await res.json()) as {
      features?: Array<{
        properties?: {
          monitoring_location_id?: string;
          parameter_code?: string;
          time?: string;
          value?: string | number | null;
        };
      }>;
    };

    for (const f of data.features ?? []) {
      const p = f.properties;
      if (!p?.monitoring_location_id || !p.parameter_code || !p.time) continue;
      const numeric =
        p.value !== null && p.value !== undefined && p.value !== ""
          ? Number(p.value)
          : NaN;
      if (Number.isNaN(numeric) || numeric < 0) continue;

      const siteId = p.monitoring_location_id.replace(/^USGS-/, "");
      const bucket = result.get(siteId) ?? { cfs: [], ft: [] };
      const date = p.time.slice(0, 10);

      if (p.parameter_code === "00060") {
        bucket.cfs.push({ date, value: numeric });
      } else if (p.parameter_code === "00065") {
        bucket.ft.push({ date, value: numeric });
      }
      result.set(siteId, bucket);
    }

    // Deduplicate and sort each site's records ascending by date
    for (const [, bucket] of result) {
      const dedupeSort = (arr: DailyRecord[]) => {
        const m = new Map<string, number>();
        for (const r of arr) m.set(r.date, r.value);
        return Array.from(m.entries())
          .map(([date, value]) => ({ date, value }))
          .sort((a, b) => a.date.localeCompare(b.date));
      };
      bucket.cfs = dedupeSort(bucket.cfs);
      bucket.ft = dedupeSort(bucket.ft);
    }

    setCached(cacheKey, Array.from(result.entries()), RECENT_DAILY_TTL_MS);
  } catch (err) {
    console.error("USGS recent daily batch failed:", err);
  }

  return result;
}

export async function fetchMultiYearDailyHistory(
  siteId: string,
  paramCode: "00060" | "00065" = "00060"
): Promise<DailyRecord[]> {
  const cleanId = siteId.replace(/[^0-9]/g, "");
  if (!cleanId) return [];

  const cacheKey = `usgs-daily-10y:${cleanId}:${paramCode}`;
  const cached = getCached<DailyRecord[]>(cacheKey);
  if (cached) return cached;

  try {
    const startYear = new Date().getUTCFullYear() - 10;
    const url = `${USGS_API_BASE}/collections/daily/items?f=json&monitoring_location_id=USGS-${cleanId}&parameter_code=${paramCode}&statistic_id=00003&datetime=${startYear}-01-01/..&sortby=-time&limit=4000`;

    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "EddyLine-KayakApp/0.3" },
      signal: AbortSignal.timeout(14000),
      cache: "no-store",
    });

    if (!res.ok) throw new Error(`USGS 10y daily HTTP ${res.status}`);

    const data = (await res.json()) as {
      features?: Array<{
        properties?: {
          time?: string;
          value?: string | number | null;
        };
      }>;
    };

    const byDate = new Map<string, number>();
    for (const f of data.features ?? []) {
      const t = f.properties?.time;
      const v = Number(f.properties?.value);
      if (t && !Number.isNaN(v) && v >= 0) {
        const d = t.slice(0, 10);
        if (!byDate.has(d)) byDate.set(d, v);
      }
    }

    const records = Array.from(byDate.entries())
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date));

    setCached(cacheKey, records, MULTI_YEAR_TTL_MS);
    return records;
  } catch (err) {
    console.error("USGS 10-year daily fetch failed:", err);
    return [];
  }
}

export async function fetchUsgsHistory(
  siteId: string,
  paramCode: "00060" | "00065" = "00060"
): Promise<HydrographPoint[]> {
  const cleanId = siteId.replace(/[^0-9]/g, "");
  if (!cleanId) return [];

  const cacheKey = `history:${cleanId}:${paramCode}`;
  const cached = getCached<HydrographPoint[]>(cacheKey);
  if (cached) return cached;

  try {
    const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const url = `${USGS_API_BASE}/collections/continuous/items?f=json&monitoring_location_id=USGS-${cleanId}&parameter_code=${paramCode}&datetime=${encodeURIComponent(
      since
    )}/..&sortby=time&limit=250`;

    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "EddyLine-KayakApp/0.3" },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });

    if (!res.ok) throw new Error(`USGS history HTTP ${res.status}`);

    const data = (await res.json()) as {
      features?: Array<{
        properties?: {
          time?: string;
          value?: string | number | null;
        };
      }>;
    };

    const rawPoints: HydrographPoint[] = [];
    for (const f of data.features ?? []) {
      const t = f.properties?.time;
      const v = Number(f.properties?.value);
      if (t && !Number.isNaN(v) && v >= 0) {
        rawPoints.push({ time: t, value: v });
      }
    }

    const maxPts = 48;
    let points = rawPoints;
    if (rawPoints.length > maxPts) {
      const step = (rawPoints.length - 1) / (maxPts - 1);
      points = Array.from({ length: maxPts }, (_, i) => {
        const idx = Math.round(i * step);
        return rawPoints[idx];
      });
    }

    setCached(cacheKey, points, HISTORY_TTL_MS);
    return points;
  } catch (err) {
    console.error("USGS history fetch failed:", err);
    return [];
  }
}

export async function lookupUsgsStation(siteId: string): Promise<{
  siteId: string;
  stationName: string;
  state: string;
  lat: number;
  lon: number;
  cfs: number | null;
  gaugeHeightFt: number | null;
  observedAt: string | null;
} | null> {
  const cleanId = siteId.replace(/[^0-9]/g, "");
  if (cleanId.length < 7 || cleanId.length > 15) return null;

  try {
    const [metaRes, flowMap] = await Promise.all([
      fetch(
        `${USGS_API_BASE}/collections/monitoring-locations/items/USGS-${cleanId}?f=json`,
        {
          headers: { Accept: "application/json", "User-Agent": "EddyLine-KayakApp/0.3" },
          signal: AbortSignal.timeout(10000),
          cache: "no-store",
        }
      ),
      fetchUsgsBatch([cleanId]),
    ]);

    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as {
      properties?: {
        monitoring_location_name?: string;
        state_name?: string;
      };
      geometry?: { coordinates?: [number, number] };
    };

    const coords = meta.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;

    const flow = flowMap.get(cleanId);
    return {
      siteId: cleanId,
      stationName: meta.properties?.monitoring_location_name ?? `USGS ${cleanId}`,
      state: meta.properties?.state_name ?? "US",
      lon: coords[0],
      lat: coords[1],
      cfs: flow?.cfs ?? null,
      gaugeHeightFt: flow?.gaugeHeightFt ?? null,
      observedAt: flow?.observedAt ?? null,
    };
  } catch (err) {
    console.error("USGS lookup failed:", err);
    return null;
  }
}

interface OpenMeteoLocationPayload {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
    precipitation_sum?: number[];
  };
}

function parseOpenMeteoPayload(item: OpenMeteoLocationPayload): WeatherData | null {
  if (!item?.current) return null;
  const code = item.current.weather_code ?? 0;
  const dailyTimes = item.daily?.time ?? [];
  const daily: DailyForecast[] = dailyTimes.slice(0, 3).map((date, idx) => {
    const dCode = item.daily?.weather_code?.[idx] ?? code;
    const rawPrecip = item.daily?.precipitation_sum?.[idx] ?? 0;
    return {
      date,
      weatherCode: dCode,
      condition: describeWeatherCode(dCode),
      tempMaxF: Math.round(
        item.daily?.temperature_2m_max?.[idx] ?? item.current?.temperature_2m ?? 50
      ),
      tempMinF: Math.round(
        item.daily?.temperature_2m_min?.[idx] ?? item.current?.temperature_2m ?? 40
      ),
      precipChance: Math.round(item.daily?.precipitation_probability_max?.[idx] ?? 0),
      precipInches: Math.round(Math.max(0, rawPrecip) * 100) / 100,
    };
  });

  return {
    tempF: Math.round(item.current.temperature_2m ?? 50),
    feelsLikeF: Math.round(
      item.current.apparent_temperature ?? item.current.temperature_2m ?? 50
    ),
    weatherCode: code,
    condition: describeWeatherCode(code),
    windMph: Math.round(item.current.wind_speed_10m ?? 0),
    precipChance: daily[0]?.precipChance ?? 0,
    highF: daily[0]?.tempMaxF ?? Math.round(item.current.temperature_2m ?? 50),
    lowF: daily[0]?.tempMinF ?? Math.round(item.current.temperature_2m ?? 45),
    daily,
  };
}

export async function fetchSingleWeather(
  lat: number,
  lon: number
): Promise<WeatherData | null> {
  const cacheKey = `weather-single:${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = getCached<WeatherData>(cacheKey);
  if (cached) return cached;

  try {
    const url = `${OPEN_METEO_FORECAST}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
      4
    )}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=3`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as OpenMeteoLocationPayload;
    const parsed = parseOpenMeteoPayload(raw);
    if (parsed) setCached(cacheKey, parsed, WEATHER_TTL_MS);
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchWeatherBatch(
  rivers: RiverDefinition[]
): Promise<Map<string, WeatherData>> {
  const result = new Map<string, WeatherData>();
  if (rivers.length === 0) return result;

  const keySig = rivers
    .map((r) => `${r.id}:${r.lat.toFixed(2)},${r.lon.toFixed(2)}`)
    .join("|");
  const cacheKey = `weather:${keySig}`;
  const cached = getCached<Array<[string, WeatherData]>>(cacheKey);
  if (cached) return new Map(cached);

  try {
    const lats = rivers.map((r) => r.lat.toFixed(4)).join(",");
    const lons = rivers.map((r) => r.lon.toFixed(4)).join(",");
    const url = `${OPEN_METEO_FORECAST}?latitude=${lats}&longitude=${lons}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=3`;

    const res = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);

    const raw = (await res.json()) as
      | OpenMeteoLocationPayload
      | OpenMeteoLocationPayload[];
    const list = Array.isArray(raw) ? raw : [raw];

    rivers.forEach((river, idx) => {
      const parsed = parseOpenMeteoPayload(list[idx]);
      if (parsed) result.set(river.id, parsed);
    });

    setCached(cacheKey, Array.from(result.entries()), WEATHER_TTL_MS);
  } catch (err) {
    console.error("Open-Meteo batch fetch failed:", err);
  }

  return result;
}

export async function fetchDrivingBatch(
  origin: { lat: number; lon: number },
  rivers: RiverDefinition[]
): Promise<Map<string, DriveInfo>> {
  const result = new Map<string, DriveInfo>();
  if (rivers.length === 0) return result;

  const cacheKey = `drive:${origin.lat.toFixed(3)},${origin.lon.toFixed(3)}:${rivers
    .map((r) => r.id)
    .join(",")}`;
  const cached = getCached<Array<[string, DriveInfo]>>(cacheKey);
  if (cached) return new Map(cached);

  try {
    const coords = [
      `${origin.lon.toFixed(5)},${origin.lat.toFixed(5)}`,
      ...rivers.map((r) => `${r.lon.toFixed(5)},${r.lat.toFixed(5)}`),
    ].join(";");

    const url = `${OSRM_TABLE_BASE}/${coords}?sources=0&annotations=distance,duration`;
    const res = await fetch(url, {
      headers: { "User-Agent": "EddyLine-KayakApp/0.3" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = (await res.json()) as {
      code?: string;
      distances?: Array<Array<number | null>>;
      durations?: Array<Array<number | null>>;
    };

    const distances = data.distances?.[0];
    const durations = data.durations?.[0];

    if (data.code === "Ok" && distances && durations) {
      rivers.forEach((river, idx) => {
        const meters = distances[idx + 1];
        const seconds = durations[idx + 1];
        if (
          typeof meters === "number" &&
          typeof seconds === "number" &&
          meters >= 0 &&
          seconds >= 0
        ) {
          result.set(river.id, {
            distanceMiles: Math.max(1, Math.round(meters / 1609.344)),
            durationMinutes: Math.max(1, Math.round(seconds / 60)),
            source: "osrm",
          });
        } else {
          result.set(river.id, estimateDrive(origin, river));
        }
      });
      setCached(cacheKey, Array.from(result.entries()), DRIVE_TTL_MS);
      return result;
    }
  } catch (err) {
    console.error("OSRM batch routing failed, falling back to estimated road distances:", err);
  }

  for (const river of rivers) {
    result.set(river.id, estimateDrive(origin, river));
  }
  return result;
}

export async function geocodeQuery(
  query: string
): Promise<{ label: string; lat: number; lon: number } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const coordMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return {
        label: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
        lat,
        lon,
      };
    }
  }

  if (/^\d{5}$/.test(trimmed)) {
    try {
      const zipRes = await fetch(`https://api.zippopotam.us/us/${trimmed}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (zipRes.ok) {
        const zipData = (await zipRes.json()) as {
          places?: Array<{
            "place name": string;
            "state abbreviation": string;
            latitude: string;
            longitude: string;
          }>;
        };
        const place = zipData.places?.[0];
        if (place) {
          return {
            label: `${place["place name"]}, ${place["state abbreviation"]} (${trimmed})`,
            lat: Number(place.latitude),
            lon: Number(place.longitude),
          };
        }
      }
    } catch {
      // Fall through to Open-Meteo geocoding
    }
  }

  const parts = trimmed
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const searchName = parts[0] || trimmed;
  const stateHint = parts[1]?.toLowerCase();

  try {
    const url = `${OPEN_METEO_GEOCODE}?name=${encodeURIComponent(
      searchName
    )}&count=10&language=en&format=json&countryCode=US`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country_code?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const results = data.results ?? [];
    if (results.length === 0) return null;

    const US_STATE_ABBR: Record<string, string> = {
      al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california",
      co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia",
      hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa",
      ks: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland",
      ma: "massachusetts", mi: "michigan", mn: "minnesota", ms: "mississippi", mo: "missouri",
      mt: "montana", ne: "nebraska", nv: "nevada", nh: "new hampshire", nj: "new jersey",
      nm: "new mexico", ny: "new york", nc: "north carolina", nd: "north dakota", oh: "ohio",
      ok: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhode island", sc: "south carolina",
      sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont",
      va: "virginia", wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming",
      dc: "district of columbia",
    };

    let picked = results[0];
    if (stateHint) {
      const fullHint = US_STATE_ABBR[stateHint] ?? stateHint;
      const matched = results.find(
        (r) =>
          r.admin1?.toLowerCase() === fullHint ||
          r.admin1?.toLowerCase().startsWith(fullHint)
      );
      if (matched) picked = matched;
    }

    const label = picked.admin1 ? `${picked.name}, ${picked.admin1}` : picked.name;
    return {
      label,
      lat: picked.latitude,
      lon: picked.longitude,
    };
  } catch (err) {
    console.error("Geocoding failed:", err);
    return null;
  }
}

export async function enrichRivers(
  rivers: RiverDefinition[],
  origin: { lat: number; lon: number }
): Promise<RiverCondition[]> {
  const siteIds = rivers.map((r) => r.usgsSiteId);
  const [usgsMap, recentDailyMap, weatherMap, driveMap] = await Promise.all([
    fetchUsgsBatch(siteIds),
    fetchRecentDailyBatch(siteIds),
    fetchWeatherBatch(rivers),
    fetchDrivingBatch(origin, rivers),
  ]);

  return rivers.map((river) => {
    const raw = usgsMap.get(river.usgsSiteId);
    const primaryValue =
      river.flowUnit === "ft"
        ? raw?.gaugeHeightFt ?? null
        : raw?.cfs ?? null;

    const weather = weatherMap.get(river.id) ?? null;
    const recentDailyBucket = recentDailyMap.get(river.usgsSiteId);
    const recentDaily =
      river.flowUnit === "ft"
        ? recentDailyBucket?.ft ?? []
        : recentDailyBucket?.cfs ?? [];

    const prediction = computeQuickPrediction({
      currentValue: primaryValue,
      unit: river.flowUnit,
      thresholds: river.thresholds,
      recentDaily,
      weatherDaily: weather?.daily,
    });

    const flow: FlowReading = {
      cfs: raw?.cfs ?? null,
      gaugeHeightFt: raw?.gaugeHeightFt ?? null,
      primaryValue,
      unit: river.flowUnit,
      status: classifyFlow(primaryValue, river.thresholds),
      observedAt: raw?.observedAt ?? null,
      source: primaryValue !== null ? "usgs-live" : "unavailable",
      prediction,
    };

    return {
      ...river,
      flow,
      weather,
      drive: driveMap.get(river.id) ?? null,
    };
  });
}
