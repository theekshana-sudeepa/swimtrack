import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { DataStore } from "@/lib/data-store";
import {
  resolveMemoryActor,
  detectImageMimeFromBytes,
} from "@/lib/memories-service";
import {
  updateSwimmerAvatar,
  MAX_AVATAR_UPLOAD_BYTES,
} from "@/lib/avatar-service";
import { avatarUploadRateLimiter } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

function revalidateSwimmerPaths(swimmerId: string, swimmerToken?: string | null) {
  revalidatePath("/portal");
  revalidatePath("/swimmers");
  revalidatePath(`/swimmers/${swimmerId}`);
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
  if (swimmerToken) {
    revalidatePath(`/portal/${swimmerToken}`);
  }
}

/**
 * POST /api/swimmers/avatar
 * Multipart or form upload to update a swimmer's profile photo and/or avatar color theme.
 * Authorized for:
 *  - Authenticated Admin/Coach (can update ANY swimmer on the roster)
 *  - PIN-authenticated Swimmer (can update ONLY their own profile)
 */
export async function POST(request: NextRequest) {
  await DataStore.syncFromSupabase({ maxAgeMs: 10_000 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid upload payload." },
      { status: 400 }
    );
  }

  const tokenHint =
    typeof formData.get("swimmer_token") === "string"
      ? (formData.get("swimmer_token") as string)
      : null;

  const actor = await resolveMemoryActor(tokenHint);
  if (!actor) {
    return NextResponse.json(
      {
        success: false,
        needsLogin: true,
        error: "Please sign in with your PIN or Admin account to update profile photos.",
      },
      { status: 401 }
    );
  }

  const requestedSwimmerId =
    typeof formData.get("swimmer_id") === "string"
      ? (formData.get("swimmer_id") as string).trim()
      : "";
  const targetSwimmerId =
    requestedSwimmerId || (actor.role === "swimmer" ? actor.swimmerId : "");

  if (!targetSwimmerId) {
    return NextResponse.json(
      { success: false, error: "Swimmer ID is required." },
      { status: 400 }
    );
  }

  if (actor.role === "swimmer") {
    if (actor.swimmerId !== targetSwimmerId) {
      return NextResponse.json(
        { success: false, error: "You can only change your own profile photo." },
        { status: 403 }
      );
    }

    const rateKey = `avatar_${actor.swimmerId}`;
    const rate = avatarUploadRateLimiter.check(rateKey);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many photo updates. Please wait ${rate.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }
    avatarUploadRateLimiter.recordFailure(rateKey);
  }

  const avatarColor =
    typeof formData.get("avatar_color") === "string"
      ? (formData.get("avatar_color") as string).trim()
      : undefined;
  const removePhoto =
    formData.get("remove_photo") === "true" || formData.get("remove_photo") === "1";

  const fileEntry = formData.get("file");
  let fileBuffer: Buffer | null = null;
  let detectedMime = null;

  if (!removePhoto && fileEntry instanceof File && fileEntry.size > 0) {
    if (fileEntry.size > MAX_AVATAR_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: "Profile photo is too large (max 2MB). Please choose a smaller image.",
        },
        { status: 413 }
      );
    }

    const arrBuf = await fileEntry.arrayBuffer();
    fileBuffer = Buffer.from(arrBuf);
    detectedMime = detectImageMimeFromBytes(fileBuffer);
    if (!detectedMime) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid image format. Please upload a JPG, PNG, or WebP photo.",
        },
        { status: 400 }
      );
    }
  }

  if (!removePhoto && !fileBuffer && !avatarColor) {
    return NextResponse.json(
      {
        success: false,
        error: "Please select a photo or choose an avatar color theme.",
      },
      { status: 400 }
    );
  }

  const result = await updateSwimmerAvatar({
    actor,
    swimmerId: targetSwimmerId,
    fileBuffer,
    mimeType: detectedMime,
    avatarColor,
    removePhoto,
  });

  if (!result.ok) {
    return NextResponse.json(
      { success: false, error: result.error },
      { status: result.status }
    );
  }

  revalidateSwimmerPaths(targetSwimmerId, actor.swimmerToken);

  return NextResponse.json({
    success: true,
    swimmer: {
      id: result.swimmer.id,
      full_name: result.swimmer.full_name,
      nickname: result.swimmer.nickname || null,
      avatar_color: result.swimmer.avatar_color || "ocean",
      avatar_url: result.swimmer.avatar_url || null,
      avatar_updated_at: result.swimmer.avatar_updated_at || null,
    },
  });
}

/**
 * DELETE /api/swimmers/avatar?swimmerId=...&token=...
 * Removes a swimmer's custom profile photo and reverts to their initials + color theme.
 */
export async function DELETE(request: NextRequest) {
  await DataStore.syncFromSupabase({ maxAgeMs: 10_000 });

  const tokenHint = request.nextUrl.searchParams.get("token");
  const requestedSwimmerId = request.nextUrl.searchParams.get("swimmerId")?.trim() || "";

  const actor = await resolveMemoryActor(tokenHint);
  if (!actor) {
    return NextResponse.json(
      {
        success: false,
        needsLogin: true,
        error: "Please sign in with your PIN or Admin account.",
      },
      { status: 401 }
    );
  }

  const targetSwimmerId =
    requestedSwimmerId || (actor.role === "swimmer" ? actor.swimmerId : "");

  if (!targetSwimmerId) {
    return NextResponse.json(
      { success: false, error: "Swimmer ID is required." },
      { status: 400 }
    );
  }

  const result = await updateSwimmerAvatar({
    actor,
    swimmerId: targetSwimmerId,
    removePhoto: true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { success: false, error: result.error },
      { status: result.status }
    );
  }

  revalidateSwimmerPaths(targetSwimmerId, actor.swimmerToken);

  return NextResponse.json({
    success: true,
    swimmer: {
      id: result.swimmer.id,
      full_name: result.swimmer.full_name,
      nickname: result.swimmer.nickname || null,
      avatar_color: result.swimmer.avatar_color || "ocean",
      avatar_url: null,
    },
  });
}
