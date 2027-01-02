export const dynamic = "force-dynamic";

import { type NextRequest, NextResponse } from "next/server";
import { getCurrentTle, pollTle } from "@/lib/pollers/tle-poller";
import { MAX_PASS_WINDOW_MS, computePassDetail } from "@/lib/pollers/pass-detail";

/**
 * One pass in full: its path across the sky and whether it can be seen.
 * The pass is named by the place and the rise and set times from /api/passes.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const lat = parseFloat(searchParams.get("lat") ?? "");
  const lon = parseFloat(searchParams.get("lon") ?? "");
  const rise = Number(searchParams.get("rise") ?? NaN);
  const set = Number(searchParams.get("set") ?? NaN);
  const minElevStr = searchParams.get("minElev");

  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return NextResponse.json(
      { error: "lat must be -90 to 90 and lon must be -180 to 180" },
      { status: 400 }
    );
  }

  if (!Number.isFinite(rise) || !Number.isFinite(set) || set < rise || set - rise > MAX_PASS_WINDOW_MS) {
    return NextResponse.json(
      { error: "rise and set must be Unix ms times, set after rise and within 30 minutes of it" },
      { status: 400 }
    );
  }

  // Same range and default as /api/passes, so the two agree on what is listed.
  let minElev = 10;
  if (minElevStr !== null && minElevStr !== "") {
    const parsed = parseFloat(minElevStr);
    if (!Number.isNaN(parsed)) minElev = Math.max(0, Math.min(45, parsed));
  }

  // Lazily fetch the TLE if the background pollers haven't loaded it yet.
  let tle = getCurrentTle();
  if (!tle) tle = await pollTle();
  if (!tle) {
    return NextResponse.json({ error: "TLE data not yet available" }, { status: 503 });
  }

  try {
    const detail = computePassDetail(tle, lat, lon, rise, set, minElev);
    if (!detail) {
      return NextResponse.json({ error: "No pass in that window" }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (err) {
    console.error("[passes] computePassDetail error:", err);
    return NextResponse.json({ error: "Failed to compute pass detail" }, { status: 500 });
  }
}
