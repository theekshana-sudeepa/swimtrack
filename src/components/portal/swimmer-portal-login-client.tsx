"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Waves,
  Lock,
  ShieldCheck,
  Search,
  Sparkles,
  ArrowRight,
  X,
  Eye,
  EyeOff,
  LogOut,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Flame,
  Trophy,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { SwimTrackLogo } from "@/components/brand/logo";
import {
  loginSwimmerWithPinAction,
  setupSwimmerPinAction,
  logoutSwimmerAction,
} from "@/actions/portal-actions";
import { SwimmerAvatar } from "@/components/swimmers/swimmer-avatar";
import { cn } from "@/lib/utils";
import confetti from "canvas-confetti";
import { toast } from "sonner";

export interface PortalSquadMember {
  id: string;
  full_name: string;
  nickname?: string | null;
  avatar_color?: string;
  avatar_url?: string | null;
  hasPin: boolean;
  rank?: number | null;
  isTied?: boolean;
  points?: number;
  streak?: number;
  personaTitle?: string;
  personaEmoji?: string;
  personaPillClass?: string;
}

export interface RememberedSwimmer {
  id: string;
  full_name: string;
  nickname?: string | null;
  avatar_color?: string;
  avatar_url?: string | null;
  token: string;
  rank?: number | null;
  isTied?: boolean;
  points?: number;
  streak?: number;
  personaTitle?: string;
  personaEmoji?: string;
  personaPillClass?: string;
}

interface SwimmerPortalLoginClientProps {
  initialMembers: PortalSquadMember[];
  rememberedSwimmer?: RememberedSwimmer | null;
  preselectedSwimmerId?: string | null;
}

interface UnlockedSplashState {
  swimmer: PortalSquadMember | RememberedSwimmer;
  token: string;
  isFirstSetup?: boolean;
  fadingOut: boolean;
}

function getTimeOfDayGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good Morning";
  if (hr < 17) return "Good Afternoon";
  return "Good Evening";
}

