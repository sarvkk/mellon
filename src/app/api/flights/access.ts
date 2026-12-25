import { NextResponse } from "next/server";
import { getFlightRecord, type FlightSessionRecord } from "@/lib/flight-sim";
import { isAllowedProjectPath } from "@/lib/project-registry";
import type { ParseResult } from "@/lib/wire-server";

export function flightProjectError(projectPath: string, message = "Project path is not registered in Mellon.") {
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: message }, { status: 403 });
  }
}

export function lookupFlight(id: string): ParseResult<FlightSessionRecord> {
  const session = getFlightRecord(id);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Flight session not found." }, { status: 404 }),
    };
  }
  const response = flightProjectError(session.projectPath, "Flight project is no longer registered.");
  return response ? { ok: false, response } : { ok: true, data: session };
}
