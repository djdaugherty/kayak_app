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

export type TrendDirection = "rising" | "steady" | "dropping";

export type ForecastConfidence = "high" | "medium" | "low";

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

export interface FlowPredictionSummary {
  direction: TrendDirection;
  ratePctPerDay: number;
  projected24h: number;
  projected48h: number;
  projectedStatus24h: FlowStatus;
  projectedStatus48h: FlowStatus;
  confidence: ForecastConfidence;
  summary: string;
}

export interface FlowReading {
  cfs: number | null;
  gaugeHeightFt: number | null;
  primaryValue: number | null;
  unit: FlowUnit;
  status: FlowStatus;
  observedAt: string | null;
  source: "usgs-live" | "unavailable";
  prediction: FlowPredictionSummary | null;
}

export interface DailyForecast {
  date: string;
  weatherCode: number;
  condition: string;
  tempMaxF: number;
  tempMinF: number;
  precipChance: number;
  precipInches: number;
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

export interface ForecastPoint {
  time: string;
  hoursAhead: number;
  value: number;
  low: number;
  high: number;
  status: FlowStatus;
}

export interface SeasonalStats {
  yearsAnalyzed: number;
  sampleCount: number;
  median: number;
  p25: number;
  p75: number;
  p10: number;
  p90: number;
  currentPercentile: number | null;
  ratioToMedian: number | null;
  typical7DayChangePct: number;
  empiricalRecessionPctPerDay: number;
}

export interface MonthlyProfile {
  month: number; // 0..11
  label: string;
  median: number | null;
  p25: number | null;
  p75: number | null;
  runnablePct: number;
}

export interface DetailedForecast {
  direction: TrendDirection;
  confidence: ForecastConfidence;
  projected24h: number;
  projected48h: number;
  projected72h: number;
  projectedStatus48h: FlowStatus;
  projectedStatus72h: FlowStatus;
  insight: string;
  methodology: string;
  forecastPoints: ForecastPoint[];
  seasonal: SeasonalStats | null;
  monthlyProfile: MonthlyProfile[];
}

export interface RiverHistoryResponse {
  siteId: string;
  param: "00060" | "00065";
  unit: FlowUnit;
  points: HydrographPoint[];
  forecast: DetailedForecast | null;
}

export interface RiversApiResponse {
  version: string;
  fetchedAt: string;
  origin: { lat: number; lon: number };
  rivers: RiverCondition[];
}
