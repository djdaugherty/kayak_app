import { NextRequest, NextResponse } from "next/server";
import { geocodeQuery } from "@/lib/services";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();

  if (!q) {
    return NextResponse.json(
      { error: "Please provide a city, state, or US ZIP code." },
      { status: 400 }
    );
  }

  const location = await geocodeQuery(q);
  if (!location) {
    return NextResponse.json(
      { error: `Could not find location "${q}". Try a US city/state (e.g. "Bend, OR") or 5-digit ZIP.` },
      { status: 404 }
    );
  }

  return NextResponse.json(location);
}
