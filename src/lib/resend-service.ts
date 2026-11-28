import { Resend } from "resend";
import * as React from "react";
import { Swimmer, SwimSession } from "@/types/database";
import { DataStore } from "./data-store";
import { ensureStrongSwimmerToken } from "./swimmer-token-service";
import { getSwimmerSquadRank } from "./squad-ranks";
import { formatTime } from "./utils";
import UpcomingSessionEmail from "@/emails/upcoming-session";
import SessionChangedEmail from "@/emails/session-changed";
import SessionTodayEmail from "@/emails/session-today";
import SessionCancelledEmail from "@/emails/session-cancelled";
import WelcomeSwimmerEmail from "@/emails/welcome-swimmer";
import SwimmerPassSetupEmail from "@/emails/swimmer-pass-setup";
import AdminNewSwimmerAlertEmail from "@/emails/admin-new-swimmer-alert";

function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith("re_123456789") || apiKey.includes("your-key")) {
    return null;
  }
  return new Resend(apiKey);
}

/**
 * Resolves an email-client-safe HTTPS image URL for a swimmer's profile photo.
 * Gmail and Outlook block inline `data:image/...;base64` URLs, so data URLs are served
 * via our binary `/api/swimmers/avatar/[id]` endpoint.
 */
export function resolveEmailAvatarUrl(
  swimmer: Pick<Swimmer, "id" | "avatar_url" | "avatar_updated_at">,
  appUrl: string
): string | null {
  const raw = swimmer.avatar_url?.trim();
  if (!raw) return null;
  if (raw.startsWith("https://") || raw.startsWith("http://")) {
    return raw;
  }
  if (raw.startsWith("data:image/")) {
    const cleanBase = appUrl.replace(/\/$/, "");
    const stamp = swimmer.avatar_updated_at
      ? `?v=${encodeURIComponent(swimmer.avatar_updated_at)}`
      : "";
    return `${cleanBase}/api/swimmers/avatar/${encodeURIComponent(swimmer.id)}${stamp}`;
  }
  return null;
}

export interface ScheduleChangeDetails {
  previousDateStr?: string;
  previousTimeStr?: string;
  previousLocation?: string;
  changeNote?: string;
}

export interface SendReminderResult {
  recipient: string;
  claimKey: string;
  status: "sent" | "failed" | "skipped";
  providerMessageId?: string;
  error?: string;
}