export function SwimmerPortalLoginClient({
  initialMembers,
  rememberedSwimmer: initialRemembered,
  preselectedSwimmerId,
}: SwimmerPortalLoginClientProps) {
  const router = useRouter();
  const [members] = React.useState<PortalSquadMember[]>(initialMembers);
  const [remembered, setRemembered] = React.useState<RememberedSwimmer | null>(
    initialRemembered || null
  );
  const [search, setSearch] = React.useState("");

  // PIN Modal State
  const [activeSwimmer, setActiveSwimmer] = React.useState<PortalSquadMember | null>(null);
  const [mode, setMode] = React.useState<"login" | "setup">("login");
  const [pinDigits, setPinDigits] = React.useState<string[]>(["", "", "", ""]);
  const [confirmDigits, setConfirmDigits] = React.useState<string[]>(["", "", "", ""]);
  const [showPin, setShowPin] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Cinematic "Pass Unlocked" Profile Splash & Smooth Fade-Out State
  const [unlockedSplash, setUnlockedSplash] = React.useState<UnlockedSplashState | null>(null);
  const splashTimerRef = React.useRef<number | null>(null);
  const navTimerRef = React.useRef<number | null>(null);

  // Refs for auto-focusing 4-digit PIN boxes
  const pinInputRefs = React.useRef<(HTMLInputElement | null)[]>([]);
  const confirmInputRefs = React.useRef<(HTMLInputElement | null)[]>([]);

  React.useEffect(() => {
    return () => {
      if (splashTimerRef.current) window.clearTimeout(splashTimerRef.current);
      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
    };
  }, []);

  // Filter squad members
  const filteredMembers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        (m.nickname && m.nickname.toLowerCase().includes(q))
    );
  }, [members, search]);

  // Launch the Pass Unlocked Profile Splash Popup -> Fade-Out -> Navigate
  const launchProfileSplashTransition = React.useCallback(
    (
      swimmer: PortalSquadMember | RememberedSwimmer,
      token: string,
      isFirstSetup = false
    ) => {
      setActiveSwimmer(null);
      setIsSubmitting(false);
      setUnlockedSplash({
        swimmer,
        token,
        isFirstSetup,
        fadingOut: false,
      });

      // Prefetch target profile route immediately while showing the welcome card
      const targetUrl = `/portal/${encodeURIComponent(token)}`;
      try {
        router.prefetch(targetUrl);
      } catch {
        // ignore
      }

      if (splashTimerRef.current) window.clearTimeout(splashTimerRef.current);
      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);

      // Start smooth fade-out after 850ms
      splashTimerRef.current = window.setTimeout(() => {
        setUnlockedSplash((prev) => (prev ? { ...prev, fadingOut: true } : null));
      }, 850);

      // Navigate into profile right as fade-out finishes (~1150ms total)
      navTimerRef.current = window.setTimeout(() => {
        router.push(targetUrl);
      }, 1150);
    },
    [router]
  );

  function handleSkipSplashNow() {
    if (!unlockedSplash) return;
    if (splashTimerRef.current) window.clearTimeout(splashTimerRef.current);
    if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
    router.push(`/portal/${encodeURIComponent(unlockedSplash.token)}`);
  }

  // Open modal when tapping a squad member
  function handleSelectSwimmer(swimmer: PortalSquadMember) {
    setActiveSwimmer(swimmer);
    setMode(swimmer.hasPin ? "login" : "setup");
    setPinDigits(["", "", "", ""]);
    setConfirmDigits(["", "", "", ""]);
    setErrorMessage(null);
    setShowPin(false);

    // Auto-focus first input box after modal opens
    setTimeout(() => {
      pinInputRefs.current[0]?.focus();
    }, 100);
  }

  // If the swimmer arrived from a personal reminder link without a session cookie, auto-open their PIN prompt
  React.useEffect(() => {
    if (!preselectedSwimmerId) return;
    const match = initialMembers.find((m) => m.id === preselectedSwimmerId);
    if (match) {
      handleSelectSwimmer(match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedSwimmerId]);

  function handleCloseModal() {
    if (isSubmitting) return;
    setActiveSwimmer(null);
    setPinDigits(["", "", "", ""]);
    setConfirmDigits(["", "", "", ""]);
    setErrorMessage(null);
  }

  // Execute PIN verification or setup
  async function verifyOrSetupPin(pinToVerify: string, confirmToVerify?: string) {
    if (!activeSwimmer || isSubmitting) return;

    if (pinToVerify.length !== 4) {
      setErrorMessage("Please enter all 4 digits of your PIN.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (mode === "setup") {
        const confirmPin = confirmToVerify ?? confirmDigits.join("");
        if (confirmPin.length !== 4) {
          setErrorMessage("Please confirm all 4 digits of your PIN.");
          setIsSubmitting(false);
          return;
        }

        if (pinToVerify !== confirmPin) {
          setErrorMessage("PINs do not match. Please re-enter identical 4-digit PINs.");
          setIsSubmitting(false);
          return;
        }

        const res = await setupSwimmerPinAction(activeSwimmer.id, pinToVerify, confirmPin);
        if (!res.success || !res.token) {
          setErrorMessage(res.error || "Failed to configure PIN.");
          setIsSubmitting(false);
          return;
        }

        try {
          confetti({
            particleCount: 80,
            spread: 60,
            origin: { y: 0.6 },
          });
        } catch {
          // ignore
        }

        try {
          localStorage.setItem("swimtrack_swimmer_token", res.token);
        } catch {
          // ignore
        }

        launchProfileSplashTransition(activeSwimmer, res.token, true);
      } else {
        // Login mode
        const res = await loginSwimmerWithPinAction(activeSwimmer.id, pinToVerify);
        if (!res.success || !res.token) {
          if (res.needsSetup) {
            setMode("setup");
            setErrorMessage("No PIN found. Please create your 4-digit security PIN now.");
            setIsSubmitting(false);
            return;
          }
          setErrorMessage(res.error || "Incorrect PIN. Please try again.");
          setIsSubmitting(false);
          setPinDigits(["", "", "", ""]);
          pinInputRefs.current[0]?.focus();
          return;
        }

        try {
          localStorage.setItem("swimtrack_swimmer_token", res.token);
        } catch {
          // ignore
        }

        launchProfileSplashTransition(activeSwimmer, res.token, false);
      }
    } catch {
      setErrorMessage("An unexpected error occurred. Please try again.");
      setIsSubmitting(false);
    }
  }

  // Handle single digit PIN changes with auto-advancing focus & instant 4th-digit unlock
  function handleDigitChange(
    index: number,
    value: string,
    isConfirm = false
  ) {
    const digits = isConfirm ? [...confirmDigits] : [...pinDigits];
    const refs = isConfirm ? confirmInputRefs : pinInputRefs;

    const cleaned = value.replace(/\D/g, "");
    if (cleaned.length === 0) {
      digits[index] = "";
      if (isConfirm) setConfirmDigits(digits);
      else setPinDigits(digits);
      return;
    }

    // Support pasting 4 digits at once
    if (cleaned.length >= 4) {
      const four = cleaned.slice(0, 4).split("");
      if (isConfirm) {
        setConfirmDigits(four);
        refs.current[3]?.focus();
      } else {
        setPinDigits(four);
        refs.current[3]?.focus();
        if (mode === "login") {
          void verifyOrSetupPin(four.join(""));
        } else {
          confirmInputRefs.current[0]?.focus();
        }
      }
      return;
    }

    digits[index] = cleaned[cleaned.length - 1];
    if (isConfirm) setConfirmDigits(digits);
    else setPinDigits(digits);

    if (index < 3 && cleaned.length > 0) {
      refs.current[index + 1]?.focus();
    } else if (index === 3 && cleaned.length > 0) {
      const candidate = digits.join("");
      if (candidate.length === 4) {
        if (!isConfirm && mode === "login") {
          // Auto-unlock immediately on 4th digit in login mode!
          void verifyOrSetupPin(candidate);
        } else if (!isConfirm && mode === "setup") {
          confirmInputRefs.current[0]?.focus();
        }
      }
    }
  }

  function handleKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number,
    isConfirm = false
  ) {
    const digits = isConfirm ? confirmDigits : pinDigits;
    const refs = isConfirm ? confirmInputRefs : pinInputRefs;

    if (e.key === "Backspace" && !digits[index] && index > 0) {
      refs.current[index - 1]?.focus();
    }
  }

  async function handleSubmitPin(e: React.FormEvent) {
    e.preventDefault();
    await verifyOrSetupPin(pinDigits.join(""), confirmDigits.join(""));
  }

  // Switch remembered swimmer on this device
  async function handleSwitchSwimmer() {
    try {
      await logoutSwimmerAction();
      localStorage.removeItem("swimtrack_swimmer_token");
    } catch {
      // ignore
    }
    setRemembered(null);
    toast.info("Swimmer profile disconnected from this browser.");
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between selection:bg-aqua selection:text-ocean-950">
      {/* Top Header */}
      <header className="sticky top-0 z-40 bg-card/80 backdrop-blur-md border-b border-border/80 px-4 sm:px-8 py-3.5 flex items-center justify-between">
        <Link href="/" className="hover:opacity-90 transition-opacity">
          <SwimTrackLogo size="md" />
        </Link>

        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-3 py-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary flex items-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5 text-aqua" />
            <span>Admin Portal</span>
          </Link>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-4xl mx-auto w-full px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Hero Banner */}
        <div className="text-center space-y-3 max-w-xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border border-aqua/30 bg-aqua/5 text-aqua">
            <ShieldCheck className="w-3.5 h-3.5 text-seafoam" />
            <span>Personal 4-Digit Security PIN</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-black text-foreground tracking-tight">
            Swimmer Pass Access 🏊
          </h1>

          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            Select your squad profile and enter your private 4-digit PIN. Only you can view your personal attendance rate, track your streak, and check in poolside.
          </p>
        </div>

        {/* Quick Resume Card if this device already has an active session */}
        {remembered && (
          <div className="p-4 sm:p-5 rounded-3xl border-2 border-aqua/40 bg-gradient-to-r from-aqua/10 via-card to-card shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in duration-200">
            <div className="flex items-center gap-3.5">
              <SwimmerAvatar
                name={remembered.full_name}
                nickname={remembered.nickname}
                avatarUrl={remembered.avatar_url}
                avatarColor={remembered.avatar_color}
                size="xl"
              />
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-seafoam/20 text-seafoam border border-seafoam/40">
                    Saved on this device
                  </span>
                  {remembered.personaTitle && (
                    <span
                      className={cn(
                        "text-[10px] font-extrabold px-2 py-0.5 rounded-full border",
                        remembered.personaPillClass || "bg-aqua/10 text-aqua border-aqua/30"
                      )}
                    >
                      {remembered.personaEmoji} {remembered.personaTitle}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-black text-foreground mt-1">
                  {remembered.nickname
                    ? `${remembered.full_name} ("${remembered.nickname}")`
                    : remembered.full_name}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mt-0.5">
                  {typeof remembered.rank === "number" && (
                    <span className="font-mono font-bold text-aqua">
                      Rank {remembered.isTied ? `=${remembered.rank}` : `#${remembered.rank}`} &bull;{" "}
                      {remembered.points || 0} pts
                    </span>
                  )}
                  {(remembered.streak || 0) > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-amber-400 font-bold">
                      <Flame className="w-3.5 h-3.5 fill-amber-400" />
                      <span>{remembered.streak} streak</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={handleSwitchSwimmer}
                className="px-3 py-2 rounded-xl border border-border bg-secondary/50 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-all flex items-center gap-1.5"
                title="Switch Swimmer Profile"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Switch</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  launchProfileSplashTransition(remembered, remembered.token, false)
                }
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-aqua to-seafoam text-ocean-950 font-black text-xs transition-all shadow-md hover:opacity-95 active:scale-95 flex items-center gap-1.5"
              >
                <span>Open Pass</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Squad Selection Section */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <span>Squad Members</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-secondary text-muted-foreground">
                  {filteredMembers.length}
                </span>
              </h2>
              <p className="text-xs text-muted-foreground">
                Tap your profile below to enter your 4-digit PIN.
              </p>
            </div>

            {/* Search Filter */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your name..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-aqua placeholder:text-muted-foreground/60 transition-all"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Members Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {filteredMembers.map((swimmer) => {
              return (
                <button
                  key={swimmer.id}
                  type="button"
                  onClick={() => handleSelectSwimmer(swimmer)}
                  className="p-4 rounded-2xl border border-border bg-card hover:border-aqua/50 hover:bg-card/90 transition-all duration-150 text-left group flex items-center justify-between gap-3 shadow-sm hover:shadow-md active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <SwimmerAvatar
                      name={swimmer.full_name}
                      nickname={swimmer.nickname}
                      avatarUrl={swimmer.avatar_url}
                      avatarColor={swimmer.avatar_color}
                      size="lg"
                      className="group-hover:border-aqua/60"
                    />
                    <div className="min-w-0">
                      <div className="font-extrabold text-sm text-foreground truncate group-hover:text-aqua transition-colors">
                        {swimmer.full_name}
                      </div>
                      {swimmer.nickname && (
                        <div className="text-xs text-muted-foreground font-medium truncate">
                          &ldquo;{swimmer.nickname}&rdquo;
                        </div>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {swimmer.personaTitle && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border",
                              swimmer.personaPillClass ||
                                "bg-secondary/80 text-muted-foreground border-border"
                            )}
                          >
                            <span>{swimmer.personaEmoji}</span>
                            <span className="truncate max-w-[105px]">{swimmer.personaTitle}</span>
                          </span>
                        )}
                        {!swimmer.hasPin && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-seafoam/15 text-seafoam border border-seafoam/40 animate-pulse">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>New PIN</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="w-8 h-8 rounded-xl bg-secondary/50 group-hover:bg-aqua group-hover:text-ocean-950 text-muted-foreground flex items-center justify-center shrink-0 transition-all">
                    <KeyRound className="w-4 h-4" />
                  </div>
                </button>
              );
            })}
          </div>

          {filteredMembers.length === 0 && (
            <div className="text-center py-12 p-6 rounded-2xl border border-dashed border-border bg-card/40 space-y-2">
              <Search className="w-8 h-8 text-muted-foreground mx-auto opacity-50" />
              <p className="text-sm font-semibold text-foreground">
                No squad member found for &ldquo;{search}&rdquo;
              </p>
              <p className="text-xs text-muted-foreground">
                Check spelling or clear the search to view all squad members.
              </p>
            </div>
          )}
        </div>
      </main>

      {/* PIN Authentication & Setup Modal (with Featured Swimmer Profile Card Header) */}
      <AnimatePresence>
        {activeSwimmer && (
          <motion.div
            key="pin-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3.5 sm:p-4 overflow-y-auto"
            onClick={handleCloseModal}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -6 }}
              transition={{ type: "spring", stiffness: 380, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-card border border-aqua/35 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4 relative overflow-hidden my-auto"
            >
              {/* Ambient Glow */}
              <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-56 h-32 rounded-full bg-aqua/15 blur-3xl pointer-events-none" />

              {/* Top Modal Bar */}
              <div className="relative flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-aqua">
                  <ShieldCheck className="w-3.5 h-3.5 text-seafoam" />
                  <span>{mode === "setup" ? "First-Time PIN Setup" : "Swimmer Pass Verification"}</span>
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleCloseModal}
                  aria-label="Close PIN modal"
                  className="text-muted-foreground hover:text-foreground p-1.5 rounded-xl hover:bg-secondary/60 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Featured Swimmer Athlete Profile Card inside PIN Panel */}
              <div className="relative p-4 rounded-2xl border border-border/80 bg-secondary/30 flex flex-col items-center text-center space-y-2">
                <div className="relative">
                  <div className="absolute -inset-1 rounded-3xl bg-gradient-to-tr from-aqua/35 to-seafoam/35 blur-sm" />
                  <SwimmerAvatar
                    name={activeSwimmer.full_name}
                    nickname={activeSwimmer.nickname}
                    avatarUrl={activeSwimmer.avatar_url}
                    avatarColor={activeSwimmer.avatar_color}
                    size="2xl"
                    className="relative ring-2 ring-aqua/50 shadow-xl"
                  />
                  <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-ocean-950 border-2 border-aqua text-aqua flex items-center justify-center shadow-md">
                    <Lock className="w-3 h-3" />
                  </span>
                </div>

                <div className="space-y-0.5 max-w-full px-2">
                  <h3 className="text-base sm:text-lg font-black text-foreground truncate">
                    {activeSwimmer.full_name}
                  </h3>
                  {activeSwimmer.nickname && (
                    <p className="text-xs font-bold text-aqua truncate">
                      &ldquo;{activeSwimmer.nickname}&rdquo;
                    </p>
                  )}
                </div>

                {/* Live Persona, Rank, Points & Streak Strip */}
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                  {activeSwimmer.personaTitle && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border",
                        activeSwimmer.personaPillClass ||
                          "bg-aqua/15 text-aqua border-aqua/30"
                      )}
                    >
                      <span>{activeSwimmer.personaEmoji}</span>
                      <span>{activeSwimmer.personaTitle}</span>
                    </span>
                  )}

                  {typeof activeSwimmer.rank === "number" && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-secondary/90 text-foreground border border-border">
                      <Trophy className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                      <span>
                        {activeSwimmer.isTied ? `=${activeSwimmer.rank}` : `#${activeSwimmer.rank}`}
                      </span>
                      <span className="text-aqua">&bull; {activeSwimmer.points || 0} pts</span>
                    </span>
                  )}

                  {(activeSwimmer.streak || 0) > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30">
                      <Flame className="w-2.5 h-2.5 fill-amber-400 shrink-0" />
                      <span>{activeSwimmer.streak}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Instruction Subtitle */}
              <p className="text-xs text-center text-muted-foreground leading-relaxed px-1">
                {mode === "setup"
                  ? "Choose a personal 4-digit PIN to lock your Swimmer Pass."
                  : "Enter your 4-digit PIN — unlocks automatically on the 4th digit."}
              </p>

              {/* Error Banner */}
              {errorMessage && (
                <div className="p-3 rounded-xl bg-coral/10 border border-coral/30 text-coral text-xs flex items-start gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-medium leading-tight">{errorMessage}</span>
                </div>
              )}

              {/* PIN Entry Form */}
              <form onSubmit={handleSubmitPin} className="space-y-4 w-full">
                {/* Primary PIN Digits */}
                <div className="space-y-2 w-full">
                  <div className="flex items-center justify-between text-xs px-1">
                    <label className="font-bold text-foreground">
                      {mode === "setup" ? "Choose 4-Digit PIN" : "4-Digit Security PIN"}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 font-semibold"
                    >
                      {showPin ? (
                        <>
                          <EyeOff className="w-3 h-3 text-aqua" />
                          <span>Hide</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3 text-aqua" />
                          <span>Show</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-2.5 sm:gap-3 w-full max-w-[232px] sm:max-w-[256px] mx-auto">
                    {[0, 1, 2, 3].map((idx) => (
                      <input
                        key={`pin-${idx}`}
                        ref={(el) => {
                          pinInputRefs.current[idx] = el;
                        }}
                        type={showPin ? "text" : "password"}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={1}
                        size={1}
                        disabled={isSubmitting}
                        autoComplete="off"
                        value={pinDigits[idx]}
                        onChange={(e) => handleDigitChange(idx, e.target.value, false)}
                        onKeyDown={(e) => handleKeyDown(e, idx, false)}
                        className={cn(
                          "w-full h-12 sm:h-14 min-w-0 text-center text-xl sm:text-2xl font-black rounded-2xl border bg-secondary/50 text-foreground transition-all focus:outline-none focus:ring-2 focus:ring-aqua focus:bg-background disabled:opacity-60",
                          pinDigits[idx] ? "border-aqua bg-aqua/10" : "border-border"
                        )}
                      />
                    ))}
                  </div>
                </div>

                {/* Confirm PIN Digits (Setup Mode Only) */}
                {mode === "setup" && (
                  <div className="space-y-2 pt-1 animate-in fade-in w-full">
                    <label className="text-xs font-bold text-foreground block px-1">
                      Confirm 4-Digit PIN
                    </label>

                    <div className="grid grid-cols-4 gap-2.5 sm:gap-3 w-full max-w-[232px] sm:max-w-[256px] mx-auto">
                      {[0, 1, 2, 3].map((idx) => (
                        <input
                          key={`confirm-${idx}`}
                          ref={(el) => {
                            confirmInputRefs.current[idx] = el;
                          }}
                          type={showPin ? "text" : "password"}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={1}
                          size={1}
                          disabled={isSubmitting}
                          autoComplete="off"
                          value={confirmDigits[idx]}
                          onChange={(e) => handleDigitChange(idx, e.target.value, true)}
                          onKeyDown={(e) => handleKeyDown(e, idx, true)}
                          className={cn(
                            "w-full h-12 sm:h-14 min-w-0 text-center text-xl sm:text-2xl font-black rounded-2xl border bg-secondary/50 text-foreground transition-all focus:outline-none focus:ring-2 focus:ring-seafoam focus:bg-background",
                            confirmDigits[idx] ? "border-seafoam bg-seafoam/10" : "border-border"
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="pt-1 space-y-2 w-full">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-aqua to-seafoam text-ocean-950 font-black text-sm flex items-center justify-center gap-2 hover:opacity-95 shadow-md active:scale-95 transition-all disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-ocean-950 border-t-transparent rounded-full animate-spin" />
                        <span>Unlocking Squad Pass...</span>
                      </>
                    ) : mode === "setup" ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Create PIN &amp; Unlock Pass</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>Unlock Swimmer Pass</span>
                      </>
                    )}
                  </button>

                  {mode === "login" && (
                    <p className="text-[11px] text-center text-muted-foreground pt-0.5">
                      Forgot your PIN? Ask your coach to reset it from the squad roster.
                    </p>
                  )}
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cinematic "Pass Unlocked" Profile Splash Popup -> Smooth Fade-Out into Profile */}
      <AnimatePresence>
        {unlockedSplash && (
          <motion.div
            key="pass-unlocked-splash"
            initial={{ opacity: 0 }}
            animate={{
              opacity: unlockedSplash.fadingOut ? 0 : 1,
            }}
            exit={{ opacity: 0 }}
            transition={{ duration: unlockedSplash.fadingOut ? 0.32 : 0.22, ease: "easeInOut" }}
            onClick={handleSkipSplashNow}
            className="fixed inset-0 z-50 bg-ocean-950/90 backdrop-blur-xl flex items-center justify-center p-4 cursor-pointer"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.88, y: 18 }}
              animate={{
                opacity: unlockedSplash.fadingOut ? 0 : 1,
                scale: unlockedSplash.fadingOut ? 1.06 : 1,
                y: unlockedSplash.fadingOut ? -10 : 0,
              }}
              transition={{
                type: "spring",
                stiffness: 340,
                damping: 26,
              }}
              className="w-full max-w-sm rounded-3xl border border-seafoam/45 bg-gradient-to-b from-card via-card to-ocean-950 p-7 text-center shadow-2xl relative overflow-hidden space-y-5"
            >
              {/* Ambient Aquatic Spotlight */}
              <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-60 h-40 rounded-full bg-seafoam/20 blur-3xl pointer-events-none" />

              {/* Verified Pass Header Pill */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-seafoam/15 border border-seafoam/40 text-seafoam text-[11px] font-black uppercase tracking-wider">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {unlockedSplash.isFirstSetup ? "PIN Created · Pass Unlocked" : "Squad Pass Unlocked"}
                </span>
              </div>

              {/* Large Glowing Swimmer Profile Photo */}
              <div className="relative mx-auto w-fit">
                <motion.div
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1.15, opacity: [0.5, 0.2, 0.5] }}
                  transition={{ duration: 1.2, repeat: Infinity }}
                  className="absolute -inset-2 rounded-3xl bg-gradient-to-tr from-aqua to-seafoam blur-md"
                />
                <SwimmerAvatar
                  name={unlockedSplash.swimmer.full_name}
                  nickname={unlockedSplash.swimmer.nickname}
                  avatarUrl={unlockedSplash.swimmer.avatar_url}
                  avatarColor={unlockedSplash.swimmer.avatar_color}
                  size="2xl"
                  className="relative ring-2 ring-seafoam shadow-2xl"
                />
                <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-seafoam text-ocean-950 border-2 border-card flex items-center justify-center shadow-lg">
                  <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                </span>
              </div>

              {/* Personalized Greeting & Swimmer Name */}
              <div className="space-y-1">
                <p className="text-xs font-bold text-aqua uppercase tracking-wider">
                  {getTimeOfDayGreeting()},
                </p>
                <h2 className="text-2xl font-black text-foreground tracking-tight">
                  {unlockedSplash.swimmer.nickname
                    ? `${unlockedSplash.swimmer.full_name} ("${unlockedSplash.swimmer.nickname}")`
                    : unlockedSplash.swimmer.full_name}
                </h2>
              </div>

              {/* Squad Persona & Leaderboard Stats Strip */}
              <div className="p-3.5 rounded-2xl bg-secondary/45 border border-border/80 space-y-2">
                {unlockedSplash.swimmer.personaTitle && (
                  <div className="flex items-center justify-center gap-1.5 text-sm font-black text-foreground">
                    <span>{unlockedSplash.swimmer.personaEmoji}</span>
                    <span>{unlockedSplash.swimmer.personaTitle}</span>
                  </div>
                )}

                <div className="flex items-center justify-center gap-3 text-xs font-mono text-muted-foreground">
                  {typeof unlockedSplash.swimmer.rank === "number" && (
                    <span className="font-bold text-aqua">
                      Rank{" "}
                      {unlockedSplash.swimmer.isTied
                        ? `=${unlockedSplash.swimmer.rank}`
                        : `#${unlockedSplash.swimmer.rank}`}
                    </span>
                  )}
                  <span>&bull;</span>
                  <span className="font-bold text-foreground">
                    {unlockedSplash.swimmer.points || 0} Aqua Pts
                  </span>
                  {(unlockedSplash.swimmer.streak || 0) > 0 && (
                    <>
                      <span>&bull;</span>
                      <span className="inline-flex items-center gap-0.5 font-bold text-amber-400">
                        <Flame className="w-3.5 h-3.5 fill-amber-400" />
                        <span>{unlockedSplash.swimmer.streak}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Animated Transition Progress Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                  <motion.div
                    initial={{ width: "5%" }}
                    animate={{ width: "100%" }}
                    transition={{ duration: 0.9, ease: "easeOut" }}
                    className="h-full rounded-full bg-gradient-to-r from-aqua to-seafoam"
                  />
                </div>
                <p className="text-[10px] font-semibold text-muted-foreground">
                  Loading your personal squad pass...
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="text-center text-xs text-muted-foreground pb-6 border-t border-border/50 pt-4">
        SwimTrack &bull; The Aquatic Control Room for Squad Swimming
      </footer>
    </div>
  );
}
