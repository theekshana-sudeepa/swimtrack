import crypto from "crypto";
import { DataStore } from "./data-store";
import { SupabaseDB } from "./supabase-db";
import { sanitizeString } from "./security";
import { isValidMemoryDate, type MemoryActor } from "./memories-service";
import type {
  AttendanceStatus,
  SquadFundActivityLog,
  SquadFundContribution,
  SquadFundModelId,
  SquadFundPenaltyReason,
  SquadFundPrepaidWallet,
  SquadFundRules,
  SquadFundTarget,
  SquadFundVaultState,
  Swimmer,
} from "@/types/database";

export const SQUAD_FUND_SETTING_KEY = "squad_fund_vault";

export const DEFAULT_SQUAD_FUND_RULES: SquadFundRules = {
  model: "all_models_combined",
  currency: "LKR",
  weekly_base_amount: 100,
  late_tax_amount: 50,
  polla_tax_amount: 100,
  enable_prepaid_wallet: true,
  enable_streak_discount: false,
  streak_discount_threshold: 5,
};

export const DEFAULT_SQUAD_FUND_TARGETS: Omit<SquadFundTarget, "id" | "created_at">[] = [
  {
    name: "Post-Swim Thambili & Breakfast Feast",
    target_amount: 2500,
    emoji: "🥥",
    notes: "King coconut + short-eats & coffee run for the whole squad after Saturday swim",
    is_redeemed: false,
    voter_swimmer_ids: [],
  },
  {
    name: "Free Pool Entry Saturday (All Tickets Covered)",
    target_amount: 4000,
    emoji: "🎟️",
    notes: "The Squad Vault pays everyone's pool entry ticket for the session",
    is_redeemed: false,
    voter_swimmer_ids: [],
  },
  {
    name: "Custom SwimTrack Squad Silicone Swim Caps",
    target_amount: 7500,
    emoji: "🧢",
    notes: "Matching squad swim caps printed with nickname badges",
    is_redeemed: false,
    voter_swimmer_ids: [],
  },
  {
    name: "Down-South Ocean & Reef Swim Road Trip",
    target_amount: 15000,
    emoji: "🏖️",
    notes: "Fuel + beachside breakfast fund for a squad open-water morning trip",
    is_redeemed: false,
    voter_swimmer_ids: [],
  },
];

export interface EvaluatedFundTarget extends SquadFundTarget {
  /** True when current available balance >= target_amount (or already redeemed). */
  isAchieved: boolean;
  /** Progress percentage toward target_amount (0..100). */
  progressPct: number;
  /** Remaining LKR needed to unlock this target (0 when achieved). */
  remainingAmount: number;
  /** Estimated weeks left based on active squad size * weekly_base_amount. */
  estimatedWeeksLeft: number;
  /** Number of squad votes. */
  voteCount: number;
}

export interface SquadFundSummary {
  totalCollected: number;
  baseDuesCollected: number;
  pollaAndLateJarCollected: number;
  customBoostsCollected: number;
  totalRedeemed: number;
  availableBalance: number;
  totalPendingDues: number;
  totalPrepaidFloat: number;
  achievedTargetsCount: number;
  activeTargetsCount: number;
  redeemedTargetsCount: number;
  expectedWeeklyInflow: number;
}

function buildInitialVaultState(): SquadFundVaultState {
  const nowIso = new Date().toISOString();
  return {
    rules: { ...DEFAULT_SQUAD_FUND_RULES },
    targets: DEFAULT_SQUAD_FUND_TARGETS.map((t, idx) => ({
      ...t,
      id: `fund-target-${idx + 1}`,
      created_at: nowIso,
    })),
    contributions: [],
    wallets: {},
    activities: [],
    updated_at: nowIso,
  };
}

/**
 * Reads and normalizes the Squad Fund Vault state from `DataStore.getAppSettings()["squad_fund_vault"]`.
 */
