export const MEMORY_SWIMMER_UPLOAD_WINDOW_DAYS = 5;

/**
 * Returns the current date in Sri Lanka (Asia/Colombo timezone) as YYYY-MM-DD.
 */
export function getTodayColomboDate(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().split("T")[0];
  }
}

/**
 * Returns minutes from midnight (0..1439) in Asia/Colombo timezone.
 */
export function getCurrentColomboMinutes(now: Date = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Colombo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const hRaw = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const mRaw = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    const h = hRaw === 24 ? 0 : hRaw;
    return h * 60 + mRaw;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

export function parseTimeToMinutesSimple(timeStr?: string | null): number {
  if (!timeStr) return 0;
  const clean = timeStr.trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 0;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

/**
 * Computes exact whole calendar days from `fromDateStr` (YYYY-MM-DD) to `toDateStr` (YYYY-MM-DD).
 * Positive when `toDateStr` is after `fromDateStr` (i.e. `fromDateStr` is in the past).
 */
export function getDaysBetweenDates(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split("-").map(Number);
  const [ty, tm, td] = toDateStr.split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

/**
 * Shifts a YYYY-MM-DD date string by `deltaDays` and returns YYYY-MM-DD.
 */
export function shiftDateByDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const nd = String(dt.getUTCDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export interface MemoryDateLockStatus {
  memoryDate: string;
  todayDate: string;
  daysElapsed: number;
  daysRemaining: number;
  isExpired5Days: boolean;
  isSupersededByNewerSession: boolean;
  supersededBySessionDate: string | null;
  isFutureDate: boolean;
  /** True when regular swimmers are locked out from uploading/editing/deleting on this date */
  isLockedForSwimmer: boolean;
  /** True when the active actor (Admin or Swimmer) is permitted to upload to this date */
  canUpload: boolean;
  lockCode: "open" | "expired_5d" | "superseded_session" | "future_date";
  badgeLabel: string;
  reason: string | null;
}

/**
 * Evaluates whether a Squad Memory date is open or locked for uploads.
 *
 * Rules:
 * 1. After 5 days from `memoryDate` (`daysElapsed > 5`), uploads are strictly LOCKED for swimmers,
 *    while Coach/Admin can still upload or edit at any time.
 * 2. When a newer swim session (on a date after `memoryDate` up to `todayDate`) has already started
 *    or completed, previous dates are ALSO locked for swimmers so new uploads go to the new session day.
 * 3. Future dates after `todayDate` are locked for swimmers.
 */
export function getMemoryDateLockStatus(params: {
  memoryDate: string;
  isAdmin?: boolean;
  sessions?: Array<{
    date: string;
    start_time?: string | null;
    status?: string | null;
  }>;
  referenceDateStr?: string;
  now?: Date;
}): MemoryDateLockStatus {
  const now = params.now || new Date();
  const todayDate = params.referenceDateStr || getTodayColomboDate(now);
  const isAdmin = Boolean(params.isAdmin);
  const daysElapsed = getDaysBetweenDates(params.memoryDate, todayDate);
  const daysRemaining = Math.max(
    0,
    MEMORY_SWIMMER_UPLOAD_WINDOW_DAYS - Math.max(0, daysElapsed)
  );

  const isFutureDate = daysElapsed < 0;
  const isExpired5Days = daysElapsed > MEMORY_SWIMMER_UPLOAD_WINDOW_DAYS;

  // Check if a newer session has already started on a date after memoryDate (up to todayDate)
  let isSupersededByNewerSession = false;
  let supersededBySessionDate: string | null = null;

  if (daysElapsed > 0 && Array.isArray(params.sessions) && params.sessions.length > 0) {
    const currentMinutes = getCurrentColomboMinutes(now);
    const newerStartedSessions = params.sessions
      .filter((s) => {
        if (!s?.date || s.status === "cancelled") return false;
        if (s.date <= params.memoryDate || s.date > todayDate) return false;
        if (s.date < todayDate) return true;
        if (s.status === "completed") return true;
        // s.date === todayDate: check if session start_time has been reached
        const startMins = parseTimeToMinutesSimple(s.start_time || "00:00");
        return currentMinutes >= startMins;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    if (newerStartedSessions.length > 0) {
      isSupersededByNewerSession = true;
      supersededBySessionDate = newerStartedSessions[0].date;
    }
  }

  const isLockedForSwimmer =
    isFutureDate || isExpired5Days || isSupersededByNewerSession;
  const canUpload = isAdmin ? true : !isLockedForSwimmer;

  let lockCode: MemoryDateLockStatus["lockCode"] = "open";
  let badgeLabel =
    daysElapsed === 0
      ? "Open · Today"
      : `Open · ${daysRemaining}d left`;
  let reason: string | null = null;

  if (isFutureDate) {
    lockCode = "future_date";
    badgeLabel = "Locked · Future Date";
    reason = "Swimmers cannot upload memories for future dates yet.";
  } else if (isExpired5Days) {
    lockCode = "expired_5d";
    badgeLabel = "Locked · 5-Day Window Closed";
    reason = `Uploads for ${params.memoryDate} closed after ${MEMORY_SWIMMER_UPLOAD_WINDOW_DAYS} days (${daysElapsed} days ago). Only the Squad Coach (Admin) can upload to archived dates.`;
  } else if (isSupersededByNewerSession) {
    lockCode = "superseded_session";
    badgeLabel = "Locked · New Session Started";
    reason = `A newer swim session (${supersededBySessionDate}) has already started, so previous session uploads (${params.memoryDate}) are locked. Upload to today's new memory day instead, or ask the Squad Coach.`;
  }

  return {
    memoryDate: params.memoryDate,
    todayDate,
    daysElapsed,
    daysRemaining,
    isExpired5Days,
    isSupersededByNewerSession,
    supersededBySessionDate,
    isFutureDate,
    isLockedForSwimmer,
    canUpload,
    lockCode,
    badgeLabel,
    reason,
  };
}
