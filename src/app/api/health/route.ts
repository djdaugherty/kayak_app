import { NextResponse } from "next/server";
import { APP_NAME, APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    app: APP_NAME,
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
  });
}
