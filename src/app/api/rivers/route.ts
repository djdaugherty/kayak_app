import { NextRequest, NextResponse } from "next/server";
import { CURATED_RIVERS, DEFAULT_LOCATION } from "@/lib/rivers";
import { enrichRivers } from "@/lib/services";
import type { RiverDefinition, RiversApiResponse } from "@/lib/types";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

function isValidCustomRiver(item: unknown): item is RiverDefinition {
  if (!item || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.name === "string" &&
    typeof r.usgsSiteId === "string" &&
    /^\d{7,15}$/.test(r.usgsSiteId) &&
    typeof r.lat === "number" &&
    typeof r.lon === "number" &&
    r.lat >= -90 &&
    r.lat <= 90 &&
    r.lon >= -180 &&
    r.lon <= 180
  );
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));
  const origin =
    !Number.isNaN(lat) && !Number.isNaN(lon) && searchParams.has("lat") && searchParams.has("lon")
      ? { lat, lon }
      : { lat: DEFAULT_LOCATION.lat, lon: DEFAULT_LOCATION.lon };

  const rivers = await enrichRivers(CURATED_RIVERS, origin);
  const payload: RiversApiResponse = {
    version: APP_VERSION,
    fetchedAt: new Date().toISOString(),
    origin,
    rivers,
  };
  return NextResponse.json(payload);
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      origin?: { lat?: number; lon?: number };
      customRivers?: unknown[];
    };

    const lat = Number(body.origin?.lat);
    const lon = Number(body.origin?.lon);
    const origin =
      !Number.isNaN(lat) &&
      !Number.isNaN(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
        ? { lat, lon }
        : { lat: DEFAULT_LOCATION.lat, lon: DEFAULT_LOCATION.lon };

    const validCustom = Array.isArray(body.customRivers)
      ? body.customRivers.filter(isValidCustomRiver).slice(0, 20)
      : [];

    const existingIds = new Set(CURATED_RIVERS.map((r) => r.id));
    const merged: RiverDefinition[] = [
      ...CURATED_RIVERS,
      ...validCustom.filter((r) => !existingIds.has(r.id)).map((r) => ({ ...r, isCustom: true })),
    ];

    const rivers = await enrichRivers(merged, origin);
    const payload: RiversApiResponse = {
      version: APP_VERSION,
      fetchedAt: new Date().toISOString(),
      origin,
      rivers,
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("POST /api/rivers failed:", err);
    return NextResponse.json(
      { error: "Failed to load live river conditions" },
      { status: 500 }
    );
  }
}
