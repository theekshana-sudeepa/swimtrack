"use client";

import * as React from "react";
import Link from "next/link";
import {
  Users,
  UserPlus,
  Search,
  Download,
  Mail,
  Phone,
  Flame,
  Archive,
  RotateCcw,
  Edit2,
  ChevronRight,
  X,
  Check,
  Share2,
  Copy,
  CheckCheck,
  Camera,
  Trash2,
} from "lucide-react";
import { AVATAR_COLORS, type AvatarColor, type Swimmer } from "@/types/database";
import { getSwimmerSquadRank } from "@/lib/squad-ranks";
import {
  createSwimmerAction,
  updateSwimmerAction,
  archiveSwimmerAction,
  restoreSwimmerAction,
} from "@/actions/swimmer-actions";
import { sendAllSwimmersPassSetupEmailAction } from "@/actions/reminder-actions";
import {
  SwimmerAvatar,
  AVATAR_COLOR_THEMES,
} from "@/components/swimmers/swimmer-avatar";
import { SwimmerAvatarEditorModal } from "@/components/swimmers/swimmer-avatar-editor-modal";
import { cropAndCompressAvatarPhoto } from "@/lib/image-compress";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function SwimmerListClient({ initialSwimmers }: { initialSwimmers: Swimmer[] }) {
  const [swimmers, setSwimmers] = React.useState<Swimmer[]>(initialSwimmers);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"active" | "archived" | "all">("active");

  // Modal State
  const [showAddModal, setShowAddModal] = React.useState(false);
  const [showInviteModal, setShowInviteModal] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [copiedMsg, setCopiedMsg] = React.useState(false);
  const [editingSwimmer, setEditingSwimmer] = React.useState<Swimmer | null>(null);
  const [photoEditingSwimmer, setPhotoEditingSwimmer] = React.useState<Swimmer | null>(null);
  const [isSendingPassGuideAll, setIsSendingPassGuideAll] = React.useState(false);

  // Inline Photo & Color State for Add / Edit Swimmer Modals
  const [formAvatarColor, setFormAvatarColor] = React.useState<AvatarColor>("ocean");
  const [formAvatarFile, setFormAvatarFile] = React.useState<File | null>(null);
  const [formAvatarPreview, setFormAvatarPreview] = React.useState<string | null>(null);
  const [formRemoveAvatar, setFormRemoveAvatar] = React.useState(false);
  const [formNamePreview, setFormNamePreview] = React.useState("");

  function resetFormAvatarState(swimmer?: Swimmer | null) {
    if (formAvatarPreview && formAvatarPreview.startsWith("blob:")) {
      URL.revokeObjectURL(formAvatarPreview);
    }
    const color =
      swimmer?.avatar_color &&
      (AVATAR_COLORS as readonly string[]).includes(swimmer.avatar_color)
        ? (swimmer.avatar_color as AvatarColor)
        : "ocean";
    setFormAvatarColor(color);
    setFormAvatarFile(null);
    setFormAvatarPreview(swimmer?.avatar_url || null);
    setFormRemoveAvatar(false);
    setFormNamePreview(swimmer?.full_name || "");
  }

  async function handleFormPhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const cropped = await cropAndCompressAvatarPhoto(file, {
        zoom: 1.1,
        size: 320,
      });
      setFormAvatarFile(cropped.file);
      setFormAvatarPreview((prev) => {
        if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        return cropped.previewUrl;
      });
      setFormRemoveAvatar(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not process photo.");
    }
  }

  async function handleEmailPassGuideToAll() {
    if (
      !confirm(
        "Send the Swimmer Pass & Poolside GPS Check-In Guide email to all active swimmers with an email address?"
      )
    ) {
      return;
    }
    setIsSendingPassGuideAll(true);
    try {
      const res = await sendAllSwimmersPassSetupEmailAction();
      if (!res.success) {
        toast.error(res.error || "Failed to send Pass & GPS Check-In Guide.");
      } else {
        toast.success(`Pass & GPS Check-In Guide sent to ${res.sentCount}/${res.totalCount} swimmers!`);
      }
    } catch {
      toast.error("Failed to send Pass & GPS Check-In Guide.");
    } finally {
      setIsSendingPassGuideAll(false);
    }
  }

  React.useEffect(() => {
    setSwimmers(initialSwimmers);
  }, [initialSwimmers]);

  const filteredSwimmers = swimmers.filter((s) => {
    if (statusFilter !== "all" && s.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = s.full_name.toLowerCase().includes(q);
      const matchNick = s.nickname && s.nickname.toLowerCase().includes(q);
      const matchEmail = s.email && s.email.toLowerCase().includes(q);
      return matchName || matchNick || matchEmail;
    }
    return true;
  });

  // CSV Export
  function exportCSV() {
    const headers = ["Full Name", "Nickname", "Email", "Phone", "Status", "Join Date", "Attendance Rate %", "Sessions Attended", "Current Streak"];
    const rows = swimmers.map((s) => [
      `"${s.full_name}"`,
      `"${s.nickname || ""}"`,
      `"${s.email || ""}"`,
      `"${s.phone || ""}"`,
      s.status,
      s.join_date,
      s.attendance_stats?.rate || 0,
      (s.attendance_stats?.present || 0) + (s.attendance_stats?.late || 0),
      s.attendance_stats?.currentStreak || 0,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `swimtrack_swimmers_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Swimmers roster exported as CSV.");
  }

  // Handle Add Form
  async function handleAddSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    formData.set("avatar_color", formAvatarColor);
    if (formAvatarFile) {
      formData.set("avatar_file", formAvatarFile);
    }
    const res = await createSwimmerAction(formData);
    if (res.error) {
      toast.error(res.error);
    } else {
      if (res.swimmer) {
        setSwimmers((prev) => [res.swimmer!, ...prev]);
      }
      toast.success("Swimmer enrolled successfully!");
      setShowAddModal(false);
      resetFormAvatarState(null);
    }
  }

  // Handle Edit Form
  async function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingSwimmer) return;
    const formData = new FormData(e.currentTarget);
    formData.set("avatar_color", formAvatarColor);
    if (formAvatarFile) {
      formData.set("avatar_file", formAvatarFile);
    } else if (formRemoveAvatar) {
      formData.set("remove_avatar", "true");
    }
    const res = await updateSwimmerAction(editingSwimmer.id, formData);
    if (res.error) {
      toast.error(res.error);
    } else {
      if (res.swimmer) {
        setSwimmers((prev) =>
          prev.map((s) => (s.id === res.swimmer!.id ? { ...s, ...res.swimmer! } : s))
        );
      }
      toast.success("Swimmer profile updated!");
      setEditingSwimmer(null);
      resetFormAvatarState(null);
    }
  }

  // Handle Archive
  async function handleArchive(id: string) {
    if (confirm("Archive this swimmer? They will no longer appear on active session attendance registers.")) {
      await archiveSwimmerAction(id);
      toast.info("Swimmer moved to archive.");
    }
  }

  // Handle Restore
  async function handleRestore(id: string) {
    await restoreSwimmerAction(id);
    toast.success("Swimmer restored to active squad roster.");
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
            Swimmer Roster
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage your friends, attendance streaks, and email reminder consent preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSendingPassGuideAll}
            onClick={handleEmailPassGuideToAll}
            className="px-3.5 py-2 rounded-xl border border-aqua/40 bg-aqua/10 hover:bg-aqua/20 text-aqua text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 disabled:opacity-50"
            title="Email the 3-step Swimmer Pass & Poolside GPS Check-In guide to all active swimmers"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{isSendingPassGuideAll ? "Sending Guide..." : "Email Pass Guide to All"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="px-3.5 py-2 rounded-xl border border-seafoam/40 bg-seafoam/10 hover:bg-seafoam/20 text-seafoam text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share Join Link</span>
          </button>

          <button
            type="button"
            onClick={exportCSV}
            className="px-3 py-2 rounded-xl border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <Download className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetFormAvatarState(null);
              setShowAddModal(true);
            }}
            className="px-4 py-2 rounded-xl bg-aqua hover:bg-aqua-hover text-ocean-950 text-xs font-bold flex items-center gap-1.5 transition-all shadow-md active:scale-95"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Swimmer</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="p-4 rounded-2xl border border-border bg-card/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by full name, nickname, or email..."
            className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-border bg-secondary/40 text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStatusFilter("active")}
            className={cn(
              "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors",
              statusFilter === "active"
                ? "bg-ocean-900 text-aqua border border-aqua/30"
                : "text-muted-foreground hover:bg-secondary"
            )}
          >
            Active ({swimmers.filter((s) => s.status === "active").length})
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter("archived")}
            className={cn(
              "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors",
              statusFilter === "archived"
                ? "bg-ocean-900 text-aqua border border-aqua/30"
                : "text-muted-foreground hover:bg-secondary"
            )}
          >
            Archived ({swimmers.filter((s) => s.status === "archived").length})
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={cn(
              "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors",
              statusFilter === "all"
                ? "bg-ocean-900 text-aqua border border-aqua/30"
                : "text-muted-foreground hover:bg-secondary"
            )}
          >
            All ({swimmers.length})
          </button>
        </div>
      </div>

      {/* Swimmers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredSwimmers.length > 0 ? (
          filteredSwimmers.map((swimmer) => {
            const stats = swimmer.attendance_stats;
            const isArchived = swimmer.status === "archived";
            const rank = getSwimmerSquadRank(stats);

            return (
              <div
                key={swimmer.id}
                className={cn(
                  "p-5 rounded-2xl border transition-all duration-150 bg-card flex flex-col justify-between shadow-sm relative group",
                  isArchived ? "opacity-60 border-dashed border-border" : "border-border hover:border-aqua/40"
                )}
              >
                <div>
                  {/* Top Swimmer Card Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <SwimmerAvatar
                        name={swimmer.full_name}
                        nickname={swimmer.nickname}
                        avatarUrl={swimmer.avatar_url}
                        avatarColor={swimmer.avatar_color}
                        size="lg"
                        editable
                        editTitle={`Update ${swimmer.full_name}'s profile photo`}
                        onClick={() => setPhotoEditingSwimmer(swimmer)}
                      />
                      <div>
                        <Link
                          href={`/swimmers/${swimmer.id}`}
                          className="font-bold text-sm text-foreground hover:text-aqua transition-colors flex items-center gap-1.5"
                        >
                          <span>{swimmer.full_name}</span>
                          {swimmer.nickname && (
                            <span className="text-xs text-muted-foreground font-normal">
                              ({swimmer.nickname})
                            </span>
                          )}
                        </Link>
                        {/* Funny Squad Rank */}
                        <div className="mt-1 flex items-center gap-1.5">
                          <span
                            title={rank.description}
                            className={cn(
                              "text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 cursor-help",
                              rank.colorScheme.pillBg
                            )}
                          >
                            <span>{rank.emoji}</span>
                            <span>{rank.title}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {stats && stats.currentStreak > 0 && (
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-coral/10 text-coral text-xs font-bold border border-coral/30">
                        <Flame className="w-3.5 h-3.5 fill-coral" />
                        <span>{stats.currentStreak}</span>
                      </div>
                    )}
                  </div>

                  {/* Funny Squad Description */}
                  <p className="mt-2.5 text-[11px] text-muted-foreground italic leading-relaxed">
                    &ldquo;{rank.description}&rdquo;
                  </p>

                  {/* Contact Info Pills */}
                  <div className="mt-3.5 space-y-1 text-xs text-muted-foreground">
                    {swimmer.email ? (
                      <div className="flex items-center gap-1.5 truncate">
                        <Mail className="w-3.5 h-3.5 text-aqua shrink-0" />
                        <span className="truncate">{swimmer.email}</span>
                        {swimmer.reminder_preferences?.email_reminders_enabled ? (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-seafoam/10 text-seafoam font-semibold">
                            Consented
                          </span>
                        ) : (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-secondary text-muted-foreground">
                            Opted out
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-muted-foreground/70 italic">
                        No email (Reminders inactive)
                      </div>
                    )}

                    {swimmer.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span>{swimmer.phone}</span>
                      </div>
                    )}
                  </div>

                  {/* Attendance Performance Metrics */}
                  <div className="mt-4 pt-3 border-t border-border/60 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="p-2 rounded-xl bg-secondary/30">
                      <div className="text-muted-foreground text-[10px] uppercase font-bold">
                        Rate
                      </div>
                      <div className="font-extrabold text-foreground mt-0.5">
                        {stats?.rate || 0}%
                      </div>
                    </div>

                    <div className="p-2 rounded-xl bg-secondary/30">
                      <div className="text-muted-foreground text-[10px] uppercase font-bold">
                        Attended
                      </div>
                      <div className="font-extrabold text-foreground mt-0.5">
                        {(stats?.present || 0) + (stats?.late || 0)}
                      </div>
                    </div>

                    <div className="p-2 rounded-xl bg-secondary/30">
                      <div className="text-muted-foreground text-[10px] uppercase font-bold">
                        Max Streak
                      </div>
                      <div className="font-extrabold text-foreground mt-0.5">
                        {stats?.longestStreak || 0}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Actions Footer */}
                <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-xs">
                  <Link
                    href={`/swimmers/${swimmer.id}`}
                    className="text-aqua hover:underline font-semibold flex items-center gap-1"
                  >
                    <span>Full Profile</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPhotoEditingSwimmer(swimmer)}
                      title="Change profile photo"
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-aqua hover:bg-aqua/10"
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        resetFormAvatarState(swimmer);
                        setEditingSwimmer(swimmer);
                      }}
                      title="Edit swimmer"
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    {isArchived ? (
                      <button
                        type="button"
                        onClick={() => handleRestore(swimmer.id)}
                        title="Restore to active roster"
                        className="p-1.5 rounded-lg text-seafoam hover:bg-seafoam/10"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleArchive(swimmer.id)}
                        title="Archive swimmer"
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-coral hover:bg-coral/10"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full py-12 text-center rounded-2xl border border-dashed border-border bg-card">
            <Users className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm font-semibold text-foreground">No swimmers found</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Try adjusting your search query or filters.
            </p>
          </div>
        )}
      </div>

      {/* Add Swimmer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-base font-bold text-foreground">Add New Swimmer</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-3.5 text-xs">
              {/* Profile Photo & Color Theme Picker */}
              <div className="p-3 rounded-2xl border border-border/80 bg-secondary/25 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SwimmerAvatar
                    name={formNamePreview || "New Swimmer"}
                    avatarUrl={formAvatarPreview}
                    avatarColor={formAvatarColor}
                    size="lg"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-foreground">Profile Photo &amp; Theme</div>
                    <div className="flex items-center gap-1.5">
                      <label className="px-2.5 py-1 rounded-lg bg-aqua/15 hover:bg-aqua/25 border border-aqua/35 text-aqua font-bold text-[11px] cursor-pointer inline-flex items-center gap-1 transition-colors">
                        <Camera className="w-3 h-3" />
                        <span>{formAvatarPreview ? "Change" : "Upload Photo"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleFormPhotoSelect}
                          className="hidden"
                        />
                      </label>
                      {formAvatarPreview && (
                        <button
                          type="button"
                          onClick={() => {
                            if (formAvatarPreview.startsWith("blob:")) {
                              URL.revokeObjectURL(formAvatarPreview);
                            }
                            setFormAvatarFile(null);
                            setFormAvatarPreview(null);
                          }}
                          className="p-1 rounded-lg text-coral hover:bg-coral/10"
                          title="Remove photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setFormAvatarColor(c)}
                      title={AVATAR_COLOR_THEMES[c].label}
                      className={cn(
                        "w-5 h-5 rounded-full transition-transform",
                        AVATAR_COLOR_THEMES[c].swatch,
                        formAvatarColor === c
                          ? "ring-2 ring-white scale-110"
                          : "opacity-60 hover:opacity-100"
                      )}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Full Name *
                </label>
                <input
                  name="full_name"
                  required
                  onChange={(e) => setFormNamePreview(e.target.value)}
                  placeholder="e.g. Kasun Perera"
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Nickname (Optional)
                </label>
                <input
                  name="nickname"
                  placeholder="e.g. Polla, Chief Dodger"
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Email Address (Optional)
                </label>
                <input
                  name="email"
                  type="email"
                  placeholder="e.g. kasun@example.test"
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Phone (Optional)
                </label>
                <input
                  name="phone"
                  placeholder="e.g. +94 77 123 4567"
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  name="notes"
                  rows={2}
                  placeholder="e.g. Loves backstroke, notorious for 5 AM polla..."
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  id="email_reminders_enabled"
                  name="email_reminders_enabled"
                  type="checkbox"
                  defaultChecked
                  className="rounded border-border text-aqua focus:ring-aqua"
                />
                <label htmlFor="email_reminders_enabled" className="text-muted-foreground">
                  Send email session reminders (Requires consent)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-aqua hover:bg-aqua-hover text-ocean-950 font-bold text-xs"
                >
                  Save Swimmer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Swimmer Modal */}
      {editingSwimmer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-base font-bold text-foreground">Edit Swimmer</h3>
              <button
                type="button"
                onClick={() => setEditingSwimmer(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-3.5 text-xs">
              {/* Profile Photo & Color Theme Picker */}
              <div className="p-3 rounded-2xl border border-border/80 bg-secondary/25 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SwimmerAvatar
                    name={formNamePreview || editingSwimmer.full_name}
                    nickname={editingSwimmer.nickname}
                    avatarUrl={formAvatarPreview}
                    avatarColor={formAvatarColor}
                    size="lg"
                  />
                  <div className="space-y-1">
                    <div className="font-bold text-foreground">Profile Photo &amp; Theme</div>
                    <div className="flex items-center gap-1.5">
                      <label className="px-2.5 py-1 rounded-lg bg-aqua/15 hover:bg-aqua/25 border border-aqua/35 text-aqua font-bold text-[11px] cursor-pointer inline-flex items-center gap-1 transition-colors">
                        <Camera className="w-3 h-3" />
                        <span>{formAvatarPreview ? "Change" : "Upload Photo"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleFormPhotoSelect}
                          className="hidden"
                        />
                      </label>
                      {formAvatarPreview && (
                        <button
                          type="button"
                          onClick={() => {
                            if (formAvatarPreview.startsWith("blob:")) {
                              URL.revokeObjectURL(formAvatarPreview);
                            }
                            setFormAvatarFile(null);
                            setFormAvatarPreview(null);
                            setFormRemoveAvatar(true);
                          }}
                          className="px-2 py-1 rounded-lg bg-coral/10 text-coral hover:bg-coral/20 font-bold text-[10px] inline-flex items-center gap-1"
                          title="Remove custom photo"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setFormAvatarColor(c)}
                      title={AVATAR_COLOR_THEMES[c].label}
                      className={cn(
                        "w-5 h-5 rounded-full transition-transform",
                        AVATAR_COLOR_THEMES[c].swatch,
                        formAvatarColor === c
                          ? "ring-2 ring-white scale-110"
                          : "opacity-60 hover:opacity-100"
                      )}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Full Name *
                </label>
                <input
                  name="full_name"
                  required
                  defaultValue={editingSwimmer.full_name}
                  onChange={(e) => setFormNamePreview(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Nickname (Optional)
                </label>
                <input
                  name="nickname"
                  defaultValue={editingSwimmer.nickname || ""}
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">
                  Email Address
                </label>
                <input
                  name="email"
                  type="email"
                  defaultValue={editingSwimmer.email || ""}
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">Phone</label>
                <input
                  name="phone"
                  defaultValue={editingSwimmer.phone || ""}
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div>
                <label className="block font-semibold text-foreground mb-1">Notes</label>
                <textarea
                  name="notes"
                  rows={2}
                  defaultValue={editingSwimmer.notes || ""}
                  className="w-full p-2.5 rounded-xl border border-border bg-secondary/40 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-aqua"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  id="edit_email_reminders"
                  name="email_reminders_enabled"
                  type="checkbox"
                  defaultChecked={editingSwimmer.reminder_preferences?.email_reminders_enabled ?? false}
                  className="rounded border-border text-aqua focus:ring-aqua"
                />
                <label htmlFor="edit_email_reminders" className="text-muted-foreground">
                  Consent: Send email session reminders
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setEditingSwimmer(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-aqua hover:bg-aqua-hover text-ocean-950 font-bold text-xs"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Interactive Profile Photo & Avatar Studio Modal (Admin) */}
      <SwimmerAvatarEditorModal
        isOpen={Boolean(photoEditingSwimmer)}
        onClose={() => setPhotoEditingSwimmer(null)}
        swimmer={photoEditingSwimmer}
        isAdmin
        onUpdated={(updated) => {
          setSwimmers((prev) =>
            prev.map((s) =>
              s.id === updated.id
                ? {
                    ...s,
                    avatar_url: updated.avatar_url,
                    avatar_color: updated.avatar_color,
                  }
                : s
            )
          );
        }}
      />

      {/* Share Join Link Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <Share2 className="w-5 h-5 text-seafoam" />
                <h3 className="text-base font-bold text-foreground">
                  Share Squad Join Link 🏊
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowInviteModal(false);
                  setCopiedLink(false);
                  setCopiedMsg(false);
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Send this link to your friends or drop it in your WhatsApp / Telegram group. Friends can
              self-register their name and email without needing to create an account or password.
            </p>

            {/* Direct Link Section */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Direct Join URL</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={
                    typeof window !== "undefined"
                      ? `${window.location.origin}/join`
                      : "https://your-swimtrack.vercel.app/join"
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-secondary/40 text-foreground font-mono select-all focus:outline-none focus:ring-1 focus:ring-aqua"
                />
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/join`;
                    navigator.clipboard.writeText(url);
                    setCopiedLink(true);
                    toast.success("Join URL copied to clipboard!");
                    setTimeout(() => setCopiedLink(false), 2500);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold shrink-0 flex items-center gap-1.5 transition-all"
                >
                  {copiedLink ? <CheckCheck className="w-3.5 h-3.5 text-seafoam" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            {/* WhatsApp Ready Message */}
            <div className="space-y-1.5 pt-1">
              <label className="text-xs font-bold text-foreground">WhatsApp / Group Chat Message</label>
              <div className="p-3.5 rounded-xl border border-border bg-secondary/30 text-xs text-muted-foreground space-y-2">
                <p className="font-mono text-[11px] text-foreground leading-relaxed">
                  🏊 Hey! Join our swimming squad roster on SwimTrack so you get automated session alerts,
                  track your attendance, and see your squad rank:
                  <br />
                  <span className="text-aqua underline">
                    {typeof window !== "undefined"
                      ? `${window.location.origin}/join`
                      : "https://your-swimtrack.vercel.app/join"}
                  </span>
                </p>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const msg = `🏊 Hey! Join our swimming squad roster on SwimTrack so you get automated session alerts, track your attendance, and see your squad rank: ${window.location.origin}/join`;
                      navigator.clipboard.writeText(msg);
                      setCopiedMsg(true);
                      toast.success("WhatsApp message copied to clipboard!");
                      setTimeout(() => setCopiedMsg(false), 2500);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-seafoam text-ocean-950 text-xs font-bold flex items-center gap-1.5 hover:bg-seafoam/90 transition-all shadow-sm"
                  >
                    {copiedMsg ? <CheckCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedMsg ? "Message Copied!" : "Copy WhatsApp Message"}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Note on Welcome Pack */}
            <div className="p-3 rounded-xl bg-ocean-900 border border-aqua/30 text-[11px] text-muted-foreground">
              <p className="text-aqua font-bold mb-0.5">✨ Automatic Welcome Pack</p>
              When a friend joins, they automatically receive a branded email welcome pack confirming their
              registration and initial &quot;Eager Cadet&quot; persona.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