export function getSquadFundVault(): SquadFundVaultState {
  const settings = DataStore.getAppSettings();
  const raw = settings[SQUAD_FUND_SETTING_KEY]?.value as Partial<SquadFundVaultState> | undefined;
  if (!raw || typeof raw !== "object") {
    const initial = buildInitialVaultState();
    DataStore.updateAppSetting(
      SQUAD_FUND_SETTING_KEY,
      initial as unknown as Record<string, unknown>
    );
    return initial;
  }

  const rules: SquadFundRules = {
    model:
      raw.rules?.model === "flat_weekly" ||
      raw.rules?.model === "polla_jar_plus" ||
      raw.rules?.model === "all_models_combined"
        ? raw.rules.model
        : DEFAULT_SQUAD_FUND_RULES.model,
    currency:
      typeof raw.rules?.currency === "string" && raw.rules.currency.trim()
        ? raw.rules.currency.trim().toUpperCase()
        : "LKR",
    weekly_base_amount:
      typeof raw.rules?.weekly_base_amount === "number" &&
      Number.isFinite(raw.rules.weekly_base_amount) &&
      raw.rules.weekly_base_amount >= 0
        ? raw.rules.weekly_base_amount
        : 100,
    late_tax_amount:
      typeof raw.rules?.late_tax_amount === "number" &&
      Number.isFinite(raw.rules.late_tax_amount) &&
      raw.rules.late_tax_amount >= 0
        ? raw.rules.late_tax_amount
        : 50,
    polla_tax_amount:
      typeof raw.rules?.polla_tax_amount === "number" &&
      Number.isFinite(raw.rules.polla_tax_amount) &&
      raw.rules.polla_tax_amount >= 0
        ? raw.rules.polla_tax_amount
        : 100,
    enable_prepaid_wallet:
      typeof raw.rules?.enable_prepaid_wallet === "boolean"
        ? raw.rules.enable_prepaid_wallet
        : true,
    enable_streak_discount:
      typeof raw.rules?.enable_streak_discount === "boolean"
        ? raw.rules.enable_streak_discount
        : false,
    streak_discount_threshold:
      typeof raw.rules?.streak_discount_threshold === "number" &&
      raw.rules.streak_discount_threshold >= 2
        ? raw.rules.streak_discount_threshold
        : 5,
  };

  const targets: SquadFundTarget[] = Array.isArray(raw.targets)
    ? raw.targets.map((t) => ({
        id: String(t.id || crypto.randomUUID()),
        name: String(t.name || "Squad Target"),
        target_amount: Math.max(1, Number(t.target_amount) || 1000),
        emoji: String(t.emoji || "🎯"),
        notes: t.notes ? String(t.notes) : null,
        is_redeemed: Boolean(t.is_redeemed),
        redeemed_at: t.redeemed_at || null,
        redeemed_amount:
          typeof t.redeemed_amount === "number" ? t.redeemed_amount : null,
        redeemed_by: t.redeemed_by || null,
        voter_swimmer_ids: Array.isArray(t.voter_swimmer_ids)
          ? t.voter_swimmer_ids.map(String)
          : [],
        created_at: String(t.created_at || new Date().toISOString()),
      }))
    : [];

  const contributions: SquadFundContribution[] = Array.isArray(raw.contributions)
    ? raw.contributions.map((c) => ({
        id: String(c.id || crypto.randomUUID()),
        week_date: String(c.week_date || ""),
        swimmer_id: String(c.swimmer_id || ""),
        swimmer_name: String(c.swimmer_name || "Swimmer"),
        attendance_status: c.attendance_status || "not_marked",
        base_amount: Number(c.base_amount) || 0,
        penalty_amount: Number(c.penalty_amount) || 0,
        penalty_reason: (c.penalty_reason as SquadFundPenaltyReason) || "none",
        total_amount: Number(c.total_amount) || 0,
        is_paid: Boolean(c.is_paid),
        paid_via: c.paid_via || null,
        paid_at: c.paid_at || null,
        marked_by: c.marked_by || null,
      }))
    : [];

  const wallets: Record<string, SquadFundPrepaidWallet> =
    raw.wallets && typeof raw.wallets === "object" ? { ...raw.wallets } : {};

  const activities: SquadFundActivityLog[] = Array.isArray(raw.activities)
    ? raw.activities.slice(0, 60)
    : [];

  return {
    rules,
    targets,
    contributions,
    wallets,
    activities,
    updated_at: String(raw.updated_at || new Date().toISOString()),
  };
}