export async function sendSessionReminder({
  session,
  swimmer,
  reminderType = "upcoming",
  customMessage,
  scheduleChangeDetails,
  isDryRun = false,
}: {
  session: SwimSession;
  swimmer: Swimmer;
  reminderType?: "upcoming" | "today" | "changed" | "cancelled" | "manual";
  customMessage?: string;
  scheduleChangeDetails?: ScheduleChangeDetails;
  isDryRun?: boolean;
}): Promise<SendReminderResult> {
  // For "changed" notifications, fingerprint the new schedule so each genuine date/time/location edit dispatches a fresh update email
  const scheduleStamp =
    reminderType === "changed"
      ? `${session.date}_${session.start_time}_${session.end_time}_${Buffer.from(
          session.location || ""
        )
          .toString("base64")
          .slice(0, 8)}`
      : session.date;
  const claimKey = `${session.id}:${swimmer.id}:${reminderType}:${scheduleStamp}`;

  // 1. Consent and validity check
  if (!swimmer.email || !swimmer.email.includes("@")) {
    return {
      recipient: swimmer.email || "unknown",
      claimKey,
      status: "skipped",
      error: "Swimmer has no valid email address.",
    };
  }

  if (swimmer.reminder_preferences && !swimmer.reminder_preferences.email_reminders_enabled) {
    return {
      recipient: swimmer.email,
      claimKey,
      status: "skipped",
      error: "Swimmer has opted out or disabled email reminders.",
    };
  }

  // 2. Duplicate protection check
  if (DataStore.hasReminderBeenSent(claimKey)) {
    return {
      recipient: swimmer.email,
      claimKey,
      status: "skipped",
      error: `Reminder already sent for claim key: ${claimKey}`,
    };
  }

  if (isDryRun) {
    return {
      recipient: swimmer.email,
      claimKey,
      status: "sent",
      providerMessageId: "dry_run_simulation",
    };
  }

  const resend = getResendClient();
  const fromEmail = process.env.RESEND_FROM_EMAIL || "SwimTrack <onboarding@resend.dev>";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const swimmerToken =
    (await ensureStrongSwimmerToken(swimmer.id)) ||
    swimmer.reminder_preferences?.opt_out_token ||
    "";
  const optOutUrl = `${appUrl}/reminders/opt-out?token=${swimmerToken || "general"}`;
  const portalUrl = swimmerToken
    ? `${appUrl}/portal/${encodeURIComponent(swimmerToken)}#pool-radar`
    : `${appUrl}/portal#pool-radar`;

  // If no live Resend API key is configured (local dev/demo), simulate successful send cleanly
  if (!resend) {
    const simulatedMsgId = `sim_resend_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    DataStore.recordReminderDelivery({
      claim_key: claimKey,
      session_id: session.id,
      swimmer_id: swimmer.id,
      reminder_type: reminderType,
      recipient_email: swimmer.email,
      status: "sent",
      provider_message_id: simulatedMsgId,
    });

    return {
      recipient: swimmer.email,
      claimKey,
      status: "sent",
      providerMessageId: simulatedMsgId,
    };
  }

  const rank = getSwimmerSquadRank(swimmer.attendance_stats);
  const avatarUrl = resolveEmailAvatarUrl(swimmer, appUrl);
  const formattedTimeRange = `${formatTime(session.start_time)} – ${formatTime(session.end_time)}`;

  // Live Resend API call with React Email
  try {
    let emailElement: React.ReactElement;
    let subject: string;

    if (reminderType === "changed") {
      emailElement = React.createElement(SessionChangedEmail, {
        swimmerName: swimmer.full_name,
        nickname: swimmer.nickname || null,
        avatarUrl,
        avatarColor: swimmer.avatar_color || "ocean",
        personaTitle: rank.title,
        personaEmoji: rank.emoji,
        sessionTitle: session.title,
        newDateStr: session.date,
        newTimeStr: formattedTimeRange,
        newLocation: session.location,
        previousDateStr: scheduleChangeDetails?.previousDateStr,
        previousTimeStr: scheduleChangeDetails?.previousTimeStr,
        previousLocation: scheduleChangeDetails?.previousLocation,
        changeNote:
          scheduleChangeDetails?.changeNote ||
          customMessage ||
          "Session schedule details were updated by the Squad Coach.",
        portalUrl,
        optOutUrl,
      });
      subject = `🔄 Schedule Updated: ${session.title} (${session.date})`;
    } else if (reminderType === "today") {
      emailElement = React.createElement(SessionTodayEmail, {
        swimmerName: swimmer.nickname || swimmer.full_name,
        fullName: swimmer.full_name,
        nickname: swimmer.nickname || null,
        avatarUrl,
        avatarColor: swimmer.avatar_color || "ocean",
        personaTitle: rank.title,
        personaEmoji: rank.emoji,
        sessionTitle: session.title,
        timeStr: formattedTimeRange,
        location: session.location,
        notes: session.notes || customMessage || undefined,
        portalUrl,
        optOutUrl,
      });
      subject = `🏊 Swim Today: ${session.title} (${formattedTimeRange})`;
    } else if (reminderType === "cancelled") {
      emailElement = React.createElement(SessionCancelledEmail, {
        swimmerName: swimmer.nickname || swimmer.full_name,
        fullName: swimmer.full_name,
        nickname: swimmer.nickname || null,
        avatarUrl,
        avatarColor: swimmer.avatar_color || "ocean",
        personaTitle: rank.title,
        personaEmoji: rank.emoji,
        sessionTitle: session.title,
        dateStr: session.date,
        cancelReason: customMessage || session.notes || undefined,
      });
      subject = `⚠️ Session Cancelled: ${session.title} (${session.date})`;
    } else {
      emailElement = React.createElement(UpcomingSessionEmail, {
        swimmerName: swimmer.nickname || swimmer.full_name,
        fullName: swimmer.full_name,
        nickname: swimmer.nickname || null,
        avatarUrl,
        avatarColor: swimmer.avatar_color || "ocean",
        personaTitle: rank.title,
        personaEmoji: rank.emoji,
        sessionTitle: session.title,
        dateStr: session.date,
        timeStr: formattedTimeRange,
        location: session.location,
        customMessage: customMessage || undefined,
        portalUrl,
        optOutUrl,
      });
      subject = `🏊 Reminder: ${session.title} (${session.date})`;
    }

    const { data, error } = await resend.emails.send(
      {
        from: fromEmail,
        to: [swimmer.email],
        subject,
        react: emailElement,
        headers: {
          "X-Entity-Ref-ID": claimKey,
        },
      },
      {
        idempotencyKey: `swimtrack/${claimKey}`,
      }
    );

    if (error) {
      DataStore.recordReminderDelivery({
        claim_key: claimKey,
        session_id: session.id,
        swimmer_id: swimmer.id,
        reminder_type: reminderType,
        recipient_email: swimmer.email,
        status: "failed",
        error_message: error.message,
      });

      return {
        recipient: swimmer.email,
        claimKey,
        status: "failed",
        error: error.message,
      };
    }

    DataStore.recordReminderDelivery({
      claim_key: claimKey,
      session_id: session.id,
      swimmer_id: swimmer.id,
      reminder_type: reminderType,
      recipient_email: swimmer.email,
      status: "sent",
      provider_message_id: data?.id,
    });

    return {
      recipient: swimmer.email,
      claimKey,
      status: "sent",
      providerMessageId: data?.id,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Unexpected email transmission error";
    DataStore.recordReminderDelivery({
      claim_key: claimKey,
      session_id: session.id,
      swimmer_id: swimmer.id,
      reminder_type: reminderType,
      recipient_email: swimmer.email,
      status: "failed",
      error_message: errorMsg,
    });

    return {
      recipient: swimmer.email,
      claimKey,
      status: "failed",
      error: errorMsg,
    };
  }
}

export async function sendWelcomeEmail({
  swimmer,
}: {
  swimmer: Swimmer;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (!swimmer.email || !swimmer.email.includes("@")) {
    return { success: false, error: "No valid email address." };
  }

  const resend = getResendClient();
  const fromEmail = process.env.RESEND_FROM_EMAIL || "SwimTrack <onboarding@resend.dev>";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  // Links must carry an unguessable token (never the swimmer id / a derived value)
  const swimmerToken =
    (await ensureStrongSwimmerToken(swimmer.id)) ||
    swimmer.reminder_preferences?.opt_out_token ||
    "";
  const optOutUrl = `${appUrl}/reminders/opt-out?token=${swimmerToken}`;
  const portalUrl = `${appUrl}/portal/${swimmerToken}`;

  if (!resend) {
    const isTest = process.env.NODE_ENV === "test" || process.env.VITEST;
    if (isTest) {
      return {
        success: true,
        messageId: `sim_welcome_${Date.now()}`,
      };
    }

    const errorMsg =
      "RESEND_API_KEY is missing or invalid in Vercel environment variables. Please configure your Resend API key to deliver real emails.";
    DataStore.recordReminderDelivery({
      claim_key: `welcome:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "failed",
      error_message: errorMsg,
    });

    return {
      success: false,
      error: errorMsg,
    };
  }

  try {
    const emailElement = React.createElement(WelcomeSwimmerEmail, {
      swimmerName: swimmer.full_name,
      nickname: swimmer.nickname || undefined,
      avatarUrl: resolveEmailAvatarUrl(swimmer, appUrl),
      avatarColor: swimmer.avatar_color || "ocean",
      optOutUrl,
      portalUrl,
    });

    const { data, error } = await resend.emails.send(
      {
        from: fromEmail,
        to: [swimmer.email],
        subject: `🏊 Welcome to the SwimTrack Squad, ${swimmer.nickname || swimmer.full_name}!`,
        react: emailElement,
      },
      {
        idempotencyKey: `swimtrack/welcome/${swimmer.id}/${Date.now()}`,
      }
    );

    if (error) {
      DataStore.recordReminderDelivery({
        claim_key: `welcome:${swimmer.id}:${Date.now()}`,
        session_id: "00000000-0000-0000-0000-000000000000",
        swimmer_id: swimmer.id,
        reminder_type: "manual",
        recipient_email: swimmer.email,
        status: "failed",
        error_message: error.message,
      });
      return { success: false, error: error.message };
    }

    DataStore.recordReminderDelivery({
      claim_key: `welcome:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "sent",
      provider_message_id: data?.id,
    });

    return { success: true, messageId: data?.id };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Failed to dispatch welcome email";
    DataStore.recordReminderDelivery({
      claim_key: `welcome:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "failed",
      error_message: errorMsg,
    });
    return { success: false, error: errorMsg };
  }
}

