export type Region =
  | "Pacific Northwest"
  | "Southeast"
  | "Rockies"
  | "California"
  | "Northeast";

export type WaterwayType = "river" | "creek";

export type FlowUnit = "cfs" | "ft";

export type FlowStatus =
  | "too-low"
  | "low"
  | "optimal"
  | "high"
  | "flood"
  | "unknown";

export type ClassLevel =
  | "I-II"
  | "II"
  | "II-III"
  | "III"
  | "III-IV"
  | "III-V"
  | "IV"
  | "IV-V"
  | "V";

export interface FlowThresholds {
  minRunnable: number;
  optimalLow: number;
  optimalHigh: number;
  highWater: number;
}

export interface RiverDefinition {
  id: string;
  name: string;
  section: string;
  waterwayType: WaterwayType;
  state: string;
  region: Region;
  usgsSiteId: string;
  lat: number;
  lon: number;
  classLevel: ClassLevel;
  minClass: number;
  maxClass: number;
  lengthMiles: number;
  gradientFpm: number;
  flowUnit: FlowUnit;
  thresholds: FlowThresholds;
  putIn: string;
  takeOut: string;
  season: string;
  description: string;
  isCustom?: boolean;
}

export interface FlowReading {
  cfs: number | null;
  gaugeHeightFt: number | null;
  primaryValue: number | null;
  unit: FlowUnit;
  status: FlowStatus;
  observedAt: string | null;
  source: "usgs-live" | "unavailable";
}

export interface DailyForecast {
  date: string;
  weatherCode: number;
  condition: string;
  tempMaxF: number;
  tempMinF: number;
  precipChance: number;
}

export interface WeatherData {
  tempF: number;
  feelsLikeF: number;
  weatherCode: number;
  condition: string;
  windMph: number;
  precipChance: number;
  highF: number;
  lowF: number;
  daily: DailyForecast[];
}

export interface DriveInfo {
  distanceMiles: number;
  durationMinutes: number;
  source: "osrm" | "estimated";
}

export interface RiverCondition extends RiverDefinition {
  flow: FlowReading;
  weather: WeatherData | null;
  drive: DriveInfo | null;
}

export interface UserLocation {
  label: string;
  lat: number;
  lon: number;
  source: "preset" | "search" | "geolocation";
}

export interface HydrographPoint {
  time: string;
  value: number;
}

export interface RiversApiResponse {
  version: string;
  fetchedAt: string;
  origin: { lat: number; lon: number };
  rivers: RiverCondition[];
}
