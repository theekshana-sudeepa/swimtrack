import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { DataStore } from "@/lib/data-store";
import { resolveMemoryActor } from "@/lib/memories-service";
import {
  getSquadFundVault,
  updateSquadFundRules,
  addSquadFundTarget,
  updateSquadFundTarget,
  toggleVoteSquadFundTarget,
  redeemSquadFundTarget,
  deleteSquadFundTarget,
  topUpSwimmerPrepaidWallet,
  recordWeeklyContribution,
  markAllSwimmersPaidForWeek,
} from "@/lib/squad-fund-service";
import type {
  AttendanceStatus,
  SquadFundModelId,
  SquadFundPenaltyReason,
} from "@/types/database";

export const dynamic = "force-dynamic";

/**
 * GET /api/squad-fund
 * Returns the live Squad Fund Vault state (rules, targets, contributions, prepaid wallets, activity log).
 */
export async function GET(request: NextRequest) {
  await DataStore.syncFromSupabase({ maxAgeMs: 10_000 });
  const tokenHint = request.nextUrl.searchParams.get("token");
  const actor = await resolveMemoryActor(tokenHint);
  if (!actor) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const vault = getSquadFundVault();
  return NextResponse.json(
    { success: true, vault },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * POST /api/squad-fund
 * Performs an action on the Squad Fund Vault:
 * - `update_rules`: Switch model (flat_weekly, polla_jar_plus, all_models_combined) & amounts
 * - `add_target`: Add a custom Target Goal (Name + Price in LKR + Emoji)
 * - `update_target`: Edit a Target Goal's name or price
 * - `vote_target`: Toggle swimmer vote on a target
 * - `redeem_target`: Mark an achieved target as redeemed/unlocked
 * - `delete_target`: Delete a target goal
 * - `topup_prepaid`: Add Prepaid Wallet credit for a swimmer
 * - `record_weekly`: Toggle a swimmer's weekly contribution (cash/transfer or prepaid wallet)
 * - `mark_all_week_paid`: Mark all active swimmers paid for the selected week
 */
export async function POST(request: NextRequest) {
  await DataStore.syncFromSupabase({ maxAgeMs: 10_000 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const tokenHint = typeof body.swimmer_token === "string" ? body.swimmer_token : null;
  const actor = await resolveMemoryActor(tokenHint);
  if (!actor) {
    return NextResponse.json(
      { success: false, needsLogin: true, error: "Please sign in with your PIN first." },
      { status: 401 }
    );
  }

  const action = String(body.action || "");

  let result:
    | { ok: true; vault: ReturnType<typeof getSquadFundVault> }
    | { ok: false; status: number; error: string };

  switch (action) {
    case "update_rules":
      result = await updateSquadFundRules({
        actor,
        model: (body.model as SquadFundModelId) || "all_models_combined",
        weeklyBaseAmount: Number(body.weekly_base_amount ?? 100),
        lateTaxAmount: Number(body.late_tax_amount ?? 50),
        pollaTaxAmount: Number(body.polla_tax_amount ?? 100),
        enablePrepaidWallet: Boolean(body.enable_prepaid_wallet ?? true),
        enableStreakDiscount: Boolean(body.enable_streak_discount ?? false),
        streakDiscountThreshold: Number(body.streak_discount_threshold ?? 5),
      });
      break;

    case "add_target":
      result = await addSquadFundTarget({
        actor,
        name: String(body.name || ""),
        targetAmount: Number(body.target_amount),
        emoji: typeof body.emoji === "string" ? body.emoji : "🎯",
        notes: typeof body.notes === "string" ? body.notes : null,
      });
      break;

    case "update_target":
      result = await updateSquadFundTarget({
        actor,
        targetId: String(body.target_id || ""),
        name: String(body.name || ""),
        targetAmount: Number(body.target_amount),
        emoji: typeof body.emoji === "string" ? body.emoji : undefined,
        notes: typeof body.notes === "string" ? body.notes : null,
      });
      break;

    case "vote_target":
      result = await toggleVoteSquadFundTarget({
        actor,
        targetId: String(body.target_id || ""),
        swimmerId: typeof body.swimmer_id === "string" ? body.swimmer_id : null,
      });
      break;

    case "redeem_target":
      result = await redeemSquadFundTarget({
        actor,
        targetId: String(body.target_id || ""),
        redeem: Boolean(body.redeem ?? true),
      });
      break;

    case "delete_target":
      result = await deleteSquadFundTarget({
        actor,
        targetId: String(body.target_id || ""),
      });
      break;

    case "topup_prepaid":
      result = await topUpSwimmerPrepaidWallet({
        actor,
        swimmerId: String(body.swimmer_id || ""),
        amount: Number(body.amount),
      });
      break;

    case "record_weekly":
      result = await recordWeeklyContribution({
        actor,
        weekDate: String(body.week_date || ""),
        swimmerId: String(body.swimmer_id || ""),
        isPaid: Boolean(body.is_paid),
        usePrepaidWallet:
          typeof body.use_prepaid_wallet === "boolean"
            ? body.use_prepaid_wallet
            : undefined,
        customBaseAmount:
          body.custom_base_amount !== undefined && body.custom_base_amount !== null
            ? Number(body.custom_base_amount)
            : null,
        customPenaltyAmount:
          body.custom_penalty_amount !== undefined && body.custom_penalty_amount !== null
            ? Number(body.custom_penalty_amount)
            : null,
        penaltyReason: (body.penalty_reason as SquadFundPenaltyReason) || undefined,
        attendanceStatus: (body.attendance_status as AttendanceStatus) || undefined,
      });
      break;

    case "mark_all_week_paid":
      result = await markAllSwimmersPaidForWeek({
        actor,
        weekDate: String(body.week_date || ""),
      });
      break;

    default:
      return NextResponse.json(
        { success: false, error: `Unknown squad fund action: ${action}` },
        { status: 400 }
      );
  }

  if (!result.ok) {
    return NextResponse.json(
      { success: false, error: result.error },
      { status: result.status }
    );
  }

  revalidatePath("/splits");
  revalidatePath("/portal");
  if (actor.swimmerToken) revalidatePath(`/portal/${actor.swimmerToken}`);

  return NextResponse.json({ success: true, vault: result.vault });
}
