export const dynamic = "force-dynamic";

import { type NextRequest, NextResponse } from "next/server";
import { isAdminAuthorized } from "@/lib/admin-auth";
import {
  getDockingOverrides,
  setDockingOverride,
  deleteDockingOverride,
} from "@/lib/db";
import { getDockingFeed, applyDockingOverrides } from "@/lib/telemetry/background";
import { canonicalPort, OVERRIDE_PORTS } from "@/lib/docking-ports";

const unauthorized = () =>
  NextResponse.json({ error: "Unauthorized" }, { status: 401 });

/**
 * GET: the raw feed (what Corquaid reports), its age, every stored override,
 * and the ports an override may name.
 */
export async function GET(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();
  try {
    const feed = getDockingFeed();
    const overrides = await getDockingOverrides();
    return NextResponse.json({
      feed: feed?.vehicles.map((v) => ({ name: v.name, port: v.port })) ?? null,
      feedUpdatedAt: feed?.feedUpdatedAt ?? null,
      overrides,
      ports: OVERRIDE_PORTS,
    });
  } catch (err) {
    console.error("[admin/docking] list error:", err);
    return NextResponse.json({ error: "Failed to load overrides" }, { status: 500 });
  }
}

/**
 * POST { vehicle, port, note? }: correct a vehicle's port. The vehicle must be
 * in the current feed; the feed's current port is stored with the override so
 * the override stops applying once the feed changes.
 */
export async function POST(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();

  let body: { vehicle?: unknown; port?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const vehicleName = typeof body.vehicle === "string" ? body.vehicle.trim() : "";
  const port = typeof body.port === "string" ? canonicalPort(body.port) : null;
  const note =
    typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 255) : null;

  if (!vehicleName || !port) {
    return NextResponse.json(
      { error: `Required: vehicle, and port (one of: ${OVERRIDE_PORTS.join(", ")})` },
      { status: 400 }
    );
  }

  const feed = getDockingFeed();
  if (!feed) {
    return NextResponse.json(
      { error: "Docking feed not loaded yet; try again shortly" },
      { status: 503 }
    );
  }

  const vehicle = feed.vehicles.find(
    (v) => v.name.toLowerCase() === vehicleName.toLowerCase()
  );
  if (!vehicle) {
    return NextResponse.json(
      {
        error: `"${vehicleName}" is not in the docking feed. Vehicles: ${feed.vehicles
          .map((v) => v.name)
          .join(", ")}`,
      },
      { status: 404 }
    );
  }

  try {
    if (vehicle.port.toLowerCase() === port.toLowerCase()) {
      // Feed already agrees; drop any override instead of storing a no-op.
      await deleteDockingOverride(vehicle.name);
      await applyDockingOverrides();
      return NextResponse.json({ ok: true, vehicle: vehicle.name, port, override: false });
    }

    await setDockingOverride(vehicle.name, port, vehicle.port, note);
    await applyDockingOverrides();
    return NextResponse.json({
      ok: true,
      vehicle: vehicle.name,
      port,
      feedPort: vehicle.port,
      override: true,
    });
  } catch (err) {
    console.error("[admin/docking] save error:", err);
    return NextResponse.json({ error: "Failed to save override" }, { status: 500 });
  }
}

/** DELETE ?vehicle=NAME: remove an override, reverting to the feed's port. */
export async function DELETE(request: NextRequest) {
  if (!isAdminAuthorized(request)) return unauthorized();

  const vehicleName = request.nextUrl.searchParams.get("vehicle")?.trim();
  if (!vehicleName) {
    return NextResponse.json({ error: "Missing ?vehicle=" }, { status: 400 });
  }

  try {
    const removed = await deleteDockingOverride(vehicleName);
    await applyDockingOverrides();
    return NextResponse.json({ ok: true, removed });
  } catch (err) {
    console.error("[admin/docking] delete error:", err);
    return NextResponse.json({ error: "Failed to remove override" }, { status: 500 });
  }
}