export async function sendSwimmerPassSetupEmail({
  swimmer,
}: {
  swimmer: Swimmer;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (!swimmer.email || !swimmer.email.includes("@")) {
    return { success: false, error: "No valid email address configured for this swimmer." };
  }

  const resend = getResendClient();
  const fromEmail = process.env.RESEND_FROM_EMAIL || "SwimTrack <onboarding@resend.dev>";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  // Links must carry an unguessable token (never the swimmer id / a derived value)
  const swimmerToken =
    (await ensureStrongSwimmerToken(swimmer.id)) ||
    swimmer.reminder_preferences?.opt_out_token ||
    "";
  const optOutUrl = `${appUrl}/reminders/opt-out?token=${swimmerToken}`;
  const portalUrl = `${appUrl}/portal`;

  if (!resend) {
    const isTest = process.env.NODE_ENV === "test" || process.env.VITEST;
    if (isTest) {
      return {
        success: true,
        messageId: `sim_setup_${Date.now()}`,
      };
    }

    const errorMsg =
      "RESEND_API_KEY is missing or invalid in environment variables. Please configure your Resend API key to deliver live emails.";
    DataStore.recordReminderDelivery({
      claim_key: `pass_setup:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "failed",
      error_message: errorMsg,
    });

    return {
      success: false,
      error: errorMsg,
    };
  }

  try {
    const rank = getSwimmerSquadRank(swimmer.attendance_stats);
    const emailElement = React.createElement(SwimmerPassSetupEmail, {
      swimmerName: swimmer.full_name,
      nickname: swimmer.nickname || undefined,
      avatarUrl: resolveEmailAvatarUrl(swimmer, appUrl),
      avatarColor: swimmer.avatar_color || "ocean",
      personaTitle: rank.title,
      personaEmoji: rank.emoji,
      optOutUrl,
      portalUrl,
    });

    const { data, error } = await resend.emails.send(
      {
        from: fromEmail,
        to: [swimmer.email],
        subject: `🏊 Quick Guide: How to access your SwimTrack Pass & Set your PIN, ${swimmer.nickname || swimmer.full_name}!`,
        react: emailElement,
      },
      {
        idempotencyKey: `swimtrack/pass-setup/${swimmer.id}/${Date.now()}`,
      }
    );

    if (error) {
      DataStore.recordReminderDelivery({
        claim_key: `pass_setup:${swimmer.id}:${Date.now()}`,
        session_id: "00000000-0000-0000-0000-000000000000",
        swimmer_id: swimmer.id,
        reminder_type: "manual",
        recipient_email: swimmer.email,
        status: "failed",
        error_message: error.message,
      });
      return { success: false, error: error.message };
    }

    DataStore.recordReminderDelivery({
      claim_key: `pass_setup:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "sent",
      provider_message_id: data?.id,
    });

    return { success: true, messageId: data?.id };
  } catch (err: unknown) {
    const errorMsg =
      err instanceof Error ? err.message : "Failed to dispatch pass setup guide email";
    DataStore.recordReminderDelivery({
      claim_key: `pass_setup:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: swimmer.email,
      status: "failed",
      error_message: errorMsg,
    });
    return { success: false, error: errorMsg };
  }
}

export async function sendAdminNewSwimmerAlert({
  swimmer,
  overrideAdminEmail,
}: {
  swimmer: Swimmer;
  overrideAdminEmail?: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const settings = DataStore.getAppSettings();
  const configuredAdminEmail =
    overrideAdminEmail?.trim() ||
    (settings?.general?.value?.admin_email as string | undefined)?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    "admin@example.com";

  if (!configuredAdminEmail || !configuredAdminEmail.includes("@")) {
    return { success: false, error: "No valid admin email configured." };
  }

  const resend = getResendClient();
  const fromEmail = process.env.RESEND_FROM_EMAIL || "SwimTrack <onboarding@resend.dev>";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  const enrolledAt = new Date().toLocaleString("en-US", {
    timeZone: "Asia/Colombo",
    dateStyle: "medium",
    timeStyle: "short",
  });

  const adminSwimmerUrl = `${appUrl}/swimmers/${swimmer.id}`;
  const attendanceDeckUrl = `${appUrl}/attendance`;

  if (!resend) {
    const isTest = process.env.NODE_ENV === "test" || process.env.VITEST;
    if (isTest) {
      return {
        success: true,
        messageId: `sim_admin_alert_${Date.now()}`,
      };
    }

    const errorMsg =
      "RESEND_API_KEY is missing or invalid in Vercel environment variables. Please configure your Resend API key to deliver real emails.";
    DataStore.recordReminderDelivery({
      claim_key: `admin-alert:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: configuredAdminEmail,
      status: "failed",
      error_message: errorMsg,
    });

    return {
      success: false,
      error: errorMsg,
    };
  }

  try {
    const emailElement = React.createElement(AdminNewSwimmerAlertEmail, {
      swimmerName: swimmer.full_name,
      nickname: swimmer.nickname || undefined,
      avatarUrl: resolveEmailAvatarUrl(swimmer, appUrl),
      avatarColor: swimmer.avatar_color || "ocean",
      email: swimmer.email || undefined,
      phone: swimmer.phone || undefined,
      enrolledAt,
      adminSwimmerUrl,
      attendanceDeckUrl,
    });

    const displayName = swimmer.nickname
      ? `${swimmer.full_name} ("${swimmer.nickname}")`
      : swimmer.full_name;

    const { data, error } = await resend.emails.send(
      {
        from: fromEmail,
        to: [configuredAdminEmail],
        subject: `🏊 New Swimmer Registered: ${displayName}`,
        react: emailElement,
      },
      {
        idempotencyKey: `swimtrack/admin-alert/${swimmer.id}/${Date.now()}`,
      }
    );

    if (error) {
      DataStore.recordReminderDelivery({
        claim_key: `admin-alert:${swimmer.id}:${Date.now()}`,
        session_id: "00000000-0000-0000-0000-000000000000",
        swimmer_id: swimmer.id,
        reminder_type: "manual",
        recipient_email: configuredAdminEmail,
        status: "failed",
        error_message: error.message,
      });
      return { success: false, error: error.message };
    }

    DataStore.recordReminderDelivery({
      claim_key: `admin-alert:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: configuredAdminEmail,
      status: "sent",
      provider_message_id: data?.id,
    });

    return { success: true, messageId: data?.id };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Failed to dispatch admin notification email";
    DataStore.recordReminderDelivery({
      claim_key: `admin-alert:${swimmer.id}:${Date.now()}`,
      session_id: "00000000-0000-0000-0000-000000000000",
      swimmer_id: swimmer.id,
      reminder_type: "manual",
      recipient_email: configuredAdminEmail,
      status: "failed",
      error_message: errorMsg,
    });
    return { success: false, error: errorMsg };
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Tells the coach when a swimmer reports (or withdraws) an excused absence, so lanes and
 * coaching plans can adapt. Best-effort: callers must not fail the swimmer's action on error.
 */
export async function sendCoachExcuseNotice({
  swimmer,
  session,
  action,
  reason,
}: {
  swimmer: Swimmer;
  session: SwimSession;
  action: "declare" | "clear";
  reason?: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const settings = DataStore.getAppSettings();
  const adminEmail = (
    (settings?.general?.value?.admin_email as string | undefined)?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    ""
  );
  if (!adminEmail || !adminEmail.includes("@")) {
    return { success: false, error: "No valid admin email configured." };
  }

  const resend = getResendClient();
  if (!resend) {
    return { success: false, error: "Email provider not configured." };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const name = escapeHtml(swimmer.nickname ? `${swimmer.full_name} ("${swimmer.nickname}")` : swimmer.full_name);
  const title = escapeHtml(session.title);
  const when = escapeHtml(`${session.date} ${session.start_time.slice(0, 5)}`);
  const headline =
    action === "declare" ? `${name} can't make it` : `${name} withdrew their excuse`;
  const detail =
    action === "declare"
      ? `Reason: ${escapeHtml(reason || "Not given")}`
      : "They plan to attend again.";

  try {
    const { data, error } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || "SwimTrack <onboarding@resend.dev>",
      to: [adminEmail],
      subject: `${action === "declare" ? "🩹 Excused" : "↩️ Excuse withdrawn"}: ${swimmer.full_name} - ${session.title}`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:480px">
        <h2 style="margin:0 0 8px">${headline}</h2>
        <p style="margin:0 0 4px"><strong>${title}</strong> &middot; ${when}</p>
        <p style="margin:0 0 16px">${detail}</p>
        <a href="${appUrl}/attendance?session=${encodeURIComponent(session.id)}">Open the register</a>
      </div>`,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, messageId: data?.id };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to send notice." };
  }
}

/**
 * Computes human-readable schedule change diff between two session versions
 * and dispatches `SessionChangedEmail` to all eligible squad swimmers.
 */
export function describeSessionScheduleDiff(
  previous: Pick<SwimSession, "title" | "date" | "start_time" | "end_time" | "location">,
  updated: Pick<SwimSession, "title" | "date" | "start_time" | "end_time" | "location">,
  customReason?: string | null
): { hasScheduleChange: boolean; summary: string } {
  const changes: string[] = [];

  if (previous.date !== updated.date) {
    changes.push(`Date moved from ${previous.date} to ${updated.date}`);
  }

  const prevTime = `${formatTime(previous.start_time)} – ${formatTime(previous.end_time)}`;
  const nextTime = `${formatTime(updated.start_time)} – ${formatTime(updated.end_time)}`;
  if (prevTime !== nextTime) {
    changes.push(`Time updated from ${prevTime} to ${nextTime}`);
  }

  if (previous.location.trim() !== updated.location.trim()) {
    changes.push(`Pool location changed from ${previous.location} to ${updated.location}`);
  }

  if (previous.title.trim() !== updated.title.trim()) {
    changes.push(`Session renamed to "${updated.title}"`);
  }

  const hasScheduleChange = changes.length > 0;
  const parts = [...changes];
  if (customReason && customReason.trim()) {
    parts.push(customReason.trim());
  }

  return {
    hasScheduleChange,
    summary: parts.join(" • ") || "Session details updated by Squad Coach.",
  };
}

export async function sendSessionScheduleUpdateEmails({
  session,
  previousSession,
  customReason,
}: {
  session: SwimSession;
  previousSession: Pick<SwimSession, "title" | "date" | "start_time" | "end_time" | "location">;
  customReason?: string | null;
}): Promise<{
  sentCount: number;
  totalEligible: number;
  changeSummary: string;
  results: SendReminderResult[];
}> {
  const diff = describeSessionScheduleDiff(previousSession, session, customReason);
  const activeSwimmers = DataStore.getSwimmers({ status: "active" }).filter(
    (s) =>
      s.email &&
      s.email.includes("@") &&
      s.reminder_preferences?.email_reminders_enabled !== false
  );

  const prevTimeStr = `${formatTime(previousSession.start_time)} – ${formatTime(
    previousSession.end_time
  )}`;

  const results: SendReminderResult[] = [];
  for (const swimmer of activeSwimmers) {
    const res = await sendSessionReminder({
      session,
      swimmer,
      reminderType: "changed",
      customMessage: diff.summary,
      scheduleChangeDetails: {
        previousDateStr: previousSession.date,
        previousTimeStr: prevTimeStr,
        previousLocation: previousSession.location,
        changeNote: diff.summary,
      },
    });
    results.push(res);
  }

  const sentCount = results.filter((r) => r.status === "sent").length;
  return {
    sentCount,
    totalEligible: activeSwimmers.length,
    changeSummary: diff.summary,
    results,
  };
}
