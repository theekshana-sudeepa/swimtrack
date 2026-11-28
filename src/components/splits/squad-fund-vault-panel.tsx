"use client";

import * as React from "react";
import {
  PiggyBank,
  Target,
  Plus,
  CheckCircle2,
  Sparkles,
  Settings2,
  ThumbsUp,
  Trophy,
  Zap,
  Trash2,
  Edit2,
  X,
  Loader2,
  Calendar,
  CreditCard,
  Coins,
  CheckCheck,
  Gift,
  RotateCcw,
} from "lucide-react";
import type {
  AttendanceRecord,
  AttendanceStatus,
  SquadFundModelId,
  SquadFundTarget,
  SquadFundVaultState,
  Swimmer,
  SwimSession,
} from "@/types/database";
import {
  computeSwimmerWeeklyDue,
  evaluateSquadFundVault,
  type EvaluatedFundTarget,
} from "@/lib/squad-fund-math";
import { SwimmerAvatar } from "@/components/swimmers/swimmer-avatar";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import confetti from "canvas-confetti";

const MODEL_META: Record<
  SquadFundModelId,
  { title: string; badge: string; desc: string }
> = {
  flat_weekly: {
    title: "Model A · Flat Weekly Pot",
    badge: "Simple 100/wk",
    desc: "Every active swimmer contributes a flat weekly base amount (e.g. LKR 100/week).",
  },
  polla_jar_plus: {
    title: "Model B · 100 Base + Polla & Late Jar",
    badge: "Banter + Fines",
    desc: "On-time pays base (100), Late pays +Late Tax (+50), Unexcused Miss pays +Polla Fine (+100).",
  },
  all_models_combined: {
    title: "Model C · All Models Combined (Base + Polla Jar + Prepaid Pass)",
    badge: "Expert Recommended",
    desc: "Combines weekly base (100) + Late/Polla Jar bonuses + Prepaid Pass top-ups that auto-deduct each week.",
  },
};

const TARGET_PRESETS = [
  { emoji: "🥥", name: "Post-Swim Thambili & Breakfast Feast", price: 2500 },
  { emoji: "🎟️", name: "Free Pool Entry Saturday (All Tickets)", price: 4000 },
  { emoji: "☕", name: "Barista Iced Coffee & Waffles Run", price: 3500 },
  { emoji: "🧢", name: "Custom SwimTrack Squad Silicone Swim Caps", price: 7500 },
  { emoji: "🏆", name: "Season Pool Boss Trophy & Polla Spoon Awards", price: 6000 },
  { emoji: "🏖️", name: "Down-South Ocean & Reef Swim Road Trip", price: 15000 },
];

const EMOJI_CHOICES = ["🎯", "🥥", "🎟️", "🧢", "🏖️", "☕", "🍔", "🏆", "🥽", "🎉", "🏊", "⚡"];