/**
 * Persists the Squad Fund Vault state to both in-memory DataStore and Supabase `app_settings`.
 */
export async function saveSquadFundVault(
  state: SquadFundVaultState
): Promise<SquadFundVaultState> {
  const next: SquadFundVaultState = {
    ...state,
    updated_at: new Date().toISOString(),
  };
  DataStore.updateAppSetting(
    SQUAD_FUND_SETTING_KEY,
    next as unknown as Record<string, unknown>
  );
  await SupabaseDB.upsertAppSetting(
    SQUAD_FUND_SETTING_KEY,
    next as unknown as Record<string, unknown>
  );
  return next;
}

/**
 * Computes a swimmer's due for a given week based on the active Squad Fund Model,
 * their attendance status on that date, and their active streak.
 */
export function computeSwimmerWeeklyDue(params: {
  rules: SquadFundRules;
  attendanceStatus?: AttendanceStatus | null;
  currentStreak?: number;
}): {
  baseAmount: number;
  penaltyAmount: number;
  penaltyReason: SquadFundPenaltyReason;
  totalAmount: number;
} {
  const { rules, attendanceStatus = "not_marked", currentStreak = 0 } = params;
  const usesPollaJar =
    rules.model === "polla_jar_plus" || rules.model === "all_models_combined";

  // Check optional streak waiver on on-time attendance
  if (
    rules.enable_streak_discount &&
    attendanceStatus === "present" &&
    currentStreak >= rules.streak_discount_threshold
  ) {
    return {
      baseAmount: 0,
      penaltyAmount: 0,
      penaltyReason: "streak_waiver",
      totalAmount: 0,
    };
  }

  const baseAmount = Math.max(0, rules.weekly_base_amount);
  let penaltyAmount = 0;
  let penaltyReason: SquadFundPenaltyReason = "none";

  if (usesPollaJar) {
    if (attendanceStatus === "late" && rules.late_tax_amount > 0) {
      penaltyAmount = rules.late_tax_amount;
      penaltyReason = "late_tax";
    } else if (attendanceStatus === "absent" && rules.polla_tax_amount > 0) {
      penaltyAmount = rules.polla_tax_amount;
      penaltyReason = "polla_tax";
    }
  }

  return {
    baseAmount,
    penaltyAmount,
    penaltyReason,
    totalAmount: Number((baseAmount + penaltyAmount).toFixed(2)),
  };
}

/**
 * Evaluates all Squad Fund Targets against the live vault balance so the UI shows
 * which targets are ACHIEVED (ready to unlock!), in-progress, or already redeemed.
 */
