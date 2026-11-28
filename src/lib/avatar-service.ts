import crypto from "crypto";
import { getSupabaseAdminClient } from "./supabase-client";
import { DataStore } from "./data-store";
import { SupabaseDB } from "./supabase-db";
import {
  detectImageMimeFromBytes,
  mimeToExtension,
  type AllowedImageMime,
  type MemoryActor,
} from "./memories-service";
import { AVATAR_COLORS, type AvatarColor, type Swimmer } from "@/types/database";

export const SWIMMER_AVATARS_BUCKET = "swimmer-avatars";
export const MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB limit

export function isValidAvatarColor(val?: string | null): val is AvatarColor {
  return typeof val === "string" && (AVATAR_COLORS as readonly string[]).includes(val);
}

/**
 * Ensures the public `swimmer-avatars` Supabase Storage bucket exists.
 */
async function ensureAvatarsBucket(): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  try {
    const { data: existing } = await supabase.storage.getBucket(SWIMMER_AVATARS_BUCKET);
    if (!existing) {
      await supabase.storage.createBucket(SWIMMER_AVATARS_BUCKET, {
        public: true,
        fileSizeLimit: MAX_AVATAR_UPLOAD_BYTES,
        allowedMimeTypes: ["image/webp", "image/jpeg", "image/png"],
      });
    }
  } catch {
    // Best-effort auto-bootstrap; SQL migration also provisions the bucket
  }
}

/**
 * Extracts the internal storage object path if the URL belongs to `swimmer-avatars`.
 */
export function extractAvatarStoragePath(avatarUrl?: string | null): string | null {
  if (!avatarUrl || typeof avatarUrl !== "string") return null;
  const marker = `/storage/v1/object/public/${SWIMMER_AVATARS_BUCKET}/`;
  const idx = avatarUrl.indexOf(marker);
  if (idx === -1) return null;
  const pathPart = avatarUrl.slice(idx + marker.length).split("?")[0];
  return pathPart ? decodeURIComponent(pathPart) : null;
}

export interface UpdateSwimmerAvatarParams {
  actor: MemoryActor;
  swimmerId: string;
  fileBuffer?: Buffer | null;
  mimeType?: AllowedImageMime | null;
  avatarColor?: string | null;
  removePhoto?: boolean;
}

/**
 * Updates or removes a swimmer's profile photo and/or avatar color theme.
 *
 * Security invariants:
 * - Admin/Coach (`actor.role === "admin"`) can update ANY swimmer's photo/color.
 * - Swimmer (`actor.role === "swimmer"`) can ONLY update THEIR OWN photo/color (`actor.swimmerId === swimmerId`).
 * - Verifies image magic bytes before calling this service.
 * - Automatically deletes previous storage object in `swimmer-avatars` to prevent orphaned files.
 */
export async function updateSwimmerAvatar(
  params: UpdateSwimmerAvatarParams
): Promise<
  | { ok: true; swimmer: Swimmer }
  | { ok: false; status: number; error: string }
> {
  const { actor, swimmerId, fileBuffer, mimeType, avatarColor, removePhoto } = params;

  if (!swimmerId || typeof swimmerId !== "string") {
    return { ok: false, status: 400, error: "Swimmer ID is required." };
  }

  // Enforce strict ownership check for non-admin swimmers
  if (actor.role === "swimmer" && actor.swimmerId !== swimmerId) {
    return {
      ok: false,
      status: 403,
      error: "You can only update your own profile photo.",
    };
  }

  const existing = DataStore.getSwimmerById(swimmerId);
  if (!existing) {
    return { ok: false, status: 404, error: "Swimmer profile not found." };
  }

  const nextColor: string = isValidAvatarColor(avatarColor)
    ? avatarColor
    : existing.avatar_color || "ocean";

  let nextAvatarUrl: string | null | undefined = undefined;
  const oldStoragePath = extractAvatarStoragePath(existing.avatar_url);
  const supabase = getSupabaseAdminClient();

  if (removePhoto) {
    nextAvatarUrl = null;
    if (supabase && oldStoragePath) {
      await supabase.storage
        .from(SWIMMER_AVATARS_BUCKET)
        .remove([oldStoragePath])
        .catch(() => {});
    }
  } else if (fileBuffer && fileBuffer.length > 0) {
    const verifiedMime = mimeType || detectImageMimeFromBytes(fileBuffer);
    if (!verifiedMime) {
      return {
        ok: false,
        status: 400,
        error: "Unsupported image format. Please upload a JPG, PNG, or WebP photo.",
      };
    }

    if (fileBuffer.length > MAX_AVATAR_UPLOAD_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "Profile photo is too large. Maximum allowed size is 2MB.",
      };
    }

    if (supabase) {
      await ensureAvatarsBucket();
      const ext = mimeToExtension(verifiedMime);
      const storagePath = `avatars/${swimmerId}/${crypto.randomUUID()}.${ext}`;

      let uploadRes = await supabase.storage
        .from(SWIMMER_AVATARS_BUCKET)
        .upload(storagePath, fileBuffer, {
          contentType: verifiedMime,
          cacheControl: "31536000",
          upsert: true,
        });

      if (uploadRes.error && uploadRes.error.message?.toLowerCase().includes("bucket")) {
        await ensureAvatarsBucket();
        uploadRes = await supabase.storage
          .from(SWIMMER_AVATARS_BUCKET)
          .upload(storagePath, fileBuffer, {
            contentType: verifiedMime,
            cacheControl: "31536000",
            upsert: true,
          });
      }

      if (!uploadRes.error) {
        const { data: pub } = supabase.storage
          .from(SWIMMER_AVATARS_BUCKET)
          .getPublicUrl(storagePath);
        nextAvatarUrl = pub?.publicUrl || null;

        // Clean up previous avatar file in storage
        if (oldStoragePath && oldStoragePath !== storagePath) {
          await supabase.storage
            .from(SWIMMER_AVATARS_BUCKET)
            .remove([oldStoragePath])
            .catch(() => {});
        }
      } else {
        // Fallback to compact inline data URL if storage bucket is restricted
        nextAvatarUrl = `data:${verifiedMime};base64,${fileBuffer.toString("base64")}`;
      }
    } else {
      // Standalone Demo Mode: store compact cropped WebP data URL in memory
      nextAvatarUrl = `data:${verifiedMime};base64,${fileBuffer.toString("base64")}`;
    }
  }

  const updatePayload: { avatar_color: string; avatar_url?: string | null } = {
    avatar_color: nextColor,
  };
  if (nextAvatarUrl !== undefined) {
    updatePayload.avatar_url = nextAvatarUrl;
  }

  const updated = DataStore.updateSwimmer(swimmerId, updatePayload);
  if (!updated) {
    return { ok: false, status: 500, error: "Could not update swimmer profile." };
  }

  await SupabaseDB.updateSwimmer(swimmerId, updatePayload);

  return { ok: true, swimmer: updated };
}
