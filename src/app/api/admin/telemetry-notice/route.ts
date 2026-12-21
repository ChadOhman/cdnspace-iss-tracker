export const dynamic = "force-dynamic";

import { type NextRequest, NextResponse } from "next/server";
import { isAdminAuthorized } from "@/lib/admin-auth";
import { getTelemetryStatus, setTelemetryNote } from "@/lib/telemetry/background";

const unauthorized = () =>
  NextResponse.json({ error: "Unauthorized" }, { status: 401 });

/** GET: current telemetry feed status, including any operator note. */
export async function GET(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();
  return NextResponse.json(getTelemetryStatus());
}

/**
 * POST { note }: add an operator note to the "awaiting telemetry" bar.
 * Only accepted while telemetry is actually missing; the note clears itself
 * when the feed recovers.
 */
export async function POST(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();

  let body: { note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 280) : "";
  if (!note) {
    return NextResponse.json({ error: "Required: note (non-empty string)" }, { status: 400 });
  }

  try {
    const ok = await setTelemetryNote(note);
    if (!ok) {
      return NextResponse.json(
        { error: "Telemetry is currently flowing; a note only applies during an outage." },
        { status: 409 }
      );
    }
    return NextResponse.json({ ok: true, status: getTelemetryStatus() });
  } catch (err) {
    console.error("[admin/telemetry-notice] save error:", err);
    return NextResponse.json({ error: "Failed to save note" }, { status: 500 });
  }
}

/** DELETE: remove the operator note (the automatic bar itself stays). */
export async function DELETE(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();
  try {
    await setTelemetryNote(null);
    return NextResponse.json({ ok: true, status: getTelemetryStatus() });
  } catch (err) {
    console.error("[admin/telemetry-notice] delete error:", err);
    return NextResponse.json({ error: "Failed to clear note" }, { status: 500 });
  }
}