export function evaluateSquadFundVault(
  vault: SquadFundVaultState,
  activeSwimmersCount = 5
): {
  summary: SquadFundSummary;
  evaluatedTargets: EvaluatedFundTarget[];
} {
  let baseDuesCollected = 0;
  let pollaAndLateJarCollected = 0;
  let totalPendingDues = 0;

  for (const c of vault.contributions) {
    if (c.is_paid) {
      baseDuesCollected += c.base_amount;
      pollaAndLateJarCollected += c.penalty_amount;
    } else {
      totalPendingDues += c.total_amount;
    }
  }

  const customBoostsCollected = vault.activities
    .filter((a) => a.type === "custom_boost")
    .reduce((sum, a) => sum + (Number(a.amount) || 0), 0);

  const totalCollected = Number(
    (baseDuesCollected + pollaAndLateJarCollected + customBoostsCollected).toFixed(2)
  );

  const totalRedeemed = Number(
    vault.targets
      .filter((t) => t.is_redeemed)
      .reduce((sum, t) => sum + (t.redeemed_amount ?? t.target_amount), 0)
      .toFixed(2)
  );

  const availableBalance = Number(Math.max(0, totalCollected - totalRedeemed).toFixed(2));

  const totalPrepaidFloat = Number(
    Object.values(vault.wallets)
      .reduce((sum, w) => sum + Math.max(0, Number(w.balance) || 0), 0)
      .toFixed(2)
  );

  const safeSwimmerCount = Math.max(1, activeSwimmersCount);
  const expectedWeeklyInflow = Math.max(
    100,
    safeSwimmerCount * Math.max(50, vault.rules.weekly_base_amount)
  );

  const evaluatedTargets: EvaluatedFundTarget[] = vault.targets
    .map((target) => {
      const price = Math.max(1, target.target_amount);
      const isAchieved = target.is_redeemed || availableBalance >= price;
      const progressPct = target.is_redeemed
        ? 100
        : Math.min(100, Math.round((availableBalance / price) * 100));
      const remainingAmount = target.is_redeemed
        ? 0
        : Math.max(0, Number((price - availableBalance).toFixed(2)));
      const estimatedWeeksLeft =
        remainingAmount <= 0
          ? 0
          : Math.max(1, Math.ceil(remainingAmount / expectedWeeklyInflow));

      return {
        ...target,
        isAchieved,
        progressPct,
        remainingAmount,
        estimatedWeeksLeft,
        voteCount: target.voter_swimmer_ids.length,
      };
    })
    .sort((a, b) => {
      // Unredeemed first, sorted by price ascending so lowest milestone unlocks first, then redeemed
      if (a.is_redeemed !== b.is_redeemed) return a.is_redeemed ? 1 : -1;
      return a.target_amount - b.target_amount;
    });

  const achievedTargetsCount = evaluatedTargets.filter(
    (t) => t.isAchieved && !t.is_redeemed
  ).length;
  const activeTargetsCount = evaluatedTargets.filter((t) => !t.is_redeemed).length;
  const redeemedTargetsCount = evaluatedTargets.filter((t) => t.is_redeemed).length;

  return {
    summary: {
      totalCollected,
      baseDuesCollected: Number(baseDuesCollected.toFixed(2)),
      pollaAndLateJarCollected: Number(pollaAndLateJarCollected.toFixed(2)),
      customBoostsCollected: Number(customBoostsCollected.toFixed(2)),
      totalRedeemed,
      availableBalance,
      totalPendingDues: Number(totalPendingDues.toFixed(2)),
      totalPrepaidFloat,
      achievedTargetsCount,
      activeTargetsCount,
      redeemedTargetsCount,
      expectedWeeklyInflow,
    },
    evaluatedTargets,
  };
}

/**
 * Updates the Squad Fund collection model & amounts (flat 100, 100 + Polla Jar, or All Models Combined).
 */
