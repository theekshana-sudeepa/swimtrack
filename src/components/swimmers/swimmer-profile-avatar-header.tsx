"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { SwimmerAvatar } from "./swimmer-avatar";
import { SwimmerAvatarEditorModal } from "./swimmer-avatar-editor-modal";

interface SwimmerProfileAvatarHeaderProps {
  swimmerId: string;
  fullName: string;
  nickname?: string | null;
  initialAvatarUrl?: string | null;
  initialAvatarColor?: string | null;
}

export function SwimmerProfileAvatarHeader({
  swimmerId,
  fullName,
  nickname,
  initialAvatarUrl = null,
  initialAvatarColor = "ocean",
}: SwimmerProfileAvatarHeaderProps) {
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(initialAvatarUrl);
  const [avatarColor, setAvatarColor] = React.useState<string>(initialAvatarColor || "ocean");
  const [isEditorOpen, setIsEditorOpen] = React.useState(false);

  React.useEffect(() => {
    setAvatarUrl(initialAvatarUrl);
  }, [initialAvatarUrl]);

  React.useEffect(() => {
    setAvatarColor(initialAvatarColor || "ocean");
  }, [initialAvatarColor]);

  return (
    <>
      <div className="flex flex-col items-center gap-1.5 shrink-0">
        <SwimmerAvatar
          name={fullName}
          nickname={nickname}
          avatarUrl={avatarUrl}
          avatarColor={avatarColor}
          size="2xl"
          editable
          editTitle="Change swimmer profile photo"
          onClick={() => setIsEditorOpen(true)}
        />
        <button
          type="button"
          onClick={() => setIsEditorOpen(true)}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-aqua hover:underline"
        >
          <Camera className="w-3 h-3" />
          <span>{avatarUrl ? "Edit Photo" : "Add Photo"}</span>
        </button>
      </div>

      <SwimmerAvatarEditorModal
        isOpen={isEditorOpen}
        onClose={() => setIsEditorOpen(false)}
        swimmer={{
          id: swimmerId,
          full_name: fullName,
          nickname,
          avatar_url: avatarUrl,
          avatar_color: avatarColor,
        }}
        isAdmin
        onUpdated={(updated) => {
          setAvatarUrl(updated.avatar_url);
          setAvatarColor(updated.avatar_color);
        }}
      />
    </>
  );
}
