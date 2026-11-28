import { NextRequest, NextResponse } from "next/server";
import { DataStore } from "@/lib/data-store";

export const dynamic = "force-dynamic";

/**
 * GET /api/swimmers/avatar/[id]
 * Email-client-compatible image endpoint for swimmer profile avatars.
 * Gmail, Outlook, and Apple Mail block inline `data:image/...;base64` URLs in emails.
 * This endpoint serves the binary image (or redirects to public HTTPS storage) so
 * `<img src="https://.../api/swimmers/avatar/[id]" />` renders reliably in every inbox.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await DataStore.syncFromSupabase({ maxAgeMs: 30_000 });
  const { id } = await context.params;
  const swimmer = DataStore.getSwimmerById(id);

  if (!swimmer || !swimmer.avatar_url) {
    return new NextResponse("Avatar not found", { status: 404 });
  }

  const avatarUrl = swimmer.avatar_url.trim();

  // 1. Public HTTPS URL (Supabase Storage): redirect directly
  if (avatarUrl.startsWith("https://") || avatarUrl.startsWith("http://")) {
    return NextResponse.redirect(avatarUrl, {
      status: 302,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  // 2. Inline data:image/...;base64,... URL: decode and serve raw binary image for email clients
  const match = avatarUrl.match(/^data:(image\/(?:webp|jpeg|jpg|png));base64,(.+)$/i);
  if (match) {
    const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], "base64");
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(buffer.length),
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  return new NextResponse("Unsupported avatar format", { status: 404 });
}
