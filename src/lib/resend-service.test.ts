import { describe, it, expect, beforeEach } from "vitest";
import { DataStore } from "./data-store";
import {
  sendSessionReminder,
  sendAdminNewSwimmerAlert,
  resolveEmailAvatarUrl,
  describeSessionScheduleDiff,
  sendSessionScheduleUpdateEmails,
} from "./resend-service";

describe("Reminder Service and Duplicate Protection", () => {
  beforeEach(() => {
    DataStore.resetToDemo();
  });

  it("skips recipients who do not have email consent", async () => {
    const session = DataStore.getSessions({ status: "scheduled" })[0];
    // Tharindu has email_reminders_enabled: false
    const swimmer = DataStore.getSwimmerById("11111111-1111-1111-1111-111111111108")!;

    const result = await sendSessionReminder({
      session,
      swimmer,
      isDryRun: true,
    });

    expect(result.status).toBe("skipped");
    expect(result.error).toContain("opted out or disabled");
  });

  it("prevents duplicate deliveries for the same claim key", async () => {
    const session = DataStore.getSessions({ status: "scheduled" })[0];
    const swimmer = DataStore.getSwimmerById("11111111-1111-1111-1111-111111111101")!;

    // First send
    const firstResult = await sendSessionReminder({
      session,
      swimmer,
      reminderType: "upcoming",
      isDryRun: false,
    });
    expect(firstResult.status).toBe("sent");

    // Attempt second send with identical claim key
    const secondResult = await sendSessionReminder({
      session,
      swimmer,
      reminderType: "upcoming",
      isDryRun: false,
    });
    expect(secondResult.status).toBe("skipped");
    expect(secondResult.error).toContain("already sent");
  });

  it("dispatches admin new swimmer alert with simulated id in test environment", async () => {
    const swimmer = DataStore.getSwimmerById("11111111-1111-1111-1111-111111111101")!;
    const res = await sendAdminNewSwimmerAlert({ swimmer });
    expect(res.success).toBe(true);
    expect(res.messageId).toContain("sim_admin_alert_");
  });

  it("allows custom admin email override", async () => {
    const swimmer = DataStore.getSwimmerById("11111111-1111-1111-1111-111111111101")!;
    const res = await sendAdminNewSwimmerAlert({
      swimmer,
      overrideAdminEmail: "admin@example.test",
    });
    expect(res.success).toBe(true);
    expect(res.messageId).toBeDefined();
  });

  it("resolves email-safe avatar URLs for both HTTPS storage and base64 data URLs", () => {
    expect(
      resolveEmailAvatarUrl(
        {
          id: "sw-1",
          avatar_url: "https://cdn.example.com/avatars/sw-1.webp",
        },
        "https://swimtrack.example.com"
      )
    ).toBe("https://cdn.example.com/avatars/sw-1.webp");

    expect(
      resolveEmailAvatarUrl(
        {
          id: "sw-1",
          avatar_url: "data:image/webp;base64,AAAA",
          avatar_updated_at: "2026-11-28T10:00:00Z",
        },
        "https://swimtrack.example.com"
      )
    ).toBe("https://swimtrack.example.com/api/swimmers/avatar/sw-1?v=2026-11-28T10%3A00%3A00Z");

    expect(
      resolveEmailAvatarUrl({ id: "sw-1", avatar_url: null }, "https://swimtrack.example.com")
    ).toBeNull();
  });

  it("detects session schedule diffs and dispatches schedule update emails after prior reminders", async () => {
    const session = DataStore.getSessions({ status: "scheduled" })[0];
    const swimmer = DataStore.getSwimmerById("11111111-1111-1111-1111-111111111101")!;

    // 1. Send initial upcoming reminder for the session
    const initial = await sendSessionReminder({
      session,
      swimmer,
      reminderType: "upcoming",
    });
    expect(initial.status).toBe("sent");
    expect(DataStore.hasSessionHadRemindersSent(session.id)).toBe(true);

    // 2. Update session start/end time and date
    const previousSnapshot = {
      title: session.title,
      date: session.date,
      start_time: session.start_time,
      end_time: session.end_time,
      location: session.location,
    };
    const updated = DataStore.updateSession(session.id, {
      start_time: "07:30:00",
      end_time: "09:00:00",
    })!;

    const diff = describeSessionScheduleDiff(
      previousSnapshot,
      updated,
      "Delayed for lane setup"
    );
    expect(diff.hasScheduleChange).toBe(true);
    expect(diff.summary).toContain("Time updated");
    expect(diff.summary).toContain("Delayed for lane setup");

    // 3. Dispatch schedule update emails
    const updateDispatch = await sendSessionScheduleUpdateEmails({
      session: updated,
      previousSession: previousSnapshot,
      customReason: "Delayed for lane setup",
    });
    expect(updateDispatch.sentCount).toBeGreaterThan(0);

    // 4. Editing the time a second time dispatches a fresh update email with a new schedule fingerprint
    const secondSnapshot = { ...updated };
    const updatedTwice = DataStore.updateSession(session.id, {
      start_time: "08:00:00",
      end_time: "09:30:00",
    })!;
    const secondDispatch = await sendSessionScheduleUpdateEmails({
      session: updatedTwice,
      previousSession: secondSnapshot,
    });
    expect(secondDispatch.sentCount).toBeGreaterThan(0);
  });
});

