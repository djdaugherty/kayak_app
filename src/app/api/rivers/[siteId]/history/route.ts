import { NextRequest, NextResponse } from "next/server";
import { fetchUsgsHistory } from "@/lib/services";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ siteId: string }> }
) {
  const { siteId } = await context.params;
  const { searchParams } = new URL(request.url);
  const param = searchParams.get("param") === "00065" ? "00065" : "00060";

  if (!/^\d{7,15}$/.test(siteId)) {
    return NextResponse.json({ error: "Invalid USGS site ID" }, { status: 400 });
  }

  const points = await fetchUsgsHistory(siteId, param);
  return NextResponse.json({
    siteId,
    param,
    unit: param === "00065" ? "ft" : "cfs",
    points,
  });
}
