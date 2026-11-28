import { describe, it, expect, beforeEach } from "vitest";
import { DataStore } from "./data-store";
import {
  updateSwimmerAvatar,
  isValidAvatarColor,
  extractAvatarStoragePath,
} from "./avatar-service";

// Minimal valid 1x1 WebP magic bytes header ("RIFF" + size + "WEBP")
const SAMPLE_WEBP_BUFFER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x20,
]);

describe("Swimmer Profile Photo & Avatar Service", () => {
  beforeEach(() => {
    DataStore.resetToDemo();
  });

  it("validates supported aquatic avatar color themes", () => {
    expect(isValidAvatarColor("ocean")).toBe(true);
    expect(isValidAvatarColor("aqua")).toBe(true);
    expect(isValidAvatarColor("seafoam")).toBe(true);
    expect(isValidAvatarColor("coral")).toBe(true);
    expect(isValidAvatarColor("amber")).toBe(true);
    expect(isValidAvatarColor("violet")).toBe(true);
    expect(isValidAvatarColor("neon-pink")).toBe(false);
    expect(isValidAvatarColor(null)).toBe(false);
  });

  it("extracts Supabase storage object path from public avatar URLs", () => {
    const url =
      "https://example.supabase.co/storage/v1/object/public/swimmer-avatars/avatars/123/photo.webp";
    expect(extractAvatarStoragePath(url)).toBe("avatars/123/photo.webp");
    expect(extractAvatarStoragePath("data:image/webp;base64,AAAA")).toBeNull();
  });

  it("allows a PIN-authenticated swimmer to update their own profile photo and color", async () => {
    const swimmers = DataStore.getSwimmers({ status: "active" });
    const target = swimmers[0];

    const res = await updateSwimmerAvatar({
      actor: {
        role: "swimmer",
        name: target.full_name,
        swimmerId: target.id,
        swimmerToken: "tok_test",
      },
      swimmerId: target.id,
      fileBuffer: SAMPLE_WEBP_BUFFER,
      mimeType: "image/webp",
      avatarColor: "seafoam",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.swimmer.avatar_color).toBe("seafoam");
      expect(res.swimmer.avatar_url).toContain("data:image/webp;base64,");
      expect(DataStore.getSwimmerAvatarsMap()[target.id]).toBe(
        res.swimmer.avatar_url
      );
    }
  });

  it("blocks a swimmer from modifying another swimmer's profile photo", async () => {
    const swimmers = DataStore.getSwimmers({ status: "active" });
    const actorSwimmer = swimmers[0];
    const victimSwimmer = swimmers[1];

    const res = await updateSwimmerAvatar({
      actor: {
        role: "swimmer",
        name: actorSwimmer.full_name,
        swimmerId: actorSwimmer.id,
        swimmerToken: "tok_test",
      },
      swimmerId: victimSwimmer.id,
      fileBuffer: SAMPLE_WEBP_BUFFER,
      mimeType: "image/webp",
      avatarColor: "coral",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(403);
      expect(res.error).toMatch(/only update your own/i);
    }
  });

  it("allows the Admin/Coach to update and remove any swimmer's profile photo", async () => {
    const swimmers = DataStore.getSwimmers({ status: "active" });
    const target = swimmers[1];

    // 1. Admin uploads photo for swimmer
    const uploadRes = await updateSwimmerAvatar({
      actor: {
        role: "admin",
        name: "Squad Coach",
        swimmerId: null,
        swimmerToken: null,
      },
      swimmerId: target.id,
      fileBuffer: SAMPLE_WEBP_BUFFER,
      mimeType: "image/webp",
      avatarColor: "amber",
    });

    expect(uploadRes.ok).toBe(true);
    if (uploadRes.ok) {
      expect(uploadRes.swimmer.avatar_url).toBeTruthy();
      expect(uploadRes.swimmer.avatar_color).toBe("amber");
    }

    // 2. Admin removes photo and reverts to initials
    const removeRes = await updateSwimmerAvatar({
      actor: {
        role: "admin",
        name: "Squad Coach",
        swimmerId: null,
        swimmerToken: null,
      },
      swimmerId: target.id,
      removePhoto: true,
    });

    expect(removeRes.ok).toBe(true);
    if (removeRes.ok) {
      expect(removeRes.swimmer.avatar_url).toBeNull();
      expect(DataStore.getSwimmerAvatarsMap()[target.id]).toBeUndefined();
    }
  });
});
