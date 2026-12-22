export const dynamic = "force-dynamic";

import { type NextRequest, NextResponse } from "next/server";
import { getEventsForDay } from "@/lib/db";
import { buildDayTimeline, utcDayStart } from "@/lib/timeline";

/**
 * Crew timeline for the current GMT day: a representative ISS routine with the
 * day's real scheduled events overlaid. Computed on demand so it reflects the
 * latest events and the current time without a separate poller.
 *
 * `?timestamp=<ISO 8601>` gives the GMT day that moment falls in, for replay.
 */
export async function GET(request: NextRequest) {
  const timestampStr = request.nextUrl.searchParams.get("timestamp");
  let at = Date.now();
  if (timestampStr !== null) {
    at = Date.parse(timestampStr);
    if (isNaN(at)) {
      return NextResponse.json(
        { error: "Invalid timestamp: must be a valid ISO 8601 date string" },
        { status: 400 }
      );
    }
  }
  const dayStart = utcDayStart(at);
  const dayEnd = dayStart + 24 * 60 * 60 * 1000;

  let events: Awaited<ReturnType<typeof getEventsForDay>> = [];
  try {
    events = await getEventsForDay(dayStart, dayEnd);
  } catch (err) {
    console.error("[timeline] event query failed, using routine only:", err);
  }

  const activities = buildDayTimeline(dayStart, events);
  return NextResponse.json({ dayStart, activities });
}
