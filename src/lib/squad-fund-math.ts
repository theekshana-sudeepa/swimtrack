import type {
  AttendanceStatus,
  SquadFundPenaltyReason,
  SquadFundRules,
  SquadFundTarget,
  SquadFundVaultState,
} from "@/types/database";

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
