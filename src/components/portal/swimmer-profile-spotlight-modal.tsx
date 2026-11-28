"use client";

import * as React from "react";
import {
  X,
  Flame,
  Trophy,
  Award,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  Waves,
  Sparkles,
  Swords,
  Maximize2,
  CheckCircle2,
  Radio,
  Users,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type {
  Swimmer,
  SwimSession,
  AttendanceRecord,
  SwimLog,
  SquadMemory,
  AttendanceStatus,
} from "@/types/database";
import {
  buildPointsLedger,
  SQUAD_POINTS_RULES,
  type RankedSwimmerEntry,
  type PointsLedgerInput,
} from "@/lib/squad-ranks";
import { computeSwimmerPRs } from "@/lib/squad-wrapped";
import {
  SwimmerAvatar,
  getAvatarTheme,
} from "@/components/swimmers/swimmer-avatar";
import { cn } from "@/lib/utils";

export interface SwimmerProfileSpotlightModalProps {
  selectedSwimmerId: string | null;
  onClose: () => void;
  onSelectSwimmer: (swimmerId: string) => void;
  rankedFriends: RankedSwimmerEntry<Swimmer>[];
  currentSwimmerId: string;
  myLiveAvatarUrl?: string | null;
  myLiveAvatarColor?: string | null;
  onEditMyAvatar?: () => void;
  sessions: SwimSession[];
  allAttendance: AttendanceRecord[];
  swimLogs: SwimLog[];
  memoriesByDate?: Map<string, SquadMemory>;
  onJumpToMemoryDate?: (date: string) => void;
}

/**
 * Reconstructs a swimmer's full session attendance history on the client
 * (matching `DataStore.getSwimmerAttendanceHistory`) so `buildPointsLedger`
 * produces an accurate session-by-session timeline for any squad member.
 */
export function buildClientSwimmerHistory(
  swimmerId: string,
  sessions: SwimSession[],
  allAttendance: AttendanceRecord[]
): PointsLedgerInput[] {
  const sessionMap = new Map<string, SwimSession>();
  for (const s of sessions) {
    sessionMap.set(s.id, s);
  }

  const completedSessions = sessions.filter(
    (s) => s.status === "completed" || s.is_finalized
  );
  const existingRecords = allAttendance.filter((a) => a.swimmer_id === swimmerId);
  const recordMap = new Map<string, AttendanceRecord>();
  for (const r of existingRecords) {
    recordMap.set(r.session_id, r);
  }

  const result: PointsLedgerInput[] = [];

  for (const r of existingRecords) {
    const sess = sessionMap.get(r.session_id) || null;
    let status: AttendanceStatus = r.status;
    if (
      sess &&
      (sess.status === "completed" || sess.is_finalized) &&
      status === "not_marked"
    ) {
      status = "absent";
    }
    result.push({
      id: r.id,
      status,
      notes: r.notes,
      checkin_method: r.checkin_method,
      marked_at: r.marked_at,
      session: sess
        ? {
            id: sess.id,
            title: sess.title,
            date: sess.date,
            start_time: sess.start_time,
            location: sess.location,
            status: sess.status,
            is_finalized: sess.is_finalized,
          }
        : null,
    });
  }

  for (const compSess of completedSessions) {
    if (!recordMap.has(compSess.id)) {
      result.push({
        id: `att-absent-${compSess.id}-${swimmerId}`,
        status: "absent",
        notes: "Did not attend",
        marked_at: compSess.date,
        session: {
          id: compSess.id,
          title: compSess.title,
          date: compSess.date,
          start_time: compSess.start_time,
          location: compSess.location,
          status: compSess.status,
          is_finalized: compSess.is_finalized,
        },
      });
    }
  }

  return result.sort((a, b) =>
    (b.session?.date || "").localeCompare(a.session?.date || "")
  );
}

export function SwimmerProfileSpotlightModal({
  selectedSwimmerId,
  onClose,
  onSelectSwimmer,
  rankedFriends,
  currentSwimmerId,
  myLiveAvatarUrl,
  myLiveAvatarColor,
  onEditMyAvatar,
  sessions,
  allAttendance,
  swimLogs,
  memoriesByDate,
  onJumpToMemoryDate,
}: SwimmerProfileSpotlightModalProps) {
  const [showPhotoLightbox, setShowPhotoLightbox] = React.useState(false);
  const [showAllSessions, setShowAllSessions] = React.useState(false);

  const currentIndex = React.useMemo(
    () =>
      selectedSwimmerId
        ? rankedFriends.findIndex((r) => r.swimmer.id === selectedSwimmerId)
        : -1,
    [rankedFriends, selectedSwimmerId]
  );

  const entry = currentIndex >= 0 ? rankedFriends[currentIndex] : null;
  const myEntry = React.useMemo(
    () => rankedFriends.find((r) => r.swimmer.id === currentSwimmerId) || null,
    [rankedFriends, currentSwimmerId]
  );

  // Reset sub-states when switching swimmer
  React.useEffect(() => {
    setShowPhotoLightbox(false);
    setShowAllSessions(false);
  }, [selectedSwimmerId]);

  // Keyboard navigation (Escape to close, Left/Right arrows to browse squad members)
  React.useEffect(() => {
    if (!selectedSwimmerId) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (showPhotoLightbox) {
          setShowPhotoLightbox(false);
        } else {
          onClose();
        }
      } else if (!showPhotoLightbox && e.key === "ArrowLeft" && currentIndex > 0) {
        onSelectSwimmer(rankedFriends[currentIndex - 1].swimmer.id);
      } else if (
        !showPhotoLightbox &&
        e.key === "ArrowRight" &&
        currentIndex >= 0 &&
        currentIndex < rankedFriends.length - 1
      ) {
        onSelectSwimmer(rankedFriends[currentIndex + 1].swimmer.id);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedSwimmerId,
    showPhotoLightbox,
    currentIndex,
    rankedFriends,
    onClose,
    onSelectSwimmer,
  ]);

  if (!selectedSwimmerId || !entry) return null;

  const {
    swimmer: target,
    rank: pos,
    isTied,
    points,
    squadRank,
    roastLine,
    crowns,
  } = entry;
  const isMe = target.id === currentSwimmerId;
  const effectiveAvatarUrl = isMe
    ? myLiveAvatarUrl ?? target.avatar_url ?? null
    : target.avatar_url ?? null;
  const effectiveAvatarColor = isMe
    ? myLiveAvatarColor ?? target.avatar_color ?? "ocean"
    : target.avatar_color ?? "ocean";
  const avatarTheme = getAvatarTheme(effectiveAvatarColor);

  const stats = target.attendance_stats;
  const recentForm = stats?.recentForm || [];
  const latePenalty = Math.max(
    0,
    (stats?.late || 0) * SQUAD_POINTS_RULES.lateBase - points.latePts
  );

  const shortNameOf = (s: Swimmer) =>
    s.nickname?.trim() || s.full_name.split(" ")[0];
  const targetShortName = shortNameOf(target);
  const prevEntry = currentIndex > 0 ? rankedFriends[currentIndex - 1] : null;
  const nextEntry =
    currentIndex < rankedFriends.length - 1
      ? rankedFriends[currentIndex + 1]
      : null;

  // Build this swimmer's session-by-session ledger & swim PRs
  const targetHistory = buildClientSwimmerHistory(
    target.id,
    sessions,
    allAttendance
  );
  const targetLedger = buildPointsLedger(targetHistory);
  const targetPRs = computeSwimmerPRs(swimLogs, target.id);
  const targetRecentLogs = swimLogs
    .filter((l) => l.swimmer_id === target.id)
    .slice(0, 3);

  // Compute shared practices where both current user and target swimmer attended on deck
  const sharedDeckData = (() => {
    if (isMe) return { count: 0, latestDate: null as string | null };
    const myAttendedSessionIds = new Set(
      allAttendance
        .filter(
          (a) =>
            a.swimmer_id === currentSwimmerId &&
            (a.status === "present" || a.status === "late")
        )
        .map((a) => a.session_id)
    );
    const sharedSessions: SwimSession[] = [];
    for (const a of allAttendance) {
      if (
        a.swimmer_id === target.id &&
        (a.status === "present" || a.status === "late") &&
        myAttendedSessionIds.has(a.session_id)
      ) {
        const s = sessions.find((sess) => sess.id === a.session_id);
        if (s && s.status !== "cancelled") sharedSessions.push(s);
      }
    }
    sharedSessions.sort((a, b) => b.date.localeCompare(a.date));
    return {
      count: sharedSessions.length,
      latestDate: sharedSessions[0]?.date || null,
    };
  })();

  // Head-to-head rivalry math against current user
  const myPointsVal = myEntry?.points.points ?? 0;
  const targetPointsVal = points.points;
  const pointsDiff = targetPointsVal - myPointsVal;
  const h2hTotalPts = Math.max(1, targetPointsVal + myPointsVal);
  const targetSharePct =
    targetPointsVal === 0 && myPointsVal === 0
      ? 50
      : Math.min(92, Math.max(8, Math.round((targetPointsVal / h2hTotalPts) * 100)));

  // Compute unlocked Squad Achievements / Milestones for this swimmer
  const attendedCount = points.attendedCount;
  const achievements = [
    {
      id: "first_splash",
      emoji: "🏊",
      title: "First Splash",
      desc: "Completed debut squad session",
      unlocked: attendedCount >= 1,
    },
    {
      id: "five_club",
      emoji: "⭐",
      title: "5-Swim Regular",
      desc: "5+ squad practices attended",
      unlocked: attendedCount >= 5,
    },
    {
      id: "zero_polla",
      emoji: "🛡️",
      title: "Zero-Polla Shield",
      desc: "3+ swims with 0 unexcused misses",
      unlocked: attendedCount >= 3 && (stats?.absent || 0) === 0,
    },
    {
      id: "stopwatch",
      emoji: "⚡",
      title: "Punctuality Pro",
      desc: "3+ on-time swims with 0 lates",
      unlocked: (stats?.present || 0) >= 3 && (stats?.late || 0) === 0,
    },
    {
      id: "on_fire",
      emoji: "🔥",
      title: "On-Fire Streak",
      desc: "3+ consecutive practice streak",
      unlocked: Math.max(stats?.currentStreak || 0, stats?.longestStreak || 0) >= 3,
    },
    {
      id: "gps_verified",
      emoji: "📡",
      title: "GPS Poolside Pioneer",
      desc: "Verified on deck via Geofence Radar",
      unlocked: (stats?.gpsCheckins || 0) >= 1,
    },
  ];
  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  const visibleLedgerEntries = showAllSessions
    ? targetLedger.entries
    : targetLedger.entries.slice(0, 5);

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={`${target.full_name} Squad Profile`}
      >
        <motion.div
          key={target.id}
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border border-border bg-card shadow-2xl relative my-auto"
        >
          {/* Sticky Top Navigation Bar (Flip between Squad Rankings & Close) */}
          <div className="sticky top-0 z-20 bg-card/90 backdrop-blur-md border-b border-border/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {prevEntry ? (
                <button
                  type="button"
                  onClick={() => onSelectSwimmer(prevEntry.swimmer.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-[11px] font-bold text-muted-foreground hover:text-foreground transition-colors"
                  title={`Previous: ${prevEntry.swimmer.full_name}`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="max-w-[90px] sm:max-w-[130px] truncate">
                    #{prevEntry.rank} {shortNameOf(prevEntry.swimmer)}
                  </span>
                </button>
              ) : (
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-aqua px-2 py-1">
                  Squad Spotlight
                </span>
              )}

              {nextEntry && (
                <button
                  type="button"
                  onClick={() => onSelectSwimmer(nextEntry.swimmer.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-[11px] font-bold text-muted-foreground hover:text-foreground transition-colors"
                  title={`Next: ${nextEntry.swimmer.full_name}`}
                >
                  <span className="max-w-[90px] sm:max-w-[130px] truncate">
                    #{nextEntry.rank} {shortNameOf(nextEntry.swimmer)}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close swimmer profile"
              className="p-1.5 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Hero Profile Banner: Large Profile Photo + Rank + Crowns */}
            <div className="p-5 sm:p-6 rounded-3xl border border-border bg-gradient-to-br from-secondary/50 via-card to-ocean-950/60 relative overflow-hidden">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                {/* Large High-Res Profile Picture with Tap-to-Zoom Lightbox */}
                <div className="relative group shrink-0">
                  <div
                    onClick={() => {
                      if (effectiveAvatarUrl) {
                        setShowPhotoLightbox(true);
                      } else if (isMe && onEditMyAvatar) {
                        onClose();
                        onEditMyAvatar();
                      }
                    }}
                    className={cn(
                      "relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl overflow-hidden border-2 shadow-2xl flex items-center justify-center select-none transition-transform",
                      avatarTheme.bg,
                      avatarTheme.border,
                      avatarTheme.text,
                      (effectiveAvatarUrl || (isMe && onEditMyAvatar)) &&
                        "cursor-pointer group-hover:scale-[1.02] group-hover:border-aqua"
                    )}
                    title={
                      effectiveAvatarUrl
                        ? `Tap to view ${target.full_name}'s full photo`
                        : isMe
                        ? "Tap to add your profile photo"
                        : `${target.full_name}`
                    }
                  >
                    {effectiveAvatarUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={effectiveAvatarUrl}
                          alt={target.full_name}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-white">
                          <Maximize2 className="w-5 h-5" />
                          <span className="text-[10px] font-extrabold">
                            View Full Pic
                          </span>
                        </div>
                      </>
                    ) : (
                      <SwimmerAvatar
                        name={target.full_name}
                        nickname={target.nickname}
                        avatarUrl={null}
                        avatarColor={effectiveAvatarColor}
                        size="2xl"
                        preferNicknameInitials
                        className="!w-full !h-full !border-0 !rounded-none text-3xl"
                      />
                    )}
                  </div>

                  {/* Rank Badge Pinned to Top-Left of Photo */}
                  <div
                    className={cn(
                      "absolute -top-2 -left-2 min-w-[34px] h-8 px-2 rounded-xl flex items-center justify-center font-black text-xs shadow-lg border-2 border-card",
                      pos === 1
                        ? "bg-amber-400 text-ocean-950"
                        : pos === 2
                        ? "bg-slate-200 text-ocean-950"
                        : pos === 3
                        ? "bg-amber-600 text-white"
                        : "bg-secondary text-foreground"
                    )}
                  >
                    {isTied ? `=${pos}` : `#${pos}`}
                  </div>

                  {/* Full Photo Zoom Pill / Edit My Photo Pill */}
                  {effectiveAvatarUrl ? (
                    <button
                      type="button"
                      onClick={() => setShowPhotoLightbox(true)}
                      className="mt-2 w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl bg-secondary/80 hover:bg-secondary border border-border text-[10px] font-bold text-foreground transition-colors"
                    >
                      <Maximize2 className="w-3 h-3 text-aqua" />
                      <span>Full Photo</span>
                    </button>
                  ) : isMe && onEditMyAvatar ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEditMyAvatar();
                      }}
                      className="mt-2 w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl bg-aqua/15 hover:bg-aqua/25 border border-aqua/35 text-[10px] font-bold text-aqua transition-colors"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Add Photo</span>
                    </button>
                  ) : null}
                </div>

                {/* Identity, Nickname, Crowns & Bio Details */}
                <div className="flex-1 min-w-0 text-center sm:text-left space-y-2.5">
                  <div>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-aqua/15 text-aqua border border-aqua/30">
                        Rank {isTied ? `=${pos}` : `#${pos}`} of {rankedFriends.length}
                      </span>
                      {isMe && (
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-seafoam/20 text-seafoam border border-seafoam/35">
                          Your Squad Pass
                        </span>
                      )}
                      {crowns.map((c) => (
                        <span
                          key={c}
                          className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/35"
                        >
                          {c}
                        </span>
                      ))}
                    </div>

                    <h2 className="text-xl sm:text-2xl font-black text-foreground mt-1.5 leading-tight">
                      {target.full_name}
                    </h2>
                    {target.nickname && (
                      <div className="text-xs sm:text-sm font-bold text-aqua mt-0.5">
                        &ldquo;{target.nickname}&rdquo;
                      </div>
                    )}
                  </div>

                  {/* Roast / Signature Banter Line */}
                  <p className="text-xs text-foreground/90 font-medium bg-secondary/40 border border-border/70 px-3.5 py-2 rounded-2xl inline-block">
                    {roastLine}
                  </p>

                  {/* Join Date & Form Dots */}
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-[11px] text-muted-foreground pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-aqua" />
                      <span>Member since {target.join_date}</span>
                    </span>

                    {recentForm.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary/60 border border-border">
                        <span className="text-[10px] font-bold">Recent Form:</span>
                        <span className="inline-flex items-center gap-1">
                          {recentForm.map((st, idx) => (
                            <span
                              key={idx}
                              title={st}
                              className={cn(
                                "w-2.5 h-2.5 rounded-full",
                                st === "present"
                                  ? "bg-seafoam"
                                  : st === "late"
                                  ? "bg-amber-400"
                                  : st === "excused"
                                  ? "bg-sky-400"
                                  : "bg-coral"
                              )}
                            />
                          ))}
                        </span>
                      </span>
                    )}

                    {isMe && onEditMyAvatar && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditMyAvatar();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-aqua hover:underline"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Edit My Photo</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Official Squad Persona & Polla Risk Card */}
            <div
              className={cn(
                "p-4 sm:p-5 rounded-3xl border space-y-3",
                squadRank.colorScheme.bg,
                squadRank.colorScheme.border
              )}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-card border border-border/80 flex items-center justify-center text-2xl shrink-0 shadow-sm">
                    {squadRank.emoji}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                        Official Squad Persona
                      </span>
                      <span
                        className={cn(
                          "text-[10px] font-extrabold px-2 py-0.5 rounded-full border",
                          squadRank.colorScheme.pillBg
                        )}
                      >
                        {squadRank.pollaTag}
                      </span>
                    </div>
                    <div
                      className={cn(
                        "text-base sm:text-lg font-black mt-0.5",
                        squadRank.colorScheme.text
                      )}
                    >
                      {squadRank.title}{" "}
                      <span className="text-xs font-bold text-muted-foreground">
                        &bull; {squadRank.badge}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Polla Risk Indicator */}
                <div className="px-3 py-2 rounded-2xl bg-card/85 border border-border/80 text-left sm:text-right shrink-0">
                  <div className="text-[9px] font-extrabold uppercase tracking-wider text-muted-foreground">
                    Polla Risk Meter
                  </div>
                  <div
                    className={cn(
                      "text-xs font-black mt-0.5",
                      squadRank.colorScheme.text
                    )}
                  >
                    {squadRank.pollaLevel === "zero" && "🛡️ 0% Polla Risk (Solid)"}
                    {squadRank.pollaLevel === "low" && "⚡ Low Polla Risk"}
                    {squadRank.pollaLevel === "medium" && "⚠️ Moderate Polla Watch"}
                    {squadRank.pollaLevel === "critical" && "🚨 High Polla Alert"}
                  </div>
                </div>
              </div>

              <p className="text-xs text-foreground/90 italic leading-relaxed">
                &ldquo;{squadRank.description}&rdquo;
              </p>

              <div className="pt-2 border-t border-border/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  <strong className="text-foreground">Why this title:</strong>{" "}
                  {squadRank.decisionReason}
                </span>
              </div>
            </div>

            {/* Head-to-Head Rivalry Comparison (When Viewing Another Swimmer!) */}
            {!isMe && myEntry && (
              <div className="p-4 sm:p-5 rounded-3xl border border-aqua/30 bg-gradient-to-br from-aqua/10 via-card to-seafoam/10 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-xl bg-aqua/20 border border-aqua/40 text-aqua flex items-center justify-center">
                      <Swords className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-foreground">
                        Head-to-Head Rivalry: {targetShortName} vs. You
                      </h3>
                      <p className="text-[10px] text-muted-foreground">
                        Direct leaderboard &amp; pool deck comparison
                      </p>
                    </div>
                  </div>

                  {sharedDeckData.count > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-seafoam/15 border border-seafoam/35 text-seafoam text-[10px] font-extrabold">
                      <Users className="w-3 h-3" />
                      <span>
                        Swam together {sharedDeckData.count}x
                        {sharedDeckData.latestDate
                          ? ` (last ${sharedDeckData.latestDate})`
                          : ""}
                      </span>
                    </span>
                  )}
                </div>

                {/* Points Gap Tug-of-War Bar */}
                <div className="p-3 rounded-2xl bg-card/80 border border-border/80 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-aqua">
                      {targetShortName}:{" "}
                      <strong className="font-mono">{targetPointsVal} pts</strong>
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-extrabold px-2 py-0.5 rounded-full border",
                        pointsDiff > 0
                          ? "bg-amber-400/15 text-amber-300 border-amber-400/30"
                          : pointsDiff < 0
                          ? "bg-seafoam/15 text-seafoam border-seafoam/30"
                          : "bg-aqua/15 text-aqua border-aqua/30"
                      )}
                    >
                      {pointsDiff > 0
                        ? `${targetShortName} leads by +${pointsDiff} pts`
                        : pointsDiff < 0
                        ? `You lead by +${Math.abs(pointsDiff)} pts`
                        : "Exact Points Tie!"}
                    </span>
                    <span className="text-seafoam">
                      You: <strong className="font-mono">{myPointsVal} pts</strong>
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-seafoam/30 overflow-hidden flex">
                    <div
                      style={{ width: `${targetSharePct}%` }}
                      className="h-full bg-gradient-to-r from-aqua to-sky-400 transition-all duration-500"
                    />
                  </div>
                </div>

                {/* 4-Column Direct Stat Comparison */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  <div className="p-2.5 rounded-2xl bg-card/75 border border-border/70">
                    <div className="text-[10px] font-bold text-muted-foreground">
                      Turnout Rate
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      <span className="text-aqua">{stats?.rate || 0}%</span>
                      <span className="text-muted-foreground mx-1">vs</span>
                      <span className="text-seafoam">
                        {myEntry.swimmer.attendance_stats?.rate || 0}%
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-card/75 border border-border/70">
                    <div className="text-[10px] font-bold text-muted-foreground">
                      Active Streak
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      <span className="text-amber-400">
                        🔥 {stats?.currentStreak || 0}
                      </span>
                      <span className="text-muted-foreground mx-1">vs</span>
                      <span className="text-seafoam">
                        🔥 {myEntry.swimmer.attendance_stats?.currentStreak || 0}
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-card/75 border border-border/70">
                    <div className="text-[10px] font-bold text-muted-foreground">
                      On-Time Swims
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      <span className="text-aqua">{stats?.present || 0}</span>
                      <span className="text-muted-foreground mx-1">vs</span>
                      <span className="text-seafoam">
                        {myEntry.swimmer.attendance_stats?.present || 0}
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-card/75 border border-border/70">
                    <div className="text-[10px] font-bold text-muted-foreground">
                      Polla (Missed)
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      <span className="text-coral">{stats?.absent || 0}</span>
                      <span className="text-muted-foreground mx-1">vs</span>
                      <span className="text-seafoam">
                        {myEntry.swimmer.attendance_stats?.absent || 0}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Core Performance Metrics & Full Points Receipt */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  <span>Aquatic Performance &amp; Points Receipt</span>
                </h3>
                <span className="text-[11px] font-mono text-aqua font-bold">
                  {points.attendedCount}/{points.sessionsCount} sessions attended
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center">
                <div className="p-3 rounded-2xl bg-aqua/10 border border-aqua/30">
                  <div className="text-xl font-black font-mono text-aqua">
                    {points.points}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    Aqua Points
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70">
                  <div className="text-xl font-black text-foreground">
                    {stats?.rate || 0}%
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    Turnout Rate
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70">
                  <div className="text-xl font-black text-seafoam">
                    {stats?.present || 0}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    On-Time
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70">
                  <div className="text-xl font-black text-amber-400">
                    {stats?.late || 0}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    Late
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70">
                  <div className="text-xl font-black text-coral">
                    {stats?.absent || 0}
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    Missed (Polla)
                  </div>
                  {(stats?.excused || 0) > 0 && (
                    <div className="text-[9px] text-sky-400 font-bold">
                      +{stats?.excused} excused
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70">
                  <div className="text-xl font-black text-amber-400 flex items-center justify-center gap-1">
                    <Flame className="w-4 h-4 fill-amber-400" />
                    <span>{stats?.currentStreak || 0}</span>
                  </div>
                  <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
                    Streak (Best {stats?.longestStreak || 0})
                  </div>
                </div>
              </div>

              {/* Points Receipt Strip */}
              <div className="p-3.5 rounded-2xl bg-secondary/35 border border-border/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-muted-foreground">
                    Points Breakdown Receipt
                  </span>
                  <div className="flex items-center gap-2 font-mono font-bold">
                    <span className="text-seafoam inline-flex items-center gap-0.5">
                      <TrendingUp className="w-3 h-3" />+{targetLedger.summary.totalGained}
                    </span>
                    <span className="text-coral inline-flex items-center gap-0.5">
                      <TrendingDown className="w-3 h-3" />
                      {targetLedger.summary.totalLost > 0
                        ? `−${targetLedger.summary.totalLost}`
                        : "0"}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-aqua/15 text-aqua border border-aqua/30">
                      Net: {points.points} pts
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  {(stats?.present || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-seafoam/15 text-seafoam border border-seafoam/30">
                      ✓ {stats?.present}x On-Time +{points.presentPts}
                    </span>
                  )}
                  {(stats?.late || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-300 border border-amber-400/30">
                      ⏰ {stats?.late}x Late +{points.latePts}
                      {latePenalty > 0 ? ` (−${latePenalty}m delay)` : ""}
                    </span>
                  )}
                  {(stats?.excused || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-400/15 text-sky-300 border border-sky-400/30">
                      🩹 {stats?.excused}x Excused +{points.excusedPts}
                    </span>
                  )}
                  {points.streakBonus > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-400/10 text-amber-400 border border-amber-400/30">
                      🔥 {stats?.currentStreak}x Streak +{points.streakBonus}
                    </span>
                  )}
                  {points.gpsBonus > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-aqua/15 text-aqua border border-aqua/30">
                      📡 {stats?.gpsCheckins}x GPS Verified +{points.gpsBonus}
                    </span>
                  )}
                  {(stats?.absent || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-coral/15 text-coral border border-coral/30">
                      🌴 {stats?.absent}x Polla {points.absentPts}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Swim Distance & Personal Records (PRs) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5 text-seafoam" />
                  <span>Swim Distance &amp; Personal Records</span>
                </h3>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {targetPRs.totalSessionsLogged} swim log
                  {targetPRs.totalSessionsLogged === 1 ? "" : "s"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="p-3 rounded-2xl bg-secondary/35 border border-border/70">
                  <div className="text-base font-black font-mono text-aqua">
                    {targetPRs.totalMeters >= 1000
                      ? `${(targetPRs.totalMeters / 1000).toFixed(2)} km`
                      : `${targetPRs.totalMeters} m`}
                  </div>
                  <div className="text-[10px] font-semibold text-muted-foreground">
                    Total Distance
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-secondary/35 border border-border/70">
                  <div className="text-base font-black font-mono text-seafoam">
                    {targetPRs.longestSwimMeters > 0
                      ? `${targetPRs.longestSwimMeters} m`
                      : "—"}
                  </div>
                  <div className="text-[10px] font-semibold text-muted-foreground">
                    Longest Swim PR
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-secondary/35 border border-border/70">
                  <div className="text-base font-black font-mono text-amber-400">
                    {targetPRs.fastest50mSeconds != null
                      ? `${targetPRs.fastest50mSeconds}s`
                      : "—"}
                  </div>
                  <div className="text-[10px] font-semibold text-muted-foreground">
                    Fastest 50m PR
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-secondary/35 border border-border/70">
                  <div className="text-base font-black font-mono text-foreground">
                    {targetPRs.fastest100mSeconds != null
                      ? `${targetPRs.fastest100mSeconds}s`
                      : "—"}
                  </div>
                  <div className="text-[10px] font-semibold text-muted-foreground">
                    Fastest 100m PR
                  </div>
                </div>
              </div>

              {targetRecentLogs.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {targetRecentLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-3 py-2 rounded-xl bg-secondary/25 border border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-seafoam">
                          {log.distance_meters.toLocaleString()}m
                        </span>
                        <span className="capitalize text-muted-foreground">
                          {log.stroke}
                        </span>
                        {log.notes && (
                          <span className="text-muted-foreground italic truncate max-w-[200px]">
                            &ldquo;{log.notes}&rdquo;
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {log.log_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Unlocked Squad Achievements / Badges */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-aqua" />
                  <span>Squad Badges &amp; Milestones</span>
                </h3>
                <span className="text-[11px] font-mono text-aqua font-bold">
                  {unlockedCount}/{achievements.length} unlocked
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {achievements.map((ach) => (
                  <div
                    key={ach.id}
                    className={cn(
                      "p-2.5 rounded-2xl border flex items-center gap-2.5 transition-all",
                      ach.unlocked
                        ? "bg-seafoam/10 border-seafoam/30 text-foreground"
                        : "bg-secondary/20 border-border/50 opacity-45"
                    )}
                  >
                    <span className="text-lg shrink-0">{ach.emoji}</span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold truncate flex items-center gap-1">
                        <span>{ach.title}</span>
                        {ach.unlocked && (
                          <CheckCircle2 className="w-3 h-3 text-seafoam shrink-0" />
                        )}
                      </div>
                      <div className="text-[9px] text-muted-foreground truncate">
                        {ach.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Session-by-Session Attendance & Points Timeline */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-aqua" />
                  <span>Practice Attendance &amp; Points History</span>
                </h3>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {targetLedger.entries.length} session
                  {targetLedger.entries.length === 1 ? "" : "s"}
                </span>
              </div>

              {visibleLedgerEntries.length > 0 ? (
                <div className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-secondary/20 px-3.5">
                  {visibleLedgerEntries.map((item) => {
                    const { record, isScored, isLive, delta, runningBalance, chips } =
                      item;
                    const sess = record.session;
                    const memoryOnDate =
                      sess?.date && memoriesByDate
                        ? memoriesByDate.get(sess.date)
                        : undefined;

                    return (
                      <div
                        key={record.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-foreground">
                              {sess?.title || "Swimming Practice"}
                            </span>
                            {isLive && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-seafoam/20 text-seafoam border border-seafoam/40">
                                <Radio className="w-2.5 h-2.5 animate-pulse" />
                                <span>Live</span>
                              </span>
                            )}
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase tracking-wider",
                                record.status === "present"
                                  ? "bg-seafoam/15 text-seafoam border-seafoam/30"
                                  : record.status === "late"
                                  ? "bg-amber-400/15 text-amber-300 border-amber-400/30"
                                  : record.status === "absent"
                                  ? "bg-coral/15 text-coral border-coral/30"
                                  : record.status === "excused"
                                  ? "bg-sky-400/15 text-sky-300 border-sky-400/30"
                                  : "bg-secondary text-muted-foreground border-border"
                              )}
                            >
                              {record.status === "not_marked"
                                ? "Pending"
                                : record.status}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                            <span>
                              {sess?.date} &bull; {sess?.location}
                            </span>
                            {memoryOnDate && sess?.date && onJumpToMemoryDate && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onJumpToMemoryDate(sess.date);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-aqua/15 hover:bg-aqua/25 border border-aqua/35 text-aqua text-[9px] font-bold transition-colors"
                              >
                                <Camera className="w-2.5 h-2.5" />
                                <span>
                                  {memoryOnDate.photos.length} Photo
                                  {memoryOnDate.photos.length === 1 ? "" : "s"}
                                </span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            {chips.map((chip, idx) => (
                              <span
                                key={idx}
                                className={cn(
                                  "px-1.5 py-0.5 rounded-md text-[9px] font-bold border",
                                  chip.tone === "gain"
                                    ? "bg-seafoam/10 text-seafoam border-seafoam/25"
                                    : chip.tone === "bonus"
                                    ? "bg-aqua/10 text-aqua border-aqua/25"
                                    : chip.tone === "loss"
                                    ? "bg-coral/10 text-coral border-coral/25"
                                    : "bg-secondary/60 text-muted-foreground border-border"
                                )}
                              >
                                {chip.label}
                                {chip.delta !== 0
                                  ? ` ${
                                      chip.delta > 0
                                        ? `+${chip.delta}`
                                        : `−${Math.abs(chip.delta)}`
                                    }`
                                  : ""}
                              </span>
                            ))}
                          </div>

                          {record.notes && (
                            <p className="text-[10px] text-ocean-300 italic">
                              {record.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-0.5 shrink-0">
                          {isScored ? (
                            <>
                              <span
                                className={cn(
                                  "font-mono font-black text-xs px-2 py-0.5 rounded-lg border",
                                  delta > 0
                                    ? "bg-seafoam/15 text-seafoam border-seafoam/30"
                                    : delta < 0
                                    ? "bg-coral/15 text-coral border-coral/30"
                                    : "bg-secondary text-muted-foreground border-border"
                                )}
                              >
                                {delta > 0
                                  ? `+${delta}`
                                  : delta < 0
                                  ? `−${Math.abs(delta)}`
                                  : "0"}{" "}
                                pts
                              </span>
                              <span className="text-[9px] font-mono text-muted-foreground">
                                Bal: {runningBalance} pts
                              </span>
                            </>
                          ) : (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-secondary text-muted-foreground border border-border">
                              Pending
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground text-center py-4 rounded-2xl border border-border/60 bg-secondary/20">
                  No practice history recorded yet.
                </p>
              )}

              {targetLedger.entries.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllSessions((v) => !v)}
                  className="w-full py-2 rounded-xl border border-border bg-secondary/40 hover:bg-secondary text-[11px] font-bold text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showAllSessions
                    ? "Show Most Recent 5 Sessions"
                    : `View All ${targetLedger.entries.length} Practice Sessions`}
                </button>
              )}
            </div>
          </div>
        </motion.div>

        {/* Full-Screen High-Res Photo Lightbox Overlay */}
        {showPhotoLightbox && effectiveAvatarUrl && (
          <div
            className="fixed inset-0 z-60 bg-black/92 backdrop-blur-xl flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              setShowPhotoLightbox(false);
            }}
          >
            <div
              className="relative max-w-md w-full flex flex-col items-center space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-full flex items-center justify-between text-white px-1">
                <div>
                  <div className="text-sm font-black">
                    {target.full_name}
                    {target.nickname ? ` ("${target.nickname}")` : ""}
                  </div>
                  <div className="text-[11px] text-white/70 flex items-center gap-1.5">
                    <span>
                      {squadRank.emoji} {squadRank.title}
                    </span>
                    <span>&bull;</span>
                    <span className="text-aqua font-mono font-bold">
                      {points.points} pts
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPhotoLightbox(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
                  aria-label="Close full photo"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="w-72 h-72 sm:w-96 sm:h-96 rounded-3xl overflow-hidden border-2 border-aqua/60 shadow-2xl bg-ocean-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={effectiveAvatarUrl}
                  alt={target.full_name}
                  className="w-full h-full object-cover"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowPhotoLightbox(false)}
                className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors"
              >
                Back to Profile Card
              </button>
            </div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
}
