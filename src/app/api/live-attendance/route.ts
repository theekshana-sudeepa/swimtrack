import { NextRequest, NextResponse } from "next/server";
import { DataStore } from "@/lib/data-store";
import { getAdminSession } from "@/lib/auth";
import { resolveMemoryActor } from "@/lib/memories-service";
import { getSessionVenueCoordinates, DEFAULT_VENUE } from "@/lib/geo-fence";
import { getTodayColomboDate } from "@/lib/memory-lock";

export const dynamic = "force-dynamic";

/**
 * GET /api/live-attendance?sessionId=...
 * Real-time polling endpoint for the Control Room Live Poolside Radar & Arrival Map Panel.
 * Syncs fresh attendance, GPS check-in metadata, and pre-swim roll-calls from Supabase
 * without requiring a browser refresh.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminSession();
  const actor = admin ? { role: "admin" as const } : await resolveMemoryActor();
  if (!actor) {
    return NextResponse.json(
      { success: false, error: "Unauthorized. Please sign in to view live radar." },
      { status: 401 }
    );
  }

  // Pull fresh state from Supabase with a 2-second cache window so live check-ins appear immediately
  await DataStore.syncFromSupabase({ maxAgeMs: 2_000 });

  const requestedSessionId = request.nextUrl.searchParams.get("sessionId")?.trim() || null;
  const allSessions = DataStore.getSessions({ status: "all" }).filter(
    (s) => s.status !== "cancelled"
  );
  const todayDate = getTodayColomboDate();

  let targetSession = requestedSessionId
    ? DataStore.getSessionById(requestedSessionId)
    : null;

  if (!targetSession) {
    // Prefer today's session first (whether scheduled or completed today)
    targetSession =
      allSessions.find((s) => s.date === todayDate) ||
      DataStore.getNextUpcomingSession() ||
      allSessions[0] ||
      null;
  }

  const savedVenues = DataStore.getSavedVenues();
  const venue = targetSession
    ? getSessionVenueCoordinates(targetSession, savedVenues)
    : DEFAULT_VENUE;

  const attendance = targetSession
    ? DataStore.getSessionAttendance(targetSession.id)
    : [];
  const rollCalls = targetSession
    ? DataStore.getRollCallsForSession(targetSession.id)
    : [];

  const presentCount = attendance.filter((a) => a.status === "present").length;
  const lateCount = attendance.filter((a) => a.status === "late").length;
  const absentCount = attendance.filter((a) => a.status === "absent").length;
  const excusedCount = attendance.filter((a) => a.status === "excused").length;
  const notMarkedCount = attendance.filter((a) => a.status === "not_marked").length;
  const totalCount = attendance.length;
  const arrivedCount = presentCount + lateCount;
  const eligible = presentCount + lateCount + absentCount;
  const attendanceRate =
    eligible > 0 ? Math.round((arrivedCount / eligible) * 1000) / 10 : 0;

  const colomboTimeStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Colombo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(new Date());

  return NextResponse.json(
    {
      success: true,
      session: targetSession,
      allSessions: allSessions.slice(0, 20),
      venue,
      attendance,
      rollCalls,
      summary: {
        present: presentCount,
        late: lateCount,
        absent: absentCount,
        excused: excusedCount,
        notMarked: notMarkedCount,
        total: totalCount,
        arrivedCount,
        attendanceRate,
      },
      serverTimeIso: new Date().toISOString(),
      colomboTimeStr,
    },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    }
  );
}
