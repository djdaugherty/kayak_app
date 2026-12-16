import { classifyFlow } from "./rivers";
import type {
  DailyForecast,
  DetailedForecast,
  FlowPredictionSummary,
  FlowStatus,
  FlowThresholds,
  FlowUnit,
  ForecastConfidence,
  ForecastPoint,
  HydrographPoint,
  MonthlyProfile,
  SeasonalStats,
  TrendDirection,
} from "./types";

export interface DailyRecord {
  date: string; // YYYY-MM-DD
  value: number;
}

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundForUnit(val: number, unit: FlowUnit): number {
  if (unit === "ft") return Math.round(Math.max(0, val) * 100) / 100;
  return Math.max(0, Math.round(val));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function dayOfYearFromIso(dateStr: string): number {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3) return 1;
  const [, m, d] = parts;
  const dt = Date.UTC(2024, m - 1, d);
  const start = Date.UTC(2024, 0, 1);
  return Math.floor((dt - start) / 86400000) + 1;
}

function circularDayDiff(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return Math.min(diff, 366 - diff);
}

function classifyDirection(ratePctPerDay: number): TrendDirection {
  if (ratePctPerDay >= 4) return "rising";
  if (ratePctPerDay <= -4) return "dropping";
  return "steady";
}

function statusDisplay(status: FlowStatus): string {
  switch (status) {
    case "optimal":
      return "Optimal";
    case "low":
      return "Low";
    case "high":
      return "High";
    case "flood":
      return "Flood";
    case "too-low":
      return "Too Low";
    default:
      return "Unknown";
  }
}

function buildQuickSummaryText(
  currentStatus: FlowStatus,
  projectedStatus24h: FlowStatus,
  projectedStatus48h: FlowStatus,
  direction: TrendDirection,
  precipInches48h: number
): string {
  if (currentStatus !== "optimal" && projectedStatus24h === "optimal") {
    return direction === "dropping"
      ? "Receding into Optimal (~24h)"
      : "Rising into Optimal (~24h)";
  }
  if (currentStatus !== "optimal" && projectedStatus48h === "optimal") {
    return direction === "dropping"
      ? "Dropping toward Optimal (~48h)"
      : "Building toward Optimal (~48h)";
  }
  if (
    (currentStatus === "optimal" || currentStatus === "high") &&
    (projectedStatus48h === "flood" || projectedStatus24h === "flood")
  ) {
    return precipInches48h >= 0.4
      ? "Rising on rain — watch Flood"
      : "Surging toward High/Flood";
  }
  if (currentStatus === "optimal" && projectedStatus48h === "optimal") {
    if (direction === "steady") return "Holding steady in Optimal";
    return direction === "rising"
      ? "Rising within Optimal window"
      : "Receding slowly within Optimal";
  }
  if (currentStatus === "optimal" && projectedStatus48h === "low") {
    return "Dropping toward Low (~48h)";
  }
  if (currentStatus === "high" && direction === "dropping") {
    return "Receding from High water";
  }
  if (precipInches48h >= 0.5 && direction !== "dropping") {
    return `Rain boost (${precipInches48h.toFixed(1)}" / 48h)`;
  }
  if (direction === "rising") return `Trending up toward ${statusDisplay(projectedStatus48h)}`;
  if (direction === "dropping") return `Receding toward ${statusDisplay(projectedStatus48h)}`;
  return `Holding steady (${statusDisplay(projectedStatus48h)})`;
}

/**
 * Fast 24h / 48h flow prediction for cards & comparison table using recent 10-day
 * USGS daily history + live reading + 3-day Open-Meteo precipitation.
 */
