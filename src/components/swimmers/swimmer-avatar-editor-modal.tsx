"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  X,
  Upload,
  Trash2,
  ZoomIn,
  RotateCcw,
  Check,
  Loader2,
  Sparkles,
  ShieldCheck,
  Move,
} from "lucide-react";
import {
  SwimmerAvatar,
  AVATAR_COLOR_THEMES,
} from "./swimmer-avatar";
import {
  cropAndCompressAvatarPhoto,
  formatBytes,
} from "@/lib/image-compress";
import { AVATAR_COLORS, type AvatarColor } from "@/types/database";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface EditableSwimmerProfile {
  id: string;
  full_name: string;
  nickname?: string | null;
  avatar_url?: string | null;
  avatar_color?: string | null;
}

interface SwimmerAvatarEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  swimmer: EditableSwimmerProfile | null;
  /** Pass when the swimmer is editing their own photo on /portal/[token] */
  swimmerToken?: string | null;
  /** True when Coach/Admin is editing from /swimmers or /swimmers/[id] */
  isAdmin?: boolean;
  onUpdated?: (updated: {
    id: string;
    avatar_url: string | null;
    avatar_color: string;
  }) => void;
}

export function SwimmerAvatarEditorModal({
  isOpen,
  onClose,
  swimmer,
  swimmerToken = null,
  isAdmin = false,
  onUpdated,
}: SwimmerAvatarEditorModalProps) {
  const router = useRouter();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [selectedColor, setSelectedColor] = React.useState<AvatarColor>("ocean");
  const [rawFile, setRawFile] = React.useState<File | null>(null);
  const [rawObjectUrl, setRawObjectUrl] = React.useState<string | null>(null);
  const [zoom, setZoom] = React.useState<number>(1.15);
  const [offsetX, setOffsetX] = React.useState<number>(0);
  const [offsetY, setOffsetY] = React.useState<number>(0);
  const [isDragging, setIsDragging] = React.useState(false);
  const dragStartRef = React.useRef<{
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const [croppedFile, setCroppedFile] = React.useState<File | null>(null);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = React.useState<string | null>(null);
  const [compressedBytes, setCompressedBytes] = React.useState<number>(0);
  const [removeExistingPhoto, setRemoveExistingPhoto] = React.useState<boolean>(false);
  const [isProcessingCrop, setIsProcessingCrop] = React.useState<boolean>(false);
  const [isSaving, setIsSaving] = React.useState<boolean>(false);

  // Reset state when modal opens for a swimmer
  React.useEffect(() => {
    if (!isOpen || !swimmer) return;
    const initialColor =
      swimmer.avatar_color && (AVATAR_COLORS as readonly string[]).includes(swimmer.avatar_color)
        ? (swimmer.avatar_color as AvatarColor)
        : "ocean";
    setSelectedColor(initialColor);
    setRawFile(null);
    setRawObjectUrl(null);
    setCroppedFile(null);
    setCroppedPreviewUrl(null);
    setCompressedBytes(0);
    setZoom(1.15);
    setOffsetX(0);
    setOffsetY(0);
    setRemoveExistingPhoto(false);
  }, [isOpen, swimmer]);

  // Clean up object URLs
  React.useEffect(() => {
    return () => {
      if (rawObjectUrl) URL.revokeObjectURL(rawObjectUrl);
    };
  }, [rawObjectUrl]);

  React.useEffect(() => {
    return () => {
      if (croppedPreviewUrl) URL.revokeObjectURL(croppedPreviewUrl);
    };
  }, [croppedPreviewUrl]);

  // Re-compute 320x320 cropped WebP whenever rawFile, zoom, offsetX, or offsetY changes
  React.useEffect(() => {
    if (!rawFile) return;
    let cancelled = false;
    setIsProcessingCrop(true);

    const timer = window.setTimeout(async () => {
      try {
        const result = await cropAndCompressAvatarPhoto(rawFile, {
          zoom,
          offsetX,
          offsetY,
          size: 320,
        });
        if (cancelled) {
          URL.revokeObjectURL(result.previewUrl);
          return;
        }
        setCroppedFile(result.file);
        setCroppedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return result.previewUrl;
        });
        setCompressedBytes(result.compressedSize);
      } catch (err) {
        if (!cancelled) {
          toast.error(
            err instanceof Error ? err.message : "Could not process selected photo."
          );
        }
      } finally {
        if (!cancelled) setIsProcessingCrop(false);
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawFile, zoom, offsetX, offsetY]);

  if (!isOpen || !swimmer) return null;

  const hasCurrentSavedPhoto = Boolean(swimmer.avatar_url && !removeExistingPhoto);
  const displayAvatarUrl = croppedPreviewUrl
    ? croppedPreviewUrl
    : removeExistingPhoto
    ? null
    : swimmer.avatar_url || null;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error("Please select an image smaller than 15MB.");
      return;
    }

    if (rawObjectUrl) URL.revokeObjectURL(rawObjectUrl);
    const nextUrl = URL.createObjectURL(file);
    setRawFile(file);
    setRawObjectUrl(nextUrl);
    setZoom(1.15);
    setOffsetX(0);
    setOffsetY(0);
    setRemoveExistingPhoto(false);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!rawFile) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: offsetX,
      startY: offsetY,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!isDragging || !dragStartRef.current) return;
    const dx = (e.clientX - dragStartRef.current.clientX) / 80;
    const dy = (e.clientY - dragStartRef.current.clientY) / 80;
    setOffsetX(Math.max(-1, Math.min(1, dragStartRef.current.startX + dx)));
    setOffsetY(Math.max(-1, Math.min(1, dragStartRef.current.startY + dy)));
  }

  function handlePointerUp() {
    setIsDragging(false);
    dragStartRef.current = null;
  }

  function handleStageRemovePhoto() {
    if (rawFile) {
      setRawFile(null);
      if (rawObjectUrl) URL.revokeObjectURL(rawObjectUrl);
      setRawObjectUrl(null);
      setCroppedFile(null);
      if (croppedPreviewUrl) URL.revokeObjectURL(croppedPreviewUrl);
      setCroppedPreviewUrl(null);
      setCompressedBytes(0);
      return;
    }
    setRemoveExistingPhoto(true);
  }

  async function handleSave() {
    if (!swimmer || isSaving || isProcessingCrop) return;
    setIsSaving(true);

    try {
      const formData = new FormData();
      formData.set("swimmer_id", swimmer.id);
      formData.set("avatar_color", selectedColor);
      if (swimmerToken) {
        formData.set("swimmer_token", swimmerToken);
      }

      if (croppedFile) {
        formData.set("file", croppedFile);
      } else if (removeExistingPhoto) {
        formData.set("remove_photo", "true");
      }

      const res = await fetch("/api/swimmers/avatar", {
        method: "POST",
        body: formData,
      });

      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        needsLogin?: boolean;
        swimmer?: {
          id: string;
          avatar_url: string | null;
          avatar_color: string;
        };
      };

      if (!res.ok || !json.success || !json.swimmer) {
        if (json.needsLogin) {
          toast.error("Your session expired. Please sign in again.");
        } else {
          toast.error(json.error || "Could not update profile photo.");
        }
        return;
      }

      toast.success(
        removeExistingPhoto && !croppedFile
          ? "Profile photo removed — reverted to squad initials."
          : croppedFile
          ? "Profile photo updated!"
          : "Avatar theme updated!"
      );

      onUpdated?.(json.swimmer);
      router.refresh();
      onClose();
    } catch {
      toast.error("Network error while saving profile photo.");
    } finally {
      setIsSaving(false);
    }
  }

  const displayName = swimmer.nickname
    ? `${swimmer.full_name} ("${swimmer.nickname}")`
    : swimmer.full_name;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl space-y-5 relative animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-border">
          <div>
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-aqua" />
              <h3 className="text-base font-black text-foreground">
                Profile Photo &amp; Avatar Studio
              </h3>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {displayName}
              {isAdmin && (
                <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-aqua/15 text-aqua border border-aqua/30 text-[10px] font-bold">
                  <ShieldCheck className="w-2.5 h-2.5" />
                  <span>Admin Control</span>
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Interactive Crop Stage or Live Avatar Preview */}
        <div className="p-4 rounded-2xl bg-secondary/35 border border-border/80 flex flex-col items-center space-y-3.5">
          {rawFile ? (
            <>
              <div className="flex items-center justify-between w-full text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                  <Move className="w-3.5 h-3.5 text-aqua" />
                  <span>Drag to center face &bull; Slide to zoom</span>
                </span>
                {compressedBytes > 0 && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-seafoam/15 text-seafoam border border-seafoam/30 font-bold">
                    {formatBytes(compressedBytes)} WebP
                  </span>
                )}
              </div>

              {/* Interactive Touch/Mouse Pan Surface */}
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={cn(
                  "relative w-40 h-40 rounded-3xl overflow-hidden border-2 border-aqua shadow-xl select-none touch-none bg-ocean-950 flex items-center justify-center",
                  isDragging ? "cursor-grabbing" : "cursor-grab"
                )}
              >
                {croppedPreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={croppedPreviewUrl}
                    alt="Cropped preview"
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                ) : (
                  <Loader2 className="w-6 h-6 text-aqua animate-spin" />
                )}

                {/* Subtle rule-of-thirds framing guide while dragging */}
                <div className="absolute inset-0 pointer-events-none border border-white/15 rounded-3xl" />
              </div>

              {/* Zoom & Recenter Controls */}
              <div className="w-full flex items-center gap-2.5 pt-1">
                <ZoomIn className="w-4 h-4 text-aqua shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(parseFloat(e.target.value))}
                  aria-label="Zoom profile photo"
                  className="flex-1 accent-aqua cursor-pointer"
                />
                <span className="text-[11px] font-mono font-bold text-muted-foreground w-10 text-right">
                  {zoom.toFixed(1)}&times;
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1.15);
                    setOffsetX(0);
                    setOffsetY(0);
                  }}
                  title="Reset crop position"
                  className="p-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground text-[10px] font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center space-y-2.5 py-2">
              <SwimmerAvatar
                name={swimmer.full_name}
                nickname={swimmer.nickname}
                avatarUrl={displayAvatarUrl}
                avatarColor={selectedColor}
                size="2xl"
                editable
                editTitle="Tap to choose a photo"
                onClick={() => fileInputRef.current?.click()}
              />
              <p className="text-[11px] text-muted-foreground text-center max-w-xs">
                {displayAvatarUrl
                  ? "Custom profile photo active across Squad Pass, Power Rankings, and Poolside Radar."
                  : "Using squad initials avatar. Upload a photo or customize your accent color below."}
              </p>
            </div>
          )}

          {/* Upload / Change / Remove Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-2 w-full pt-1">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-aqua/15 hover:bg-aqua/25 border border-aqua/40 text-aqua text-xs font-extrabold inline-flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {rawFile || hasCurrentSavedPhoto ? "Choose Different Photo" : "Upload Photo"}
              </span>
            </button>

            {(rawFile || hasCurrentSavedPhoto) && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleStageRemovePhoto}
                className="px-3 py-2 rounded-xl bg-coral/10 hover:bg-coral/20 border border-coral/35 text-coral text-xs font-bold inline-flex items-center gap-1.5 transition-all active:scale-95"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{rawFile ? "Discard New Photo" : "Remove Photo"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Avatar Accent & Fallback Color Theme Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-aqua" />
              <span>Avatar Accent &amp; Initials Theme</span>
            </span>
            <span className="text-[11px] text-muted-foreground font-medium">
              {AVATAR_COLOR_THEMES[selectedColor].label}
            </span>
          </div>

          <div className="grid grid-cols-6 gap-2">
            {AVATAR_COLORS.map((colorKey) => {
              const theme = AVATAR_COLOR_THEMES[colorKey];
              const isSelected = selectedColor === colorKey;
              return (
                <button
                  key={colorKey}
                  type="button"
                  onClick={() => setSelectedColor(colorKey)}
                  title={theme.label}
                  className={cn(
                    "p-2 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all",
                    isSelected
                      ? "border-aqua bg-aqua/10 ring-1 ring-aqua/40"
                      : "border-border bg-secondary/30 hover:bg-secondary/60"
                  )}
                >
                  <span
                    className={cn(
                      "w-5 h-5 rounded-full flex items-center justify-center text-ocean-950 shadow-xs",
                      theme.swatch
                    )}
                  >
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className="text-[9px] font-bold text-muted-foreground capitalize">
                    {colorKey}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isSaving || isProcessingCrop}
            onClick={handleSave}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-aqua to-seafoam text-ocean-950 font-black text-xs inline-flex items-center gap-1.5 shadow-md hover:opacity-95 active:scale-95 transition-all disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Save Avatar</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
