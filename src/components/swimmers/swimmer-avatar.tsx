"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import type { AvatarColor } from "@/types/database";

export interface AvatarThemeConfig {
  id: AvatarColor;
  label: string;
  bg: string;
  border: string;
  text: string;
  swatch: string;
}

export const AVATAR_COLOR_THEMES: Record<AvatarColor, AvatarThemeConfig> = {
  ocean: {
    id: "ocean",
    label: "Deep Ocean",
    bg: "bg-ocean-900",
    border: "border-aqua/40",
    text: "text-aqua",
    swatch: "bg-sky-500",
  },
  aqua: {
    id: "aqua",
    label: "Electric Aqua",
    bg: "bg-aqua/15",
    border: "border-aqua/55",
    text: "text-aqua",
    swatch: "bg-cyan-400",
  },
  seafoam: {
    id: "seafoam",
    label: "Seafoam Mint",
    bg: "bg-seafoam/15",
    border: "border-seafoam/55",
    text: "text-seafoam",
    swatch: "bg-emerald-400",
  },
  coral: {
    id: "coral",
    label: "Sunset Coral",
    bg: "bg-coral/15",
    border: "border-coral/55",
    text: "text-coral",
    swatch: "bg-rose-400",
  },
  amber: {
    id: "amber",
    label: "Golden Trophy",
    bg: "bg-amber-400/15",
    border: "border-amber-400/55",
    text: "text-amber-300",
    swatch: "bg-amber-400",
  },
  violet: {
    id: "violet",
    label: "Twilight Wave",
    bg: "bg-violet-500/15",
    border: "border-violet-400/55",
    text: "text-violet-300",
    swatch: "bg-violet-400",
  },
};

export function getAvatarTheme(color?: string | null): AvatarThemeConfig {
  if (color && color in AVATAR_COLOR_THEMES) {
    return AVATAR_COLOR_THEMES[color as AvatarColor];
  }
  return AVATAR_COLOR_THEMES.ocean;
}

const SIZE_CLASSES = {
  xs: "w-6 h-6 rounded-lg text-[10px] border",
  sm: "w-7 h-7 rounded-lg text-[10px] border",
  md: "w-9 h-9 rounded-xl text-xs border",
  lg: "w-12 h-12 rounded-2xl text-sm border",
  xl: "w-14 h-14 rounded-2xl text-lg border-2",
  "2xl": "w-16 h-16 sm:w-20 sm:h-20 rounded-3xl text-xl sm:text-2xl border-2",
} as const;

export interface SwimmerAvatarProps {
  name: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  shape?: "squircle" | "circle";
  preferNicknameInitials?: boolean;
  editable?: boolean;
  editTitle?: string;
  onClick?: () => void;
  className?: string;
}

export function SwimmerAvatar({
  name,
  nickname,
  avatarUrl,
  avatarColor = "ocean",
  size = "lg",
  shape = "squircle",
  preferNicknameInitials = false,
  editable = false,
  editTitle = "Change profile photo",
  onClick,
  className,
}: SwimmerAvatarProps) {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const theme = getAvatarTheme(avatarColor);
  const showImage = Boolean(avatarUrl && avatarUrl.trim() && !imgFailed);
  const initials =
    preferNicknameInitials && nickname?.trim()
      ? nickname.trim().slice(0, 2).toUpperCase()
      : getInitials(name || "Swimmer");

  const coreBox = (
    <div
      className={cn(
        "relative flex items-center justify-center font-extrabold shrink-0 select-none overflow-hidden shadow-inner transition-all",
        SIZE_CLASSES[size],
        shape === "circle" && "!rounded-full",
        theme.bg,
        theme.border,
        theme.text,
        editable && "group-hover:border-aqua group-hover:ring-2 group-hover:ring-aqua/30",
        className
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl!}
          alt={name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}

      {editable && (
        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
          <Camera className={cn(size === "2xl" || size === "xl" ? "w-5 h-5" : "w-3.5 h-3.5")} />
        </div>
      )}
    </div>
  );

  if (!editable && !onClick) {
    return coreBox;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      title={editTitle}
      aria-label={editTitle}
      className="relative inline-flex shrink-0 group focus:outline-none"
    >
      {coreBox}
      {editable && (
        <span
          className={cn(
            "absolute -bottom-1 -right-1 rounded-full bg-aqua text-ocean-950 border-2 border-card shadow-md flex items-center justify-center transition-transform group-hover:scale-110",
            size === "2xl" || size === "xl" ? "w-6 h-6" : "w-5 h-5"
          )}
        >
          <Camera className={cn(size === "2xl" || size === "xl" ? "w-3.5 h-3.5" : "w-2.5 h-2.5")} />
        </span>
      )}
    </button>
  );
}
