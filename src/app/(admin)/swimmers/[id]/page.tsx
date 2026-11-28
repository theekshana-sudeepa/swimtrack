import * as React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Calendar,
  Flame,
  CheckCircle2,
  Clock,
  XCircle,
  ShieldAlert,
  ArrowLeft,
  Mail,
  Phone,
  Award,
  CalendarDays,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { DataStore } from "@/lib/data-store";
import {
  getSwimmerSquadRank,
  calculateSwimmerPoints,
  buildPointsLedger,
} from "@/lib/squad-ranks";
import { formatTime, cn } from "@/lib/utils";
import { SwimmerPinAdminControl } from "@/components/swimmers/swimmer-pin-admin-control";
import { SwimmerProfileAvatarHeader } from "@/components/swimmers/swimmer-profile-avatar-header";

export const dynamic = "force-dynamic";

export default async function SwimmerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await DataStore.syncFromSupabase();
  const resolvedParams = await params;
  const swimmer = DataStore.getSwimmerById(resolvedParams.id);

  if (!swimmer) {
    notFound();
  }

  const historyRecords = DataStore.getSwimmerAttendanceHistory(swimmer.id);
  const pointsLedger = buildPointsLedger(historyRecords);
  const stats = swimmer.attendance_stats;
  const swimmerPoints = calculateSwimmerPoints(stats);
  const attendedCount = (stats?.present || 0) + (stats?.late || 0);
  const rank = getSwimmerSquadRank(stats);

  // Friendly Positive Milestones
  const milestones = [
    { title: "First Swim Recorded", achieved: attendedCount >= 1, icon: CheckCircle2, desc: "Completed debut session" },
    { title: "Five Sessions Attended", achieved: attendedCount >= 5, icon: Award, desc: "5 squad practices completed" },
    { title: "Ten Sessions Milestone", achieved: attendedCount >= 10, icon: Award, desc: "10 squad practices milestone" },
    { title: "On Fire Streak", achieved: (stats?.longestStreak || 0) >= 3, icon: Flame, desc: "3+ consecutive sessions attended" },
  ];

  return (
    <div className="space-y-6">
      {/* Back button */}
      <Link
        href="/swimmers"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Swimmers Roster</span>
      </Link>

      {/* Profile Header Card */}
      <div className="p-6 sm:p-8 rounded-3xl border border-border bg-card shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <SwimmerProfileAvatarHeader
            swimmerId={swimmer.id}
            fullName={swimmer.full_name}
            nickname={swimmer.nickname}
            initialAvatarUrl={swimmer.avatar_url}
            initialAvatarColor={swimmer.avatar_color}
          />
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                {swimmer.full_name}
              </h1>
              {swimmer.nickname && (
                <span className="text-sm text-muted-foreground font-semibold">
                  &ldquo;{swimmer.nickname}&rdquo;
                </span>
              )}
              <span
                className={cn(
                  "text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full border",
                  swimmer.status === "active"
                    ? "bg-seafoam/10 text-seafoam border-seafoam/30"
                    : "bg-secondary text-muted-foreground border-border"
                )}
              >
                {swimmer.status}
              </span>
            </div>

            <p className="text-xs text-muted-foreground mt-1">
              Squad Member since {swimmer.join_date}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              {swimmer.email && (
                <span className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-aqua" />
                  <span>{swimmer.email}</span>
                </span>
              )}
              {swimmer.phone && (
                <span className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>{swimmer.phone}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Streaks Callout */}
        <div className="flex items-center gap-3 bg-secondary/40 p-3 rounded-2xl border border-border">
          <div className="p-3 rounded-xl bg-coral/10 text-coral border border-coral/30">
            <Flame className="w-6 h-6 fill-coral" />
          </div>
          <div>
            <div className="text-lg font-extrabold text-foreground">
              {stats?.currentStreak || 0} In a Row
            </div>
            <div className="text-[11px] text-muted-foreground">
              Longest Streak: {stats?.longestStreak || 0} sessions
            </div>
          </div>
        </div>
      </div>

      {/* Swimmer Pass Security PIN Control */}
      <SwimmerPinAdminControl
        swimmerId={swimmer.id}
        swimmerName={swimmer.full_name}
        initialHasPin={DataStore.hasSwimmerPin(swimmer.id)}
      />

      {/* Squad Persona & Polla Meter Card */}
      <div className={cn("p-6 rounded-3xl border shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4", rank.colorScheme.bg, rank.colorScheme.border)}>
        <div className="flex items-start gap-4">
          <div className="text-4xl select-none p-2 rounded-2xl bg-card border border-border/80 shadow-sm shrink-0">
            {rank.emoji}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs uppercase font-extrabold text-muted-foreground tracking-wider">
                Official Squad Title
              </span>
              <span className={cn("text-[10px] font-extrabold px-2 py-0.5 rounded-full border", rank.colorScheme.pillBg)}>
                {rank.pollaTag}
              </span>
            </div>
            <h2 className={cn("text-xl font-extrabold mt-0.5", rank.colorScheme.text)}>
              {rank.title} &bull; <span className="text-sm font-semibold opacity-90">{rank.badge}</span>
            </h2>
            <p className="text-xs text-foreground/80 mt-1 max-w-xl italic leading-relaxed">
              &ldquo;{rank.description}&rdquo;
            </p>
            <div className="mt-2.5 pt-2 border-t border-border/60 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                <strong className="text-foreground">Decided by:</strong> {rank.decisionReason}
              </span>
              <span>&bull;</span>
              <span>
                <strong className="text-foreground">Criteria:</strong> {rank.criteria}
              </span>
            </div>
          </div>
        </div>

        <div className="text-right shrink-0 p-3 rounded-2xl bg-card/80 border border-border">
          <div className="text-[10px] font-bold text-muted-foreground uppercase">Polla Risk Assessment</div>
          <div className={cn("text-sm font-black mt-0.5", rank.colorScheme.text)}>
            {rank.pollaLevel === "zero" && "🛡️ 0% Polla Risk (Unshakable)"}
            {rank.pollaLevel === "low" && "⚡ Minor Polla Suspect (1 Miss)"}
            {rank.pollaLevel === "medium" && "⚠️ Moderate Flaker (2 Misses)"}
            {rank.pollaLevel === "critical" && "🚨 Chronic Polla Specialist"}
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <div
          className="p-4 rounded-2xl border border-aqua/30 bg-aqua/10 text-center"
          title={swimmerPoints.breakdownText}
        >
          <div className="text-xs text-aqua font-bold">Aqua Points</div>
          <div className="text-2xl font-black font-mono text-aqua mt-1">
            {swimmerPoints.points}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            {swimmerPoints.attendedCount}/{swimmerPoints.sessionsCount} swims
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card text-center">
          <div className="text-xs text-muted-foreground font-bold">Attendance Rate</div>
          <div className="text-2xl font-extrabold text-aqua mt-1">
            {stats?.rate || 0}%
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            (Present + Late) / Eligible
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card text-center">
          <div className="text-xs text-seafoam font-bold">Present</div>
          <div className="text-2xl font-extrabold text-foreground mt-1">
            {stats?.present || 0}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">On time</div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card text-center">
          <div className="text-xs text-amber-400 font-bold">Late</div>
          <div className="text-2xl font-extrabold text-foreground mt-1">
            {stats?.late || 0}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Delayed arrival</div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card text-center">
          <div className="text-xs text-coral font-bold">Absent</div>
          <div className="text-2xl font-extrabold text-foreground mt-1">
            {stats?.absent || 0}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Missed session</div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card text-center">
          <div className="text-xs text-sky-400 font-bold">Excused</div>
          <div className="text-2xl font-extrabold text-foreground mt-1">
            {stats?.excused || 0}
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Permitted absence</div>
        </div>
      </div>

      {/* Friendly Milestones */}
      <div className="p-6 rounded-2xl border border-border bg-card">
        <h2 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2">
          <Award className="w-4 h-4 text-aqua" />
          <span>Swimmer Milestones</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {milestones.map((m, idx) => {
            const Icon = m.icon;
            return (
              <div
                key={idx}
                className={cn(
                  "p-3.5 rounded-xl border flex items-center gap-3 transition-colors",
                  m.achieved
                    ? "border-seafoam/30 bg-seafoam/5 text-foreground"
                    : "border-border/60 bg-secondary/20 opacity-50"
                )}
              >
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                    m.achieved ? "bg-seafoam/20 text-seafoam" : "bg-secondary text-muted-foreground"
                  )}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold">{m.title}</div>
                  <div className="text-[10px] text-muted-foreground">{m.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Attendance & Points Ledger Timeline */}
      <div className="p-6 rounded-2xl border border-border bg-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-aqua" />
            <span>Session Attendance &amp; Points Ledger</span>
          </h2>
          <div className="flex items-center gap-2 text-[11px] font-mono font-bold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-seafoam/10 text-seafoam border border-seafoam/25">
              <TrendingUp className="w-3 h-3" />
              +{pointsLedger.summary.totalGained}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-coral/10 text-coral border border-coral/25">
              <TrendingDown className="w-3 h-3" />
              {pointsLedger.summary.totalLost > 0 ? `−${pointsLedger.summary.totalLost}` : "0"}
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-aqua/10 text-aqua border border-aqua/30">
              Net {pointsLedger.summary.netPoints} pts
            </span>
          </div>
        </div>

        <div className="divide-y divide-border/60">
          {pointsLedger.entries.length > 0 ? (
            pointsLedger.entries.map(({ record, isScored, delta, runningBalance, chips }) => {
              const session = record.session;
              return (
                <div
                  key={record.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {session ? (
                        <Link
                          href={`/sessions/${session.id}`}
                          className="font-bold text-xs text-foreground hover:text-aqua transition-colors"
                        >
                          {session.title}
                        </Link>
                      ) : (
                        <span className="font-bold text-xs text-foreground">
                          Swimming Practice
                        </span>
                      )}
                      <span
                        className={cn(
                          "text-[9px] uppercase font-bold px-2 py-0.5 rounded-full border",
                          record.status === "present"
                            ? "bg-seafoam/10 text-seafoam border-seafoam/30"
                            : record.status === "late"
                            ? "bg-amber-400/10 text-amber-400 border-amber-400/30"
                            : record.status === "absent"
                            ? "bg-coral/10 text-coral border-coral/30"
                            : record.status === "excused"
                            ? "bg-sky-400/10 text-sky-400 border-sky-400/30"
                            : "bg-secondary text-muted-foreground border-border"
                        )}
                      >
                        {record.status}
                      </span>
                    </div>

                    {session && (
                      <div className="text-[11px] text-muted-foreground">
                        {session.date} &bull; {formatTime(session.start_time)} &bull; {session.location}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {chips.map((chip, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            "px-1.5 py-0.5 rounded-md text-[10px] font-bold border",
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
                            ? ` ${chip.delta > 0 ? `+${chip.delta}` : `−${Math.abs(chip.delta)}`}`
                            : ""}
                        </span>
                      ))}
                    </div>

                    {record.notes && (
                      <div className="text-[11px] text-aqua italic">
                        &ldquo;{record.notes}&rdquo;
                      </div>
                    )}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                    {isScored ? (
                      <>
                        <span
                          className={cn(
                            "font-mono font-black text-xs px-2.5 py-0.5 rounded-lg border",
                            delta > 0
                              ? "bg-seafoam/15 text-seafoam border-seafoam/30"
                              : delta < 0
                              ? "bg-coral/15 text-coral border-coral/30"
                              : "bg-secondary text-muted-foreground border-border"
                          )}
                        >
                          {delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : "0"} pts
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          Bal: {runningBalance} pts
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-secondary text-muted-foreground border border-border">
                        Not scored yet
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No sessions recorded for this swimmer yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

