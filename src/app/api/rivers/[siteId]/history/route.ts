import { NextRequest, NextResponse } from "next/server";
import { computeDetailedForecast } from "@/lib/forecast";
import { CURATED_RIVERS } from "@/lib/rivers";
import {
  fetchMultiYearDailyHistory,
  fetchSingleWeather,
  fetchUsgsHistory,
} from "@/lib/services";
import type { FlowThresholds, RiverHistoryResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ siteId: string }> }
) {
  const { siteId } = await context.params;
  const { searchParams } = new URL(request.url);
  const param = searchParams.get("param") === "00065" ? "00065" : "00060";
  const unit = param === "00065" ? "ft" : "cfs";

  if (!/^\d{7,15}$/.test(siteId)) {
    return NextResponse.json({ error: "Invalid USGS site ID" }, { status: 400 });
  }

  const matchedRiver = CURATED_RIVERS.find((r) => r.usgsSiteId === siteId);

  const qLat = Number(searchParams.get("lat"));
  const qLon = Number(searchParams.get("lon"));
  const lat =
    !Number.isNaN(qLat) && searchParams.has("lat")
      ? qLat
      : matchedRiver?.lat ?? null;
  const lon =
    !Number.isNaN(qLon) && searchParams.has("lon")
      ? qLon
      : matchedRiver?.lon ?? null;

  const qMin = Number(searchParams.get("min"));
  const qOptLow = Number(searchParams.get("optLow"));
  const qOptHigh = Number(searchParams.get("optHigh"));
  const qHigh = Number(searchParams.get("high"));

  const thresholds: FlowThresholds =
    !Number.isNaN(qMin) &&
    !Number.isNaN(qOptLow) &&
    !Number.isNaN(qOptHigh) &&
    !Number.isNaN(qHigh) &&
    searchParams.has("min")
      ? {
          minRunnable: qMin,
          optimalLow: qOptLow,
          optimalHigh: qOptHigh,
          highWater: qHigh,
        }
      : matchedRiver?.thresholds ?? {
          minRunnable: unit === "ft" ? 2.5 : 300,
          optimalLow: unit === "ft" ? 3.5 : 600,
          optimalHigh: unit === "ft" ? 5.5 : 2000,
          highWater: unit === "ft" ? 7.0 : 4000,
        };

  const [points, dailyHistory, weather] = await Promise.all([
    fetchUsgsHistory(siteId, param),
    fetchMultiYearDailyHistory(siteId, param),
    lat !== null && lon !== null ? fetchSingleWeather(lat, lon) : Promise.resolve(null),
  ]);

  const forecast = computeDetailedForecast({
    continuousPoints: points,
    dailyHistory,
    unit,
    thresholds,
    weatherDaily: weather?.daily,
  });

  const payload: RiverHistoryResponse = {
    siteId,
    param,
    unit,
    points,
    forecast,
  };

  return NextResponse.json(payload);
}