export function computeQuickPrediction(params: {
  currentValue: number | null;
  unit: FlowUnit;
  thresholds: FlowThresholds;
  recentDaily: DailyRecord[];
  weatherDaily?: DailyForecast[];
}): FlowPredictionSummary | null {
  const { currentValue, unit, thresholds, recentDaily, weatherDaily } = params;
  if (currentValue === null || Number.isNaN(currentValue) || currentValue < 0) {
    return null;
  }

  const validDaily = recentDaily
    .filter((d) => !Number.isNaN(d.value) && d.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const precip24h = weatherDaily?.[0]?.precipInches ?? 0;
  const precip48h = precip24h + (weatherDaily?.[1]?.precipInches ?? 0);

  // Estimate daily log-rate from recent daily history + live reading
  let dailyLogRate = 0;
  let confidence: ForecastConfidence = "low";

  if (validDaily.length >= 2) {
    const latestDaily = validDaily[validDaily.length - 1];
    const prevDaily = validDaily[validDaily.length - 2];
    const oldestDaily = validDaily[Math.max(0, validDaily.length - 5)];

    // Short-term slope: prev daily -> latest daily -> live instantaneous
    const rRecent = Math.log(Math.max(0.05, latestDaily.value) / Math.max(0.05, prevDaily.value));
    const rLive = Math.log(Math.max(0.05, currentValue) / Math.max(0.05, latestDaily.value));
    const spanDays = Math.max(1, validDaily.length - 1 - Math.max(0, validDaily.length - 5));
    const rMultiDay =
      Math.log(Math.max(0.05, latestDaily.value) / Math.max(0.05, oldestDaily.value)) /
      spanDays;

    // Blend recent momentum with multi-day context; damp sharp spikes
    dailyLogRate = 0.45 * rLive + 0.35 * rRecent + 0.2 * rMultiDay;

    // Hydrologic recession bias: when flow is elevated above optimalHigh and dry, rivers naturally recede
    if (currentValue > thresholds.optimalHigh && precip48h < 0.25 && dailyLogRate > -0.05) {
      dailyLogRate -= 0.08;
    }

    // Check stability across recent days for confidence
    const diffs: number[] = [];
    for (let i = 1; i < validDaily.length; i++) {
      diffs.push(
        Math.abs(
          Math.log(
            Math.max(0.05, validDaily[i].value) / Math.max(0.05, validDaily[i - 1].value)
          )
        )
      );
    }
    const avgAbsStep = diffs.reduce((s, x) => s + x, 0) / Math.max(1, diffs.length);
    confidence = validDaily.length >= 5 && avgAbsStep < 0.22 ? "high" : "medium";
  } else {
    // No daily history (some stage-only gauges) — use conservative precipitation + recession cue
    if (currentValue > thresholds.optimalHigh && precip48h < 0.2) {
      dailyLogRate = -0.06;
    }
    confidence = "low";
  }

  // Precipitation runoff factor (scaled conservatively for CFS vs stage height)
  const rainCoeff = unit === "ft" ? 0.06 : 0.16;
  const rainBoostDay1 = clamp(precip24h * rainCoeff, 0, unit === "ft" ? 0.12 : 0.32);
  const rainBoostDay2 = clamp(
    (weatherDaily?.[1]?.precipInches ?? 0) * rainCoeff,
    0,
    unit === "ft" ? 0.12 : 0.32
  );

  // Clamp base momentum so projections remain physically realistic
  const maxLogStep = unit === "ft" ? 0.14 : 0.35;
  const baseRate = clamp(dailyLogRate, -maxLogStep, maxLogStep);

  // Momentum decays exponentially day 1 -> day 2
  const step1 = clamp(baseRate * 0.72 + rainBoostDay1, -maxLogStep, maxLogStep);
  const step2 = clamp(baseRate * 0.42 + rainBoostDay2, -maxLogStep, maxLogStep);

  const projected24h = roundForUnit(currentValue * Math.exp(step1), unit);
  const projected48h = roundForUnit(projected24h * Math.exp(step2), unit);

  const currentStatus = classifyFlow(currentValue, thresholds);
  const projectedStatus24h = classifyFlow(projected24h, thresholds);
  const projectedStatus48h = classifyFlow(projected48h, thresholds);

  const ratePctPerDay =
    currentValue > 0 ? Math.round(((projected24h - currentValue) / currentValue) * 100) : 0;
  const direction = classifyDirection(ratePctPerDay);

  return {
    direction,
    ratePctPerDay,
    projected24h,
    projected48h,
    projectedStatus24h,
    projectedStatus48h,
    confidence,
    summary: buildQuickSummaryText(
      currentStatus,
      projectedStatus24h,
      projectedStatus48h,
      direction,
      precip48h
    ),
  };
}

/**
 * Compute multi-year seasonal climatology and 12-month median profile from
 * up to 10 years of daily USGS historical data.
 */
function analyzeHistoricalDaily(
  dailyHistory: DailyRecord[],
  currentValue: number | null,
  unit: FlowUnit,
  thresholds: FlowThresholds,
  nowDate: Date
): {
  seasonal: SeasonalStats | null;
  monthlyProfile: MonthlyProfile[];
  volatilityPerDay: number;
} {
  const clean = dailyHistory
    .filter((d) => !Number.isNaN(d.value) && d.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (clean.length < 30) {
    return {
      seasonal: null,
      monthlyProfile: MONTH_LABELS.map((label, month) => ({
        month,
        label,
        median: null,
        p25: null,
        p75: null,
        runnablePct: 0,
      })),
      volatilityPerDay: unit === "ft" ? 0.05 : 0.14,
    };
  }

  // Monthly profile across all years
  const byMonth: number[][] = Array.from({ length: 12 }, () => []);
  const years = new Set<string>();
  const dateMap = new Map<string, number>();

  for (const row of clean) {
    const [y, m] = row.date.split("-");
    const monthIdx = Number(m) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      byMonth[monthIdx].push(row.value);
    }
    if (y) years.add(y);
    dateMap.set(row.date, row.value);
  }

  const monthlyProfile: MonthlyProfile[] = byMonth.map((vals, month) => {
    if (vals.length === 0) {
      return {
        month,
        label: MONTH_LABELS[month],
        median: null,
        p25: null,
        p75: null,
        runnablePct: 0,
      };
    }
    const sorted = [...vals].sort((a, b) => a - b);
    const runnableCount = sorted.filter(
      (v) => v >= thresholds.minRunnable && v <= thresholds.highWater
    ).length;
    return {
      month,
      label: MONTH_LABELS[month],
      median: roundForUnit(percentile(sorted, 0.5), unit),
      p25: roundForUnit(percentile(sorted, 0.25), unit),
      p75: roundForUnit(percentile(sorted, 0.75), unit),
      runnablePct: Math.round((runnableCount / sorted.length) * 100),
    };
  });

  // Same calendar window (±10 days around today's day-of-year across all years)
  const todayIso = nowDate.toISOString().slice(0, 10);
  const todayDoy = dayOfYearFromIso(todayIso);
  const windowVals: number[] = [];
  const windowNext7Changes: number[] = [];
  const recessionSteps: number[] = [];
  const absDailySteps: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const row = clean[i];
    const doy = dayOfYearFromIso(row.date);
    if (circularDayDiff(doy, todayDoy) <= 10) {
      windowVals.push(row.value);

      // Look ahead 7 days in the same year for empirical 7-day seasonal trajectory
      const dt = new Date(`${row.date}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + 7);
      const next7Key = dt.toISOString().slice(0, 10);
      const next7Val = dateMap.get(next7Key);
      if (next7Val && row.value > 0) {
        windowNext7Changes.push((next7Val - row.value) / row.value);
      }

      // Consecutive-day change inside this season
      if (i + 1 < clean.length) {
        const nextRow = clean[i + 1];
        const tA = Date.parse(`${row.date}T00:00:00Z`);
        const tB = Date.parse(`${nextRow.date}T00:00:00Z`);
        if (tB - tA === 86400000) {
          const logStep = Math.log(nextRow.value / row.value);
          absDailySteps.push(Math.abs(logStep));
          if (logStep < 0) {
            recessionSteps.push(logStep);
          }
        }
      }
    }
  }

  if (windowVals.length < 10) {
    return {
      seasonal: null,
      monthlyProfile,
      volatilityPerDay: unit === "ft" ? 0.05 : 0.14,
    };
  }

  const sortedWin = [...windowVals].sort((a, b) => a - b);
  const median = roundForUnit(percentile(sortedWin, 0.5), unit);
  const p25 = roundForUnit(percentile(sortedWin, 0.25), unit);
  const p75 = roundForUnit(percentile(sortedWin, 0.75), unit);
  const p10 = roundForUnit(percentile(sortedWin, 0.1), unit);
  const p90 = roundForUnit(percentile(sortedWin, 0.9), unit);

  let currentPercentile: number | null = null;
  let ratioToMedian: number | null = null;
  if (currentValue !== null && currentValue >= 0) {
    const belowOrEq = sortedWin.filter((v) => v <= currentValue).length;
    currentPercentile = clamp(Math.round((belowOrEq / sortedWin.length) * 100), 1, 99);
    if (median > 0) {
      ratioToMedian = Math.round((currentValue / median) * 100) / 100;
    }
  }

  const sorted7d = [...windowNext7Changes].sort((a, b) => a - b);
  const typical7DayChangePct =
    sorted7d.length > 0 ? Math.round(percentile(sorted7d, 0.5) * 100) : 0;

  const sortedRec = [...recessionSteps].sort((a, b) => a - b);
  const medianRecLog = sortedRec.length > 0 ? percentile(sortedRec, 0.5) : -0.07;
  const empiricalRecessionPctPerDay = Math.round((Math.exp(medianRecLog) - 1) * 100);

  const sortedAbs = [...absDailySteps].sort((a, b) => a - b);
  const volatilityPerDay = clamp(
    sortedAbs.length > 0 ? percentile(sortedAbs, 0.65) : 0.12,
    unit === "ft" ? 0.025 : 0.06,
    unit === "ft" ? 0.14 : 0.38
  );

  return {
    seasonal: {
      yearsAnalyzed: years.size,
      sampleCount: windowVals.length,
      median,
      p25,
      p75,
      p10,
      p90,
      currentPercentile,
      ratioToMedian,
      typical7DayChangePct,
      empiricalRecessionPctPerDay,
    },
    monthlyProfile,
    volatilityPerDay,
  };
}

/**
 * Full 72-hour predictive flow curve + multi-year historical climatology
 * for the river detail drawer.
 */
export function computeDetailedForecast(params: {
  continuousPoints: HydrographPoint[];
  dailyHistory: DailyRecord[];
  unit: FlowUnit;
  thresholds: FlowThresholds;
  weatherDaily?: DailyForecast[];
}): DetailedForecast | null {
  const { continuousPoints, dailyHistory, unit, thresholds, weatherDaily } = params;
  const now = new Date();

  const latestPoint = continuousPoints[continuousPoints.length - 1];
  const latestDaily = dailyHistory[dailyHistory.length - 1];
  const currentValue = latestPoint?.value ?? latestDaily?.value ?? null;

  if (currentValue === null || Number.isNaN(currentValue) || currentValue <= 0) {
    return null;
  }

  const anchorTimeMs = latestPoint ? Date.parse(latestPoint.time) : now.getTime();

  const { seasonal, monthlyProfile, volatilityPerDay } = analyzeHistoricalDaily(
    dailyHistory,
    currentValue,
    unit,
    thresholds,
    now
  );

  // 1. Short-term continuous momentum (last ~12–24 hours of 15-min data)
  let shortTermLogPerDay = 0;
  if (continuousPoints.length >= 4) {
    const endPt = continuousPoints[continuousPoints.length - 1];
    const endMs = Date.parse(endPt.time);
    // Find point ~18h prior (or earliest available)
    const targetMs = endMs - 18 * 3600 * 1000;
    let refPt = continuousPoints[0];
    let bestDiff = Math.abs(Date.parse(refPt.time) - targetMs);
    for (const pt of continuousPoints) {
      const diff = Math.abs(Date.parse(pt.time) - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        refPt = pt;
      }
    }
    const elapsedDays = Math.max(0.25, (endMs - Date.parse(refPt.time)) / 86400000);
    if (refPt.value > 0 && endPt.value > 0) {
      shortTermLogPerDay = Math.log(endPt.value / refPt.value) / elapsedDays;
    }
  }

  const maxRate = unit === "ft" ? 0.16 : 0.42;
  shortTermLogPerDay = clamp(shortTermLogPerDay, -maxRate, maxRate);

  // 2. Historical mean-reversion + empirical seasonal recession
  const seasonalMedian = seasonal?.median ?? currentValue;
  const empiricalRecessionLogPerDay = seasonal
    ? Math.log(1 + clamp(seasonal.empiricalRecessionPctPerDay / 100, -0.35, -0.01))
    : unit === "ft"
      ? -0.04
      : -0.08;
  const seasonalDriftLogPerDay = seasonal
    ? Math.log(1 + clamp(seasonal.typical7DayChangePct / 100, -0.4, 0.5)) / 7
    : 0;

  // 3. Build 72h forecast in 6-hour steps (12 steps: +6h .. +72h)
  const forecastPoints: ForecastPoint[] = [];
  let runningVal = currentValue;
  const rainCoeff = unit === "ft" ? 0.065 : 0.18;

  for (let step = 1; step <= 12; step++) {
    const hoursAhead = step * 6;
    const dtDays = 0.25; // 6 hours
    const dayIdx = Math.min(2, Math.floor((hoursAhead - 1) / 24));
    const dayPrecip = weatherDaily?.[dayIdx]?.precipInches ?? 0;

    // Momentum weight decays smoothly with horizon (e^(-h/24))
    const momentumWeight = Math.exp(-hoursAhead / 24);

    // Mean-reversion pull toward historical seasonal median
    const logGap = Math.log(Math.max(0.05, seasonalMedian) / Math.max(0.05, runningVal));
    // Above median recedes along this river's empirical recession speed; below median gently drifts
    const reversionPull =
      logGap < 0
        ? Math.max(logGap * 0.28, empiricalRecessionLogPerDay * 1.15)
        : clamp(logGap * 0.12, 0, 0.08);

    const historyRate = reversionPull + seasonalDriftLogPerDay * 0.5;

    // Forecast precipitation runoff boost
    const precipRate = clamp(dayPrecip * rainCoeff, 0, unit === "ft" ? 0.14 : 0.36);

    const blendedDailyLogRate = clamp(
      momentumWeight * shortTermLogPerDay +
        (1 - momentumWeight) * historyRate +
        precipRate,
      -maxRate,
      maxRate
    );

    runningVal = Math.max(0.05, runningVal * Math.exp(blendedDailyLogRate * dtDays));
    const expected = roundForUnit(runningVal, unit);

    // Uncertainty band widens as sqrt(days) * empirical daily volatility
    const spread = volatilityPerDay * Math.sqrt(hoursAhead / 24) * 1.15;
    const low = roundForUnit(runningVal * Math.exp(-spread), unit);
    const high = roundForUnit(runningVal * Math.exp(spread), unit);

    forecastPoints.push({
      time: new Date(anchorTimeMs + hoursAhead * 3600 * 1000).toISOString(),
      hoursAhead,
      value: expected,
      low,
      high,
      status: classifyFlow(expected, thresholds),
    });
  }

  const p24 = forecastPoints.find((p) => p.hoursAhead === 24)?.value ?? currentValue;
  const p48 = forecastPoints.find((p) => p.hoursAhead === 48)?.value ?? currentValue;
  const p72 = forecastPoints.find((p) => p.hoursAhead === 72)?.value ?? currentValue;

  const statusNow = classifyFlow(currentValue, thresholds);
  const projectedStatus48h = classifyFlow(p48, thresholds);
  const projectedStatus72h = classifyFlow(p72, thresholds);

  const pct24 = ((p24 - currentValue) / Math.max(0.05, currentValue)) * 100;
  const direction = classifyDirection(pct24);

  let confidence: ForecastConfidence = "medium";
  if (seasonal && seasonal.yearsAnalyzed >= 5 && continuousPoints.length >= 20 && volatilityPerDay < 0.2) {
    confidence = "high";
  } else if (!seasonal || volatilityPerDay > 0.28) {
    confidence = "low";
  }

  // Build rich paddler-focused insight sentence
  const parts: string[] = [];
  if (seasonal && seasonal.currentPercentile !== null) {
    const ratioStr =
      seasonal.ratioToMedian !== null ? `${seasonal.ratioToMedian.toFixed(1)}×` : "";
    parts.push(
      `Currently at the ${seasonal.currentPercentile}th percentile for this week of the year (${ratioStr} the ${seasonal.yearsAnalyzed}-yr median of ${seasonal.median.toLocaleString()} ${unit.toUpperCase()}).`
    );
  }

  const firstOptimal = forecastPoints.find((p) => p.status === "optimal");
  if (statusNow !== "optimal" && firstOptimal) {
    parts.push(
      `Projected to enter Optimal flow in ~${firstOptimal.hoursAhead}h (${firstOptimal.value.toLocaleString()} ${unit.toUpperCase()}).`
    );
  } else if (statusNow === "optimal" && projectedStatus72h === "optimal") {
    parts.push(
      `Expected to stay inside the Optimal window over the next 72 hours (~${p72.toLocaleString()} ${unit.toUpperCase()}).`
    );
  } else {
    parts.push(
      `72-hour model projects ${direction === "rising" ? "rising" : direction === "dropping" ? "receding" : "steady"} flow toward ${p72.toLocaleString()} ${unit.toUpperCase()} (${statusDisplay(projectedStatus72h)}).`
    );
  }

  const totalRain72h = (weatherDaily ?? []).reduce((sum, d) => sum + (d.precipInches ?? 0), 0);
  if (totalRain72h >= 0.4) {
    parts.push(`Includes ${totalRain72h.toFixed(2)}" of forecast precipitation over 72h.`);
  }

  return {
    direction,
    confidence,
    projected24h: p24,
    projected48h: p48,
    projected72h: p72,
    projectedStatus48h,
    projectedStatus72h,
    insight: parts.join(" "),
    methodology: seasonal
      ? `Blends 48h continuous USGS slope, ${seasonal.yearsAnalyzed}-year historical seasonal recession (${seasonal.empiricalRecessionPctPerDay}%/day typical drop), and 72h Open-Meteo precipitation.`
      : "Blends 48h continuous USGS flow momentum with 72h Open-Meteo precipitation forecast.",
    forecastPoints,
    seasonal,
    monthlyProfile,
  };
}
