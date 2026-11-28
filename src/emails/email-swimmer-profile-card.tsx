import * as React from "react";
import { Section, Row, Column, Text, Img } from "@react-email/components";

export interface EmailSwimmerProfileCardProps {
  swimmerName: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
  personaTitle?: string | null;
  personaEmoji?: string | null;
  subtitle?: string | null;
}

const COLOR_PALETTES: Record<
  string,
  { bg: string; border: string; text: string }
> = {
  ocean: { bg: "#071B2B", border: "#22C7D8", text: "#22C7D8" },
  aqua: { bg: "#083344", border: "#22C7D8", text: "#22C7D8" },
  seafoam: { bg: "#064E3B", border: "#5BE6CD", text: "#5BE6CD" },
  coral: { bg: "#4C0519", border: "#FF907E", text: "#FF907E" },
  amber: { bg: "#451A03", border: "#FBBF24", text: "#FBBF24" },
  violet: { bg: "#2E1065", border: "#A78BFA", text: "#C4B5FD" },
};

function getInitialsForEmail(name: string, nickname?: string | null): string {
  const clean = (name || "Swimmer").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  if (nickname && nickname.trim().length >= 2) {
    return nickname.trim().slice(0, 2).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || "SW";
}

/**
 * Email-safe (table Row/Column) Swimmer Athlete Profile Header Card.
 * Renders the swimmer's profile photo (`https://...`) or a themed initials badge
 * alongside their full name, nickname, and squad persona pill.
 */
export function EmailSwimmerProfileCard({
  swimmerName,
  nickname,
  avatarUrl,
  avatarColor = "ocean",
  personaTitle = "Squad Athlete Pass",
  personaEmoji = "🏊",
  subtitle,
}: EmailSwimmerProfileCardProps) {
  const palette = COLOR_PALETTES[avatarColor || "ocean"] || COLOR_PALETTES.ocean;
  const hasPhoto =
    typeof avatarUrl === "string" &&
    (avatarUrl.startsWith("https://") || avatarUrl.startsWith("http://"));
  const initials = getInitialsForEmail(swimmerName, nickname);

  return (
    <Section style={cardWrapStyle}>
      <Row>
        <Column style={avatarColStyle}>
          {hasPhoto ? (
            <Img
              src={avatarUrl!}
              alt={swimmerName}
              width="56"
              height="56"
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                objectFit: "cover",
                border: `2px solid ${palette.border}`,
                display: "block",
                backgroundColor: palette.bg,
              }}
            />
          ) : (
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                backgroundColor: palette.bg,
                border: `2px solid ${palette.border}`,
                color: palette.text,
                fontSize: "18px",
                fontWeight: 900,
                lineHeight: "56px",
                textAlign: "center",
                fontFamily:
                  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
              }}
            >
              {initials}
            </div>
          )}
        </Column>

        <Column style={infoColStyle}>
          <Text style={nameStyle}>
            {swimmerName}
            {nickname ? (
              <span style={nicknameStyle}> &ldquo;{nickname}&rdquo;</span>
            ) : null}
          </Text>

          <Text style={personaPillStyle}>
            {personaEmoji || "🏊"} {personaTitle || "Squad Athlete Pass"}
          </Text>

          {subtitle ? <Text style={subtitleStyle}>{subtitle}</Text> : null}
        </Column>
      </Row>
    </Section>
  );
}

const cardWrapStyle: React.CSSProperties = {
  backgroundColor: "#071B2B",
  borderRadius: "14px",
  padding: "14px 16px",
  marginBottom: "20px",
  border: "1px solid #173b54",
};

const avatarColStyle: React.CSSProperties = {
  width: "68px",
  verticalAlign: "middle",
};

const infoColStyle: React.CSSProperties = {
  verticalAlign: "middle",
};

const nameStyle: React.CSSProperties = {
  fontSize: "16px",
  fontWeight: 800,
  color: "#F2FAFC",
  margin: "0 0 4px 0",
  lineHeight: "20px",
};

const nicknameStyle: React.CSSProperties = {
  color: "#22C7D8",
  fontWeight: 700,
  fontSize: "14px",
};

const personaPillStyle: React.CSSProperties = {
  display: "inline-block",
  backgroundColor: "rgba(34, 199, 216, 0.14)",
  color: "#5BE6CD",
  border: "1px solid rgba(91, 230, 205, 0.35)",
  borderRadius: "999px",
  padding: "2px 10px",
  fontSize: "11px",
  fontWeight: 800,
  margin: 0,
  lineHeight: "16px",
};

const subtitleStyle: React.CSSProperties = {
  fontSize: "11px",
  color: "#86c2e7",
  margin: "4px 0 0 0",
  lineHeight: "15px",
};