export async function updateSquadFundRules(params: {
  actor: MemoryActor;
  model: SquadFundModelId;
  weeklyBaseAmount: number;
  lateTaxAmount: number;
  pollaTaxAmount: number;
  enablePrepaidWallet: boolean;
  enableStreakDiscount: boolean;
  streakDiscountThreshold?: number;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const vault = getSquadFundVault();
  vault.rules = {
    model:
      params.model === "flat_weekly" ||
      params.model === "polla_jar_plus" ||
      params.model === "all_models_combined"
        ? params.model
        : "all_models_combined",
    currency: "LKR",
    weekly_base_amount: Math.max(0, Math.min(100_000, Number(params.weeklyBaseAmount) || 100)),
    late_tax_amount: Math.max(0, Math.min(50_000, Number(params.lateTaxAmount) ?? 50)),
    polla_tax_amount: Math.max(0, Math.min(50_000, Number(params.pollaTaxAmount) ?? 100)),
    enable_prepaid_wallet: Boolean(params.enablePrepaidWallet),
    enable_streak_discount: Boolean(params.enableStreakDiscount),
    streak_discount_threshold: Math.max(
      2,
      Math.min(30, Number(params.streakDiscountThreshold) || 5)
    ),
  };

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Adds a custom Target Goal (Name + Price in LKR + Emoji + Notes).
 */
export async function addSquadFundTarget(params: {
  actor: MemoryActor;
  name: string;
  targetAmount: number;
  emoji?: string;
  notes?: string | null;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const cleanName = sanitizeString(params.name || "", 120);
  if (!cleanName || cleanName.length < 2) {
    return { ok: false, status: 400, error: "Please enter a target name (e.g. Post-Swim Breakfast)." };
  }
  const price = Number(params.targetAmount);
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
    return { ok: false, status: 400, error: "Please enter a valid target price in LKR." };
  }

  const vault = getSquadFundVault();
  const newTarget: SquadFundTarget = {
    id: crypto.randomUUID(),
    name: cleanName,
    target_amount: Number(price.toFixed(2)),
    emoji: sanitizeString(params.emoji || "🎯", 12) || "🎯",
    notes: sanitizeString(params.notes || "", 240) || null,
    is_redeemed: false,
    voter_swimmer_ids:
      params.actor.role === "swimmer" && params.actor.swimmerId
        ? [params.actor.swimmerId]
        : [],
    created_at: new Date().toISOString(),
  };

  vault.targets.push(newTarget);
  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Edits an existing Target Goal's name, price, emoji, or notes.
 */
export async function updateSquadFundTarget(params: {
  actor: MemoryActor;
  targetId: string;
  name: string;
  targetAmount: number;
  emoji?: string;
  notes?: string | null;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const vault = getSquadFundVault();
  const target = vault.targets.find((t) => t.id === params.targetId);
  if (!target) {
    return { ok: false, status: 404, error: "Target goal not found." };
  }

  const cleanName = sanitizeString(params.name || "", 120);
  const price = Number(params.targetAmount);
  if (!cleanName || cleanName.length < 2 || !Number.isFinite(price) || price <= 0) {
    return { ok: false, status: 400, error: "Please provide a valid target name and price." };
  }

  target.name = cleanName;
  target.target_amount = Number(price.toFixed(2));
  if (params.emoji) target.emoji = sanitizeString(params.emoji, 12) || target.emoji;
  target.notes = sanitizeString(params.notes || "", 240) || null;

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Toggles a swimmer's vote on a Target Goal.
 */
export async function toggleVoteSquadFundTarget(params: {
  actor: MemoryActor;
  targetId: string;
  swimmerId?: string | null;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const voterId =
    params.actor.role === "swimmer"
      ? params.actor.swimmerId
      : params.swimmerId || "coach";
  if (!voterId) {
    return { ok: false, status: 400, error: "Could not identify voter." };
  }

  const vault = getSquadFundVault();
  const target = vault.targets.find((t) => t.id === params.targetId);
  if (!target) {
    return { ok: false, status: 404, error: "Target goal not found." };
  }

  if (target.voter_swimmer_ids.includes(voterId)) {
    target.voter_swimmer_ids = target.voter_swimmer_ids.filter((id) => id !== voterId);
  } else {
    target.voter_swimmer_ids.push(voterId);
  }

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Redeems (unlocks & spends) an achieved Target Goal from the Available Vault Balance,
 * or re-opens it if `redeem` is false.
 */
export async function redeemSquadFundTarget(params: {
  actor: MemoryActor;
  targetId: string;
  redeem: boolean;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const vault = getSquadFundVault();
  const target = vault.targets.find((t) => t.id === params.targetId);
  if (!target) {
    return { ok: false, status: 404, error: "Target goal not found." };
  }

  const nowIso = new Date().toISOString();
  if (params.redeem) {
    target.is_redeemed = true;
    target.redeemed_at = nowIso;
    target.redeemed_amount = target.target_amount;
    target.redeemed_by = params.actor.name;
    vault.activities.unshift({
      id: crypto.randomUUID(),
      type: "target_redeemed",
      title: `Unlocked & Redeemed: ${target.emoji} ${target.name}`,
      amount: -target.target_amount,
      swimmer_name: params.actor.name,
      created_at: nowIso,
    });
  } else {
    target.is_redeemed = false;
    target.redeemed_at = null;
    target.redeemed_amount = null;
    target.redeemed_by = null;
  }

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Deletes a Target Goal from the vault.
 */
export async function deleteSquadFundTarget(params: {
  actor: MemoryActor;
  targetId: string;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const vault = getSquadFundVault();
  vault.targets = vault.targets.filter((t) => t.id !== params.targetId);
  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Tops up (or adjusts) a swimmer's Prepaid Wallet credit (Model C: e.g. Pay 400 or 500 upfront).
 */
export async function topUpSwimmerPrepaidWallet(params: {
  actor: MemoryActor;
  swimmerId: string;
  amount: number;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  const amount = Number(params.amount);
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 500_000) {
    return { ok: false, status: 400, error: "Please enter a valid prepaid amount in LKR." };
  }

  const swimmer = DataStore.getSwimmerById(params.swimmerId);
  if (!swimmer) {
    return { ok: false, status: 404, error: "Swimmer not found." };
  }

  const vault = getSquadFundVault();
  const nowIso = new Date().toISOString();
  const displayName = swimmer.nickname?.trim() || swimmer.full_name;
  const existing = vault.wallets[swimmer.id] || {
    swimmer_id: swimmer.id,
    swimmer_name: displayName,
    balance: 0,
    total_topped_up: 0,
    updated_at: nowIso,
  };

  const nextBalance = Math.max(0, Number((existing.balance + amount).toFixed(2)));
  const nextToppedUp =
    amount > 0
      ? Number((existing.total_topped_up + amount).toFixed(2))
      : existing.total_topped_up;

  vault.wallets[swimmer.id] = {
    swimmer_id: swimmer.id,
    swimmer_name: displayName,
    balance: nextBalance,
    total_topped_up: nextToppedUp,
    updated_at: nowIso,
  };

  vault.activities.unshift({
    id: crypto.randomUUID(),
    type: "prepaid_topup",
    title:
      amount > 0
        ? `Prepaid Pass Top-Up (+LKR ${amount}) for ${displayName}`
        : `Prepaid Pass Adjustment (LKR ${amount}) for ${displayName}`,
    amount,
    swimmer_id: swimmer.id,
    swimmer_name: displayName,
    created_at: nowIso,
  });

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Records or toggles a swimmer's weekly contribution for a specific week/session date.
 * Supports paying via cash/transfer OR auto-deducting from their Prepaid Wallet credit!
 */
export async function recordWeeklyContribution(params: {
  actor: MemoryActor;
  weekDate: string;
  swimmerId: string;
  isPaid: boolean;
  usePrepaidWallet?: boolean;
  customBaseAmount?: number | null;
  customPenaltyAmount?: number | null;
  penaltyReason?: SquadFundPenaltyReason;
  attendanceStatus?: AttendanceStatus;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  if (!isValidMemoryDate(params.weekDate)) {
    return { ok: false, status: 400, error: "Invalid week date (YYYY-MM-DD)." };
  }

  const swimmer = DataStore.getSwimmerById(params.swimmerId);
  if (!swimmer) {
    return { ok: false, status: 404, error: "Swimmer not found." };
  }

  const vault = getSquadFundVault();
  const nowIso = new Date().toISOString();
  const displayName = swimmer.nickname?.trim() || swimmer.full_name;

  // Determine attendance status on that date if not passed explicitly
  let resolvedAttendance: AttendanceStatus = params.attendanceStatus || "not_marked";
  if (resolvedAttendance === "not_marked") {
    const sessOnDate = DataStore.getSessions({ status: "all" }).find(
      (s) => s.date === params.weekDate && s.status !== "cancelled"
    );
    if (sessOnDate) {
      const rec = DataStore.getAllAttendance().find(
        (a) => a.session_id === sessOnDate.id && a.swimmer_id === swimmer.id
      );
      if (rec) {
        resolvedAttendance =
          rec.status === "not_marked" &&
          (sessOnDate.status === "completed" || sessOnDate.is_finalized)
            ? "absent"
            : rec.status;
      } else if (sessOnDate.status === "completed" || sessOnDate.is_finalized) {
        resolvedAttendance = "absent";
      }
    }
  }

  const calculated = computeSwimmerWeeklyDue({
    rules: vault.rules,
    attendanceStatus: resolvedAttendance,
    currentStreak: swimmer.attendance_stats?.currentStreak || 0,
  });

  const baseAmount =
    typeof params.customBaseAmount === "number" && Number.isFinite(params.customBaseAmount)
      ? Math.max(0, params.customBaseAmount)
      : calculated.baseAmount;
  const penaltyAmount =
    typeof params.customPenaltyAmount === "number" && Number.isFinite(params.customPenaltyAmount)
      ? Math.max(0, params.customPenaltyAmount)
      : calculated.penaltyAmount;
  const penaltyReason = params.penaltyReason || calculated.penaltyReason;
  const totalAmount = Number((baseAmount + penaltyAmount).toFixed(2));

  const existingIdx = vault.contributions.findIndex(
    (c) => c.week_date === params.weekDate && c.swimmer_id === swimmer.id
  );
  const prevEntry = existingIdx >= 0 ? vault.contributions[existingIdx] : null;

  // Refund previous prepaid deduction if toggling back to unpaid
  if (prevEntry?.is_paid && !params.isPaid && prevEntry.paid_via === "prepaid_wallet") {
    const w = vault.wallets[swimmer.id];
    if (w) {
      w.balance = Number((w.balance + prevEntry.total_amount).toFixed(2));
      w.updated_at = nowIso;
    }
  }

  let paidVia: SquadFundContribution["paid_via"] = null;
  if (params.isPaid) {
    if (totalAmount === 0 && penaltyReason === "streak_waiver") {
      paidVia = "streak_waiver";
    } else {
      const wallet = vault.wallets[swimmer.id];
      const shouldUsePrepaid =
        params.usePrepaidWallet !== undefined
          ? params.usePrepaidWallet
          : Boolean(
              vault.rules.enable_prepaid_wallet &&
                wallet &&
                wallet.balance >= totalAmount &&
                totalAmount > 0 &&
                !prevEntry?.is_paid
            );

      if (shouldUsePrepaid && wallet && wallet.balance >= totalAmount && totalAmount > 0) {
        if (!prevEntry?.is_paid || prevEntry.paid_via !== "prepaid_wallet") {
          wallet.balance = Number(Math.max(0, wallet.balance - totalAmount).toFixed(2));
          wallet.updated_at = nowIso;
        }
        paidVia = "prepaid_wallet";
      } else {
        paidVia = "cash_transfer";
      }
    }
  }

  const nextEntry: SquadFundContribution = {
    id: prevEntry?.id || crypto.randomUUID(),
    week_date: params.weekDate,
    swimmer_id: swimmer.id,
    swimmer_name: displayName,
    attendance_status: resolvedAttendance,
    base_amount: baseAmount,
    penalty_amount: penaltyAmount,
    penalty_reason: penaltyReason,
    total_amount: totalAmount,
    is_paid: params.isPaid,
    paid_via: paidVia,
    paid_at: params.isPaid ? nowIso : null,
    marked_by: params.isPaid ? params.actor.name : null,
  };

  if (existingIdx >= 0) {
    vault.contributions[existingIdx] = nextEntry;
  } else {
    vault.contributions.unshift(nextEntry);
  }

  if (params.isPaid && !prevEntry?.is_paid) {
    vault.activities.unshift({
      id: crypto.randomUUID(),
      type: "weekly_paid",
      title: `${displayName} contributed LKR ${totalAmount} (${params.weekDate})${
        penaltyAmount > 0
          ? ` [includes +${penaltyAmount} ${
              penaltyReason === "polla_tax" ? "Polla Jar" : "Late Jar"
            }]`
          : ""
      }${paidVia === "prepaid_wallet" ? " via Prepaid Pass ⚡" : ""}`,
      amount: totalAmount,
      swimmer_id: swimmer.id,
      swimmer_name: displayName,
      created_at: nowIso,
    });
  }

  const saved = await saveSquadFundVault(vault);
  return { ok: true, vault: saved };
}

/**
 * Marks ALL active swimmers as paid for a given week date in one click
 * (automatically using Prepaid Wallet credit for swimmers who have enough prepaid balance!).
 */
export async function markAllSwimmersPaidForWeek(params: {
  actor: MemoryActor;
  weekDate: string;
}): Promise<{ ok: true; vault: SquadFundVaultState } | { ok: false; status: number; error: string }> {
  if (!isValidMemoryDate(params.weekDate)) {
    return { ok: false, status: 400, error: "Invalid week date (YYYY-MM-DD)." };
  }

  const activeSwimmers: Swimmer[] = DataStore.getSwimmers({ status: "active" });
  let latestVault = getSquadFundVault();
  for (const sw of activeSwimmers) {
    const res = await recordWeeklyContribution({
      actor: params.actor,
      weekDate: params.weekDate,
      swimmerId: sw.id,
      isPaid: true,
    });
    if (res.ok) {
      latestVault = res.vault;
    }
  }
  return { ok: true, vault: latestVault };
}