function formatLkr(amount: number, currency = "LKR"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasCents = Math.round(safe * 100) % 100 !== 0;
  return `${currency} ${safe.toLocaleString("en-US", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

function getTodayColomboDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
}

export interface SquadFundVaultPanelProps {
  initialVault: SquadFundVaultState;
  swimmers: Swimmer[];
  sessions?: SwimSession[];
  allAttendance?: AttendanceRecord[];
  isAdmin?: boolean;
  currentSwimmer?: Swimmer | null;
  swimmerToken?: string | null;
  onSelectSwimmer?: (swimmerId: string) => void;
}

export function SquadFundVaultPanel({
  initialVault,
  swimmers,
  sessions = [],
  allAttendance = [],
  isAdmin = false,
  currentSwimmer = null,
  swimmerToken = null,
  onSelectSwimmer,
}: SquadFundVaultPanelProps) {
  const [vault, setVault] = React.useState<SquadFundVaultState>(initialVault);
  const [activeTab, setActiveTab] = React.useState<
    "targets" | "weekly" | "prepaid"
  >("targets");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);

  // Selected week date for weekly collection sheet (defaults to latest session date or today)
  const defaultWeekDate = React.useMemo(() => {
    const validSessions = sessions
      .filter((s) => s.status !== "cancelled")
      .sort((a, b) => b.date.localeCompare(a.date));
    const completed = validSessions.find(
      (s) => s.status === "completed" || s.is_finalized
    );
    return completed?.date || validSessions[0]?.date || getTodayColomboDate();
  }, [sessions]);

  const [selectedWeekDate, setSelectedWeekDate] = React.useState<string>(defaultWeekDate);

  // Target Add / Edit Modal State
  const [showTargetModal, setShowTargetModal] = React.useState(false);
  const [editingTarget, setEditingTarget] = React.useState<SquadFundTarget | null>(null);
  const [targetName, setTargetName] = React.useState("");
  const [targetPrice, setTargetPrice] = React.useState("3000");
  const [targetEmoji, setTargetEmoji] = React.useState("🎯");
  const [targetNotes, setTargetNotes] = React.useState("");

  // Collection Model & Rules Modal State
  const [showRulesModal, setShowRulesModal] = React.useState(false);
  const [ruleModel, setRuleModel] = React.useState<SquadFundModelId>(
    initialVault.rules.model
  );
  const [ruleBase, setRuleBase] = React.useState(
    String(initialVault.rules.weekly_base_amount)
  );
  const [ruleLate, setRuleLate] = React.useState(
    String(initialVault.rules.late_tax_amount)
  );
  const [rulePolla, setRulePolla] = React.useState(
    String(initialVault.rules.polla_tax_amount)
  );
  const [rulePrepaid, setRulePrepaid] = React.useState(
    initialVault.rules.enable_prepaid_wallet
  );
  const [ruleStreak, setRuleStreak] = React.useState(
    initialVault.rules.enable_streak_discount
  );

  // Prepaid Top-Up Modal State
  const [topupSwimmer, setTopupSwimmer] = React.useState<Swimmer | null>(null);
  const [topupAmount, setTopupAmount] = React.useState("400");

  React.useEffect(() => {
    setVault(initialVault);
  }, [initialVault]);

  const activeSwimmers = React.useMemo(
    () => swimmers.filter((s) => s.status === "active"),
    [swimmers]
  );

  const { summary, evaluatedTargets } = React.useMemo(
    () => evaluateSquadFundVault(vault, activeSwimmers.length),
    [vault, activeSwimmers.length]
  );

  const achievedUnredeemed = React.useMemo(
    () => evaluatedTargets.filter((t) => t.isAchieved && !t.is_redeemed),
    [evaluatedTargets]
  );

  async function postFundAction(
    key: string,
    payload: Record<string, unknown>,
    successMsg?: string,
    celebrate?: boolean
  ) {
    setBusyKey(key);
    try {
      const res = await fetch("/api/squad-fund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          swimmer_token: swimmerToken || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        vault?: SquadFundVaultState;
        error?: string;
      };
      if (!res.ok || !json.success || !json.vault) {
        toast.error(json.error || "Could not update Squad Fund Vault.");
        return false;
      }

      const prevAchieved = evaluateSquadFundVault(
        vault,
        activeSwimmers.length
      ).summary.achievedTargetsCount;
      const nextEval = evaluateSquadFundVault(
        json.vault,
        activeSwimmers.length
      );
      setVault(json.vault);

      if (celebrate || nextEval.summary.achievedTargetsCount > prevAchieved) {
        confetti({
          particleCount: 85,
          spread: 70,
          origin: { y: 0.65 },
        });
      }

      if (successMsg) {
        toast.success(successMsg);
      }
      return true;
    } catch {
      toast.error("Network error updating Squad Fund Vault.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  function openAddTargetModal() {
    setEditingTarget(null);
    setTargetName("");
    setTargetPrice("3000");
    setTargetEmoji("🎯");
    setTargetNotes("");
    setShowTargetModal(true);
  }

  function openEditTargetModal(t: SquadFundTarget) {
    setEditingTarget(t);
    setTargetName(t.name);
    setTargetPrice(String(t.target_amount));
    setTargetEmoji(t.emoji || "🎯");
    setTargetNotes(t.notes || "");
    setShowTargetModal(true);
  }

  async function handleSaveTarget(e: React.FormEvent) {
    e.preventDefault();
    const price = Number(targetPrice);
    if (!targetName.trim() || !Number.isFinite(price) || price <= 0) {
      toast.error("Enter a target name and a valid price in LKR.");
      return;
    }

    const ok = await postFundAction(
      "save_target",
      editingTarget
        ? {
            action: "update_target",
            target_id: editingTarget.id,
            name: targetName.trim(),
            target_amount: price,
            emoji: targetEmoji,
            notes: targetNotes.trim() || null,
          }
        : {
            action: "add_target",
            name: targetName.trim(),
            target_amount: price,
            emoji: targetEmoji,
            notes: targetNotes.trim() || null,
          },
      editingTarget ? "Target updated!" : `Target "${targetName.trim()}" added!`
    );
    if (ok) {
      setShowTargetModal(false);
    }
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    const ok = await postFundAction(
      "save_rules",
      {
        action: "update_rules",
        model: ruleModel,
        weekly_base_amount: Number(ruleBase) || 100,
        late_tax_amount: Number(ruleLate) ?? 50,
        polla_tax_amount: Number(rulePolla) ?? 100,
        enable_prepaid_wallet: rulePrepaid,
        enable_streak_discount: ruleStreak,
      },
      "Squad Fund collection model updated!"
    );
    if (ok) {
      setShowRulesModal(false);
    }
  }

  async function handleTopUpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!topupSwimmer) return;
    const amt = Number(topupAmount);
    if (!Number.isFinite(amt) || amt === 0) {
      toast.error("Enter a valid prepaid amount.");
      return;
    }
    const ok = await postFundAction(
      `topup:${topupSwimmer.id}`,
      {
        action: "topup_prepaid",
        swimmer_id: topupSwimmer.id,
        amount: amt,
      },
      `Prepaid Pass updated for ${topupSwimmer.nickname || topupSwimmer.full_name}!`
    );
    if (ok) {
      setTopupSwimmer(null);
    }
  }

  // Helper to resolve a swimmer's attendance status on `selectedWeekDate`
  const getSwimmerAttendanceForDate = React.useCallback(
    (swimmerId: string, dateStr: string): AttendanceStatus => {
      const sess = sessions.find(
        (s) => s.date === dateStr && s.status !== "cancelled"
      );
      if (!sess) return "not_marked";
      const rec = allAttendance.find(
        (a) => a.session_id === sess.id && a.swimmer_id === swimmerId
      );
      if (!rec) {
        return sess.status === "completed" || sess.is_finalized
          ? "absent"
          : "not_marked";
      }
      if (
        rec.status === "not_marked" &&
        (sess.status === "completed" || sess.is_finalized)
      ) {
        return "absent";
      }
      return rec.status;
    },
    [sessions, allAttendance]
  );

  // Per-swimmer lifetime contribution summary
  const swimmerContributionStats = React.useMemo(() => {
    const map = new Map<
      string,
      { paidTotal: number; weeksPaid: number; pollaJarPaid: number }
    >();
    for (const c of vault.contributions) {
      if (!c.is_paid) continue;
      const cur = map.get(c.swimmer_id) || {
        paidTotal: 0,
        weeksPaid: 0,
        pollaJarPaid: 0,
      };
      cur.paidTotal += c.total_amount;
      cur.weeksPaid += 1;
      cur.pollaJarPaid += c.penalty_amount;
      map.set(c.swimmer_id, cur);
    }
    return map;
  }, [vault.contributions]);

  const currentModelMeta =
    MODEL_META[vault.rules.model] || MODEL_META.all_models_combined;

  return (
    <>
      <section
        id="squad-fund-vault"
        className="scroll-mt-20 p-5 sm:p-6 rounded-3xl border border-aqua/30 bg-gradient-to-br from-card via-card to-ocean-950/40 shadow-lg space-y-5"
      >
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-seafoam/15 border border-seafoam/35 text-seafoam flex items-center justify-center shrink-0">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="font-black text-base text-foreground leading-tight">
                  Weekly 100 Squad Fund &amp; Goal Vault 🎯
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-aqua/15 text-aqua border border-aqua/30">
                  {currentModelMeta.badge}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Raise {formatLkr(vault.rules.weekly_base_amount)}/week per swimmer
                {(vault.rules.model === "polla_jar_plus" ||
                  vault.rules.model === "all_models_combined") &&
                  ` (+${vault.rules.late_tax_amount} Late / +${vault.rules.polla_tax_amount} Polla Jar)`}{" "}
                to unlock custom squad targets!
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRuleModel(vault.rules.model);
                setRuleBase(String(vault.rules.weekly_base_amount));
                setRuleLate(String(vault.rules.late_tax_amount));
                setRulePolla(String(vault.rules.polla_tax_amount));
                setRulePrepaid(vault.rules.enable_prepaid_wallet);
                setRuleStreak(vault.rules.enable_streak_discount);
                setShowRulesModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-[11px] font-bold text-muted-foreground hover:text-foreground transition-colors"
              title="Configure collection model (Flat 100, Polla Jar, Prepaid Pass)"
            >
              <Settings2 className="w-3.5 h-3.5 text-aqua" />
              <span>Models &amp; Rules</span>
            </button>

            <button
              type="button"
              onClick={openAddTargetModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-aqua to-seafoam text-ocean-950 text-[11px] font-black shadow-sm transition-all active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Set New Target</span>
            </button>
          </div>
        </div>

        {/* ACHIEVED TARGETS CELEBRATION BANNER (Shows automatically when Vault Balance >= Target Price!) */}
        {achievedUnredeemed.length > 0 && (
          <div className="p-4 rounded-2xl border border-seafoam/50 bg-gradient-to-r from-seafoam/20 via-amber-400/15 to-aqua/20 shadow-md space-y-2.5 animate-in fade-in duration-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-seafoam/25 border border-seafoam/40 text-seafoam flex items-center justify-center">
                  <Trophy className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-xs font-black text-foreground flex items-center gap-1.5">
                    <span>
                      🎉 {achievedUnredeemed.length} Squad Target
                      {achievedUnredeemed.length === 1 ? " Is" : "s Are"} ACHIEVED &amp;
                      Ready to Unlock!
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Your Available Vault Balance (
                    <strong className="text-seafoam font-mono">
                      {formatLkr(summary.availableBalance)}
                    </strong>
                    ) has reached the target price!
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {achievedUnredeemed.map((t) => (
                <div
                  key={t.id}
                  className="px-3 py-2 rounded-xl bg-card/90 border border-seafoam/40 flex items-center justify-between gap-3 text-xs flex-1 min-w-[230px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">{t.emoji}</span>
                    <div className="min-w-0">
                      <div className="font-extrabold text-foreground truncate">
                        {t.name}
                      </div>
                      <div className="text-[10px] font-mono text-seafoam font-bold">
                        Target: {formatLkr(t.target_amount)} &bull; 100% Achieved!
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === `redeem:${t.id}`}
                    onClick={() =>
                      postFundAction(
                        `redeem:${t.id}`,
                        { action: "redeem_target", target_id: t.id, redeem: true },
                        `🎉 Unlocked "${t.name}" from the Squad Vault!`,
                        true
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-seafoam hover:bg-seafoam/90 text-ocean-950 font-black text-[10px] shrink-0 transition-transform active:scale-95"
                  >
                    Redeem Now
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Vault Summary Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
          <div className="p-3.5 rounded-2xl bg-seafoam/10 border border-seafoam/30">
            <div className="text-lg sm:text-xl font-black font-mono text-seafoam">
              {formatLkr(summary.availableBalance)}
            </div>
            <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
              Available Vault Balance
            </div>
            <div className="text-[9px] text-seafoam/90 font-mono mt-0.5">
              +{formatLkr(summary.expectedWeeklyInflow)}/wk expected
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-aqua/10 border border-aqua/30">
            <div className="text-lg sm:text-xl font-black font-mono text-aqua">
              {formatLkr(summary.baseDuesCollected)}
            </div>
            <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
              Weekly {vault.rules.weekly_base_amount}s Raised
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">
              Base contributions
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-400/10 border border-amber-400/30">
            <div className="text-lg sm:text-xl font-black font-mono text-amber-300">
              {formatLkr(summary.pollaAndLateJarCollected)}
            </div>
            <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
              Polla &amp; Late Jar 🌴
            </div>
            <div className="text-[9px] text-amber-300/90 mt-0.5">
              Sponsored by flakers &amp; lates
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/70">
            <div className="text-lg sm:text-xl font-black font-mono text-foreground">
              {formatLkr(summary.totalPrepaidFloat)}
            </div>
            <div className="text-[10px] font-bold text-muted-foreground mt-0.5">
              Prepaid Pass Float ⚡
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">
              {summary.achievedTargetsCount} ready &bull; {summary.redeemedTargetsCount} unlocked
            </div>
          </div>
        </div>

        {/* Navigation Tabs: Target Goals | Weekly 100 Sheet | Prepaid Pass & Leaderboard */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex rounded-2xl border border-border bg-secondary/40 p-1 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => setActiveTab("targets")}
              className={cn(
                "px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all",
                activeTab === "targets"
                  ? "bg-card text-aqua shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Targets ({evaluatedTargets.length})</span>
              {achievedUnredeemed.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-seafoam text-ocean-950 text-[10px] font-black">
                  {achievedUnredeemed.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("weekly")}
              className={cn(
                "px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all",
                activeTab === "weekly"
                  ? "bg-card text-aqua shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Weekly {vault.rules.weekly_base_amount} Sheet</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("prepaid")}
              className={cn(
                "px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all",
                activeTab === "prepaid"
                  ? "bg-card text-aqua shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Prepaid Pass &amp; Ranks</span>
            </button>
          </div>

          <span className="text-[10px] text-muted-foreground font-mono">
            Active Model: <strong className="text-foreground">{currentModelMeta.title}</strong>
          </span>
        </div>

        {/* TAB 1: CUSTOM TARGETS & ACHIEVEMENT BOARD */}
        {activeTab === "targets" && (
          <div className="space-y-3">
            {evaluatedTargets.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-border bg-secondary/20 text-center space-y-2">
                <p className="text-xs font-bold text-foreground">
                  No Squad Fund targets set yet
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Set a target name and price (e.g. &ldquo;Post-Swim Breakfast — LKR 2,500&rdquo;) and SwimTrack will track progress and celebrate when it&apos;s achieved!
                </p>
                <button
                  type="button"
                  onClick={openAddTargetModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-aqua text-ocean-950 font-black text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Set First Target</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {evaluatedTargets.map((t: EvaluatedFundTarget) => {
                  const hasVoted = currentSwimmer
                    ? t.voter_swimmer_ids.includes(currentSwimmer.id)
                    : t.voter_swimmer_ids.includes("coach");

                  return (
                    <div
                      key={t.id}
                      className={cn(
                        "p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all relative overflow-hidden",
                        t.is_redeemed
                          ? "bg-secondary/20 border-border/60 opacity-80"
                          : t.isAchieved
                          ? "bg-gradient-to-br from-seafoam/15 via-card to-amber-400/10 border-seafoam/50 ring-1 ring-seafoam/30 shadow-md"
                          : "bg-secondary/30 border-border/80 hover:border-aqua/40"
                      )}
                    >
                      <div className="space-y-2.5">
                        {/* Target Header */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-card border border-border flex items-center justify-center text-xl shrink-0 shadow-xs">
                              {t.emoji}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {t.is_redeemed ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-aqua/20 text-aqua border border-aqua/30">
                                    ✓ Completed &amp; Redeemed
                                  </span>
                                ) : t.isAchieved ? (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-seafoam text-ocean-950 shadow-xs">
                                    🎉 Achieved! Ready to Unlock
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase bg-secondary text-muted-foreground border border-border">
                                    {t.progressPct}% Funded
                                  </span>
                                )}
                              </div>
                              <h3 className="text-xs sm:text-sm font-black text-foreground mt-1 leading-snug">
                                {t.name}
                              </h3>
                            </div>
                          </div>

                          {/* Edit / Delete Controls */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditTargetModal(t)}
                              title="Edit target name or price"
                              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `del:${t.id}`}
                              onClick={() => {
                                if (
                                  window.confirm(`Delete target "${t.name}"?`)
                                ) {
                                  postFundAction(
                                    `del:${t.id}`,
                                    { action: "delete_target", target_id: t.id },
                                    "Target removed."
                                  );
                                }
                              }}
                              title="Delete target"
                              className="p-1.5 rounded-lg text-muted-foreground hover:text-coral hover:bg-coral/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {t.notes && (
                          <p className="text-[11px] text-muted-foreground leading-snug">
                            {t.notes}
                          </p>
                        )}

                        {/* Price & Progress Thermometer */}
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-baseline justify-between text-xs">
                            <span className="font-mono font-black text-sm text-aqua">
                              {formatLkr(t.target_amount)}
                            </span>
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {t.is_redeemed
                                ? `Redeemed ${
                                    t.redeemed_at
                                      ? t.redeemed_at.slice(0, 10)
                                      : ""
                                  }`
                                : t.isAchieved
                                ? `Vault covers 100%! (${formatLkr(
                                    summary.availableBalance
                                  )} available)`
                                : `${formatLkr(t.remainingAmount)} to go (~${
                                    t.estimatedWeeksLeft
                                  } wk${t.estimatedWeeksLeft === 1 ? "" : "s"})`}
                            </span>
                          </div>

                          <div className="w-full h-2.5 rounded-full bg-secondary overflow-hidden">
                            <div
                              style={{ width: `${Math.max(4, t.progressPct)}%` }}
                              className={cn(
                                "h-full rounded-full transition-all duration-500",
                                t.isAchieved
                                  ? "bg-gradient-to-r from-seafoam via-amber-300 to-aqua"
                                  : "bg-gradient-to-r from-aqua to-seafoam"
                              )}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Footer: Vote Button + Redeem / Unlock Button */}
                      <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={busyKey === `vote:${t.id}`}
                          onClick={() =>
                            postFundAction(`vote:${t.id}`, {
                              action: "vote_target",
                              target_id: t.id,
                              swimmer_id: currentSwimmer?.id || "coach",
                            })
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[10px] font-extrabold transition-all active:scale-95",
                            hasVoted
                              ? "bg-aqua/15 border-aqua/40 text-aqua"
                              : "bg-card/70 border-border text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>
                            {hasVoted ? "Voted" : "Vote Next"} ({t.voteCount})
                          </span>
                        </button>

                        {t.is_redeemed ? (
                          <button
                            type="button"
                            disabled={busyKey === `redeem:${t.id}`}
                            onClick={() =>
                              postFundAction(
                                `redeem:${t.id}`,
                                {
                                  action: "redeem_target",
                                  target_id: t.id,
                                  redeem: false,
                                },
                                "Target re-opened as active."
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-border bg-secondary/50 text-[10px] font-bold text-muted-foreground hover:text-foreground"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Re-open</span>
                          </button>
                        ) : t.isAchieved ? (
                          <button
                            type="button"
                            disabled={busyKey === `redeem:${t.id}`}
                            onClick={() =>
                              postFundAction(
                                `redeem:${t.id}`,
                                {
                                  action: "redeem_target",
                                  target_id: t.id,
                                  redeem: true,
                                },
                                `🎉 Redeemed "${t.name}"!`,
                                true
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-seafoam hover:bg-seafoam/90 text-ocean-950 text-[10px] font-black shadow-xs transition-transform active:scale-95"
                          >
                            <Gift className="w-3 h-3" />
                            <span>Unlock &amp; Redeem</span>
                          </button>
                        ) : (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {formatLkr(summary.availableBalance)} /{" "}
                            {formatLkr(t.target_amount)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: WEEKLY 100 COLLECTION SHEET (AUTO-CALCULATES BASE + LATE/POLLA JAR + PREPAID DEDUCTION) */}
        {activeTab === "weekly" && (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-2xl bg-secondary/35 border border-border/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-aqua" />
                  <span>Practice Week Date:</span>
                </label>
                <input
                  type="date"
                  value={selectedWeekDate}
                  onChange={(e) => setSelectedWeekDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-mono font-bold text-foreground"
                />
                {sessions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {sessions
                      .filter((s) => s.status !== "cancelled")
                      .slice(0, 4)
                      .map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedWeekDate(s.date)}
                          className={cn(
                            "px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors",
                            selectedWeekDate === s.date
                              ? "bg-aqua/15 border-aqua/40 text-aqua"
                              : "bg-card/60 border-border text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {s.date.slice(5)}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busyKey === "mark_all_week"}
                onClick={() =>
                  postFundAction(
                    "mark_all_week",
                    {
                      action: "mark_all_week_paid",
                      week_date: selectedWeekDate,
                    },
                    `All swimmers marked paid for ${selectedWeekDate}!`,
                    true
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-seafoam hover:bg-seafoam/90 text-ocean-950 font-black text-[11px] shadow-xs transition-transform active:scale-95 disabled:opacity-50"
              >
                {busyKey === "mark_all_week" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="w-3.5 h-3.5" />
                )}
                <span>Mark All Paid This Week</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeSwimmers.map((sw) => {
                const existing = vault.contributions.find(
                  (c) => c.week_date === selectedWeekDate && c.swimmer_id === sw.id
                );
                const attStatus =
                  existing?.attendance_status &&
                  existing.attendance_status !== "not_marked"
                    ? existing.attendance_status
                    : getSwimmerAttendanceForDate(sw.id, selectedWeekDate);

                const calculated = computeSwimmerWeeklyDue({
                  rules: vault.rules,
                  attendanceStatus: attStatus,
                  currentStreak: sw.attendance_stats?.currentStreak || 0,
                });

                const baseAmt = existing ? existing.base_amount : calculated.baseAmount;
                const penAmt = existing
                  ? existing.penalty_amount
                  : calculated.penaltyAmount;
                const penReason = existing
                  ? existing.penalty_reason
                  : calculated.penaltyReason;
                const totalAmt = existing
                  ? existing.total_amount
                  : calculated.totalAmount;
                const isPaid = Boolean(existing?.is_paid);
                const wallet = vault.wallets[sw.id];
                const prepaidBal = wallet?.balance || 0;
                const canAutoPrepaid =
                  !isPaid &&
                  vault.rules.enable_prepaid_wallet &&
                  prepaidBal >= totalAmt &&
                  totalAmt > 0;
                const rowBusy = busyKey === `wk:${selectedWeekDate}:${sw.id}`;
                const displayName = sw.nickname
                  ? `${sw.full_name} ("${sw.nickname}")`
                  : sw.full_name;

                return (
                  <div
                    key={sw.id}
                    className={cn(
                      "p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs transition-all",
                      isPaid
                        ? "bg-seafoam/10 border-seafoam/35"
                        : "bg-secondary/30 border-border/80"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SwimmerAvatar
                        name={sw.full_name}
                        nickname={sw.nickname}
                        avatarUrl={sw.avatar_url}
                        avatarColor={sw.avatar_color}
                        size="sm"
                        onClick={
                          onSelectSwimmer ? () => onSelectSwimmer(sw.id) : undefined
                        }
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate flex items-center gap-1.5">
                          <span>{displayName}</span>
                          {currentSwimmer?.id === sw.id && (
                            <span className="text-[9px] uppercase font-extrabold px-1.5 py-0.5 rounded-full bg-aqua/20 text-aqua">
                              You
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                          <span className="font-mono font-black text-aqua">
                            {formatLkr(totalAmt)}
                          </span>
                          {penAmt > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold">
                              {baseAmt} + {penAmt}{" "}
                              {penReason === "polla_tax" ? "Polla Jar 🌴" : "Late Jar ⏰"}
                            </span>
                          )}
                          {penReason === "streak_waiver" && (
                            <span className="px-1.5 py-0.2 rounded bg-seafoam/20 text-seafoam font-bold">
                              🔥 Streak Reward (Free!)
                            </span>
                          )}
                          {isPaid && existing?.paid_via === "prepaid_wallet" && (
                            <span className="px-1.5 py-0.2 rounded bg-aqua/20 text-aqua font-bold">
                              ⚡ Prepaid Pass
                            </span>
                          )}
                          {!isPaid && canAutoPrepaid && (
                            <span className="text-seafoam font-semibold">
                              (⚡ {formatLkr(prepaidBal)} prepaid ready)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() =>
                        postFundAction(
                          `wk:${selectedWeekDate}:${sw.id}`,
                          {
                            action: "record_weekly",
                            week_date: selectedWeekDate,
                            swimmer_id: sw.id,
                            is_paid: !isPaid,
                            attendance_status: attStatus,
                          },
                          !isPaid
                            ? `Recorded ${formatLkr(totalAmt)} for ${
                                sw.nickname || sw.full_name
                              }!`
                            : "Marked back as unpaid."
                        )
                      }
                      className={cn(
                        "px-3 py-1.5 rounded-xl font-extrabold text-[11px] inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95",
                        isPaid
                          ? "bg-seafoam/20 text-seafoam border border-seafoam/40"
                          : canAutoPrepaid
                          ? "bg-aqua text-ocean-950 shadow-xs"
                          : "bg-card hover:bg-secondary border border-border text-foreground"
                      )}
                    >
                      {rowBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPaid ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Paid ✓</span>
                        </>
                      ) : canAutoPrepaid ? (
                        <>
                          <Zap className="w-3.5 h-3.5" />
                          <span>Use Prepaid</span>
                        </>
                      ) : (
                        <>
                          <Coins className="w-3.5 h-3.5 text-aqua" />
                          <span>Mark Paid</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: PREPAID PASS WALLETS & SQUAD CONTRIBUTION LEADERBOARD */}
        {activeTab === "prepaid" && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-2xl bg-aqua/10 border border-aqua/25 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="font-extrabold text-foreground flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-aqua" />
                  <span>Prepaid Pass Shortcut (No Weekly Small-Note Hassle!)</span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Hand over <strong>LKR 400</strong> (4 weeks) or{" "}
                  <strong>LKR 500</strong> (5 weeks) once — your weekly{" "}
                  {vault.rules.weekly_base_amount} deducts automatically!
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeSwimmers.map((sw) => {
                const wallet = vault.wallets[sw.id];
                const balance = wallet?.balance || 0;
                const weeksCovered =
                  vault.rules.weekly_base_amount > 0
                    ? Math.floor(balance / vault.rules.weekly_base_amount)
                    : 0;
                const contrib = swimmerContributionStats.get(sw.id) || {
                  paidTotal: 0,
                  weeksPaid: 0,
                  pollaJarPaid: 0,
                };
                const displayName = sw.nickname
                  ? `${sw.full_name} ("${sw.nickname}")`
                  : sw.full_name;

                return (
                  <div
                    key={sw.id}
                    className="p-3.5 rounded-2xl border border-border/80 bg-secondary/30 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SwimmerAvatar
                        name={sw.full_name}
                        nickname={sw.nickname}
                        avatarUrl={sw.avatar_url}
                        avatarColor={sw.avatar_color}
                        size="sm"
                        onClick={
                          onSelectSwimmer ? () => onSelectSwimmer(sw.id) : undefined
                        }
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate">
                          {displayName}
                        </div>
                        <div className="text-[10px] text-muted-foreground flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span>
                            Contributed:{" "}
                            <strong className="text-seafoam font-mono">
                              {formatLkr(contrib.paidTotal)}
                            </strong>{" "}
                            ({contrib.weeksPaid} wk{contrib.weeksPaid === 1 ? "" : "s"})
                          </span>
                          {contrib.pollaJarPaid > 0 && (
                            <span className="text-amber-300 font-mono">
                              &bull; +{contrib.pollaJarPaid} Polla Jar
                            </span>
                          )}
                        </div>
                        <div className="mt-1">
                          {balance > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-aqua/15 border border-aqua/35 text-aqua text-[10px] font-extrabold">
                              <Zap className="w-2.5 h-2.5" />
                              <span>
                                Prepaid: {formatLkr(balance)} ({weeksCovered} wk
                                {weeksCovered === 1 ? "" : "s"} covered)
                              </span>
                            </span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">
                              No prepaid credit &bull; Pays weekly
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setTopupSwimmer(sw);
                        setTopupAmount(String(vault.rules.weekly_base_amount * 4));
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-aqua/15 hover:bg-aqua/25 border border-aqua/40 text-aqua font-extrabold text-[10px] shrink-0 transition-transform active:scale-95"
                    >
                      + Top Up
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ADD / EDIT TARGET GOAL MODAL (Set Name + Set Price in LKR) */}
      {showTargetModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setShowTargetModal(false)}
        >
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-aqua/15 border border-aqua/35 text-aqua flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground">
                    {editingTarget ? "Edit Squad Target" : "Set New Squad Fund Target"}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Set the target name and price — SwimTrack alerts everyone when achieved!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1-Tap Quick Idea Presets */}
            {!editingTarget && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  Quick Target Ideas (Tap to autofill or type your own below)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TARGET_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setTargetEmoji(p.emoji);
                        setTargetName(p.name);
                        setTargetPrice(String(p.price));
                      }}
                      className="px-2.5 py-1 rounded-xl border border-border bg-secondary/40 hover:bg-secondary hover:border-aqua/40 text-[10px] font-bold text-foreground transition-colors text-left"
                    >
                      {p.emoji} {p.name} ({formatLkr(p.price)})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveTarget} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-muted-foreground">
                  Icon / Emoji
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setTargetEmoji(em)}
                      className={cn(
                        "w-8 h-8 rounded-xl border text-base flex items-center justify-center transition-all",
                        targetEmoji === em
                          ? "bg-aqua/20 border-aqua ring-1 ring-aqua/40"
                          : "bg-secondary/40 border-border"
                      )}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-muted-foreground">
                  Target Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  placeholder="e.g. Post-Swim Breakfast / Custom Squad Swim Caps"
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-secondary/40 text-foreground font-bold"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-muted-foreground">
                  Target Price (LKR) *
                </label>
                <input
                  type="number"
                  required
                  min="50"
                  max="10000000"
                  step="50"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  placeholder="e.g. 3000"
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-secondary/40 text-aqua font-mono font-black text-sm"
                />
                {Number(targetPrice) > 0 && (
                  <p className="text-[10px] text-muted-foreground pt-0.5">
                    {summary.availableBalance >= Number(targetPrice) ? (
                      <span className="text-seafoam font-bold">
                        🎉 Already 100% covered by your current{" "}
                        {formatLkr(summary.availableBalance)} Vault Balance!
                      </span>
                    ) : (
                      <span>
                        At {formatLkr(summary.expectedWeeklyInflow)}/week across{" "}
                        {activeSwimmers.length} swimmers, this target will unlock in
                        ~
                        {Math.max(
                          1,
                          Math.ceil(
                            (Number(targetPrice) - summary.availableBalance) /
                              summary.expectedWeeklyInflow
                          )
                        )}{" "}
                        weeks.
                      </span>
                    )}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-muted-foreground">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={targetNotes}
                  onChange={(e) => setTargetNotes(e.target.value)}
                  placeholder="e.g. Unlocks for all active squad members on Saturday!"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-secondary/40 text-foreground"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowTargetModal(false)}
                  className="px-4 py-2 rounded-xl text-muted-foreground hover:text-foreground font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "save_target"}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-aqua to-seafoam text-ocean-950 font-black inline-flex items-center gap-1.5 shadow-sm"
                >
                  {busyKey === "save_target" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{editingTarget ? "Update Target" : "Save Target"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COLLECTION MODELS & RULES MODAL (Switch Between Model A, Model B, or All Combined!) */}
      {showRulesModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setShowRulesModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-aqua/15 border border-aqua/35 text-aqua flex items-center justify-center">
                  <Settings2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-foreground">
                    Squad Fund Collection Models &amp; Rules
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Choose flat weekly, Polla Jar bonus, or All Models Combined
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRules} className="space-y-4 text-xs">
              <div className="space-y-2">
                {(Object.keys(MODEL_META) as SquadFundModelId[]).map((mKey) => {
                  const meta = MODEL_META[mKey];
                  const isSelected = ruleModel === mKey;
                  return (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => {
                        setRuleModel(mKey);
                        if (mKey === "all_models_combined") {
                          setRulePrepaid(true);
                        }
                      }}
                      className={cn(
                        "w-full p-3.5 rounded-2xl border text-left space-y-1 transition-all",
                        isSelected
                          ? "bg-aqua/15 border-aqua ring-1 ring-aqua/40"
                          : "bg-secondary/35 border-border hover:border-aqua/40"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-foreground">
                          {meta.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-card border border-border text-aqua">
                          {meta.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {meta.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground">
                    Weekly Base (LKR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={ruleBase}
                    onChange={(e) => setRuleBase(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-secondary/40 font-mono font-black text-aqua"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground">
                    Late Tax (+LKR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    disabled={ruleModel === "flat_weekly"}
                    value={ruleLate}
                    onChange={(e) => setRuleLate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-secondary/40 font-mono font-bold text-amber-300 disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground">
                    Polla Tax (+LKR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    disabled={ruleModel === "flat_weekly"}
                    value={rulePolla}
                    onChange={(e) => setRulePolla(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-secondary/40 font-mono font-bold text-coral disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rulePrepaid}
                    onChange={(e) => setRulePrepaid(e.target.checked)}
                    className="rounded border-border text-aqua focus:ring-aqua"
                  />
                  <span className="text-[11px] font-semibold text-foreground">
                    Enable Prepaid Pass Wallet (Top up 400/500 once, auto-deduct 100/week)
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleStreak}
                    onChange={(e) => setRuleStreak(e.target.checked)}
                    className="rounded border-border text-aqua focus:ring-aqua"
                  />
                  <span className="text-[11px] font-semibold text-foreground">
                    Enable 5+ On-Time Streak Reward (Waives weekly base when on a 5+ streak)
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowRulesModal(false)}
                  className="px-4 py-2 rounded-xl text-muted-foreground hover:text-foreground font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "save_rules"}
                  className="px-4 py-2.5 rounded-xl bg-aqua hover:bg-aqua-hover text-ocean-950 font-black"
                >
                  Save Model &amp; Rules
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PREPAID WALLET TOP-UP MODAL */}
      {topupSwimmer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setTopupSwimmer(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-border bg-card shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-border">
              <div>
                <h3 className="text-sm font-black text-foreground">
                  Top Up Prepaid Pass ⚡
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  {topupSwimmer.full_name}
                  {topupSwimmer.nickname ? ` ("${topupSwimmer.nickname}")` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTopupSwimmer(null)}
                className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTopUpSubmit} className="space-y-3.5 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "4 Weeks (400)", val: vault.rules.weekly_base_amount * 4 },
                  { label: "5 Weeks (500)", val: vault.rules.weekly_base_amount * 5 },
                  { label: "10 Weeks (1,000)", val: vault.rules.weekly_base_amount * 10 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setTopupAmount(String(preset.val))}
                    className={cn(
                      "px-2.5 py-1.5 rounded-xl border text-[11px] font-bold",
                      Number(topupAmount) === preset.val
                        ? "bg-aqua/15 border-aqua text-aqua"
                        : "bg-secondary/40 border-border text-muted-foreground"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-muted-foreground">
                  Prepaid Amount (LKR)
                </label>
                <input
                  type="number"
                  required
                  step="50"
                  value={topupAmount}
                  onChange={(e) => setTopupAmount(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-secondary/40 font-mono font-black text-aqua text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setTopupSwimmer(null)}
                  className="px-3.5 py-2 rounded-xl text-muted-foreground hover:text-foreground font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `topup:${topupSwimmer.id}`}
                  className="px-4 py-2 rounded-xl bg-aqua text-ocean-950 font-black"
                >
                  Add Prepaid Credit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
