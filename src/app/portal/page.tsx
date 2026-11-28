import * as React from "react";
import { cookies } from "next/headers";
import { DataStore } from "@/lib/data-store";
import { SWIMMER_COOKIE_NAME } from "@/lib/auth";
import { rankSquadLeaderboard } from "@/lib/squad-ranks";
import {
  SwimmerPortalLoginClient,
  PortalSquadMember,
  RememberedSwimmer,
} from "@/components/portal/swimmer-portal-login-client";

export const dynamic = "force-dynamic";

export default async function SwimmerPortalEntryPage({
  searchParams,
}: {
  searchParams?: Promise<{ swimmer?: string }>;
}) {
  await DataStore.syncFromSupabase({ maxAgeMs: 10_000 });
  const resolvedParams = searchParams ? await searchParams : undefined;
  const preselectedSwimmerId = resolvedParams?.swimmer || null;

  const activeSwimmers = DataStore.getSwimmers({ status: "active" });
  const rankedList = rankSquadLeaderboard(activeSwimmers);
  const rankById = new Map(rankedList.map((r) => [r.swimmer.id, r]));

  // Read device persistent cookie
  const cookieStore = await cookies();
  const savedToken = cookieStore.get(SWIMMER_COOKIE_NAME)?.value;

  let rememberedSwimmer: RememberedSwimmer | null = null;
  if (savedToken) {
    const swimmer = DataStore.getSwimmerByToken(savedToken);
    if (swimmer && swimmer.status === "active") {
      const r = rankById.get(swimmer.id);
      rememberedSwimmer = {
        id: swimmer.id,
        full_name: swimmer.full_name,
        nickname: swimmer.nickname || null,
        avatar_color: swimmer.avatar_color || "ocean",
        avatar_url: swimmer.avatar_url || null,
        token: savedToken,
        rank: r?.rank ?? null,
        isTied: r?.isTied ?? false,
        points: r?.points.points ?? 0,
        streak: swimmer.attendance_stats?.currentStreak ?? 0,
        personaTitle: r?.squadRank.title ?? "Eager Cadet",
        personaEmoji: r?.squadRank.emoji ?? "🏊",
        personaPillClass: r?.squadRank.colorScheme.pillBg ?? "",
      };
    }
  }

  // Get all active squad members for the pass selector
  const squadMembers: PortalSquadMember[] = activeSwimmers.map((s) => {
    const r = rankById.get(s.id);
    return {
      id: s.id,
      full_name: s.full_name,
      nickname: s.nickname || null,
      avatar_color: s.avatar_color || "ocean",
      avatar_url: s.avatar_url || null,
      hasPin: DataStore.hasSwimmerPin(s.id),
      rank: r?.rank ?? null,
      isTied: r?.isTied ?? false,
      points: r?.points.points ?? 0,
      streak: s.attendance_stats?.currentStreak ?? 0,
      personaTitle: r?.squadRank.title ?? "Eager Cadet",
      personaEmoji: r?.squadRank.emoji ?? "🏊",
      personaPillClass: r?.squadRank.colorScheme.pillBg ?? "",
    };
  });

  return (
    <SwimmerPortalLoginClient
      initialMembers={squadMembers}
      rememberedSwimmer={rememberedSwimmer}
      preselectedSwimmerId={preselectedSwimmerId}
    />
  );
}
