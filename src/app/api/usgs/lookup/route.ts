import { NextRequest, NextResponse } from "next/server";
import { lookupUsgsStation } from "@/lib/services";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const siteId = (searchParams.get("siteId") ?? "").trim();

  if (!/^\d{7,15}$/.test(siteId)) {
    return NextResponse.json(
      { error: "Enter a valid 8-digit USGS gauge ID (e.g., 12144500)." },
      { status: 400 }
    );
  }

  const station = await lookupUsgsStation(siteId);
  if (!station) {
    return NextResponse.json(
      { error: `No active USGS monitoring station found for ID ${siteId}.` },
      { status: 404 }
    );
  }

  return NextResponse.json(station);
}
